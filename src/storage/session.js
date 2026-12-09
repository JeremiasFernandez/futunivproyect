import { DomainError } from '../core/errors.js';
import { UniverseState } from '../core/state.js';
import { summary } from '../core/selectors.js';

// Sesión de un universo abierto: estado en memoria + guardado automático después de cada operación.
export class UniverseSession {
  constructor({ backend, library, state, releaseLock }) {
    this.backend = backend;
    this.library = library;
    this.state = state;
    this._releaseLock = releaseLock || (() => {});
    this._chain = Promise.resolve();
    this._listeners = new Set();
    this.status = 'saved'; // 'saved' | 'saving' | 'error'
    this.lastError = null;
    this._lastTouch = { key: null, at: 0 };
    this.onClosed = null;
  }

  get id() {
    return this.state.meta.id;
  }

  onStatus(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _setStatus(status, error = null) {
    this.status = status;
    this.lastError = error;
    for (const fn of this._listeners) fn(status, error);
  }

  // Ejecuta una operación de dominio (síncrona y validada) y la guarda en segundo plano: la pantalla no espera
  // a la base de datos. Si el guardado falla, el estado pasa a 'error' y los cambios quedan pendientes para reintentar.
  // Antes de operar se espera el guardado anterior: así, ante un error inesperado, la recarga no pierde nada.
  // Las DomainError se lanzan antes de modificar nada; ante un error inesperado se recarga el estado guardado.
  async run(fn) {
    await this._chain;
    let result;
    try {
      result = fn(this.state);
    } catch (err) {
      if (!(err instanceof DomainError)) await this._rollback();
      throw err;
    }
    this.flush().catch(() => {});
    return result;
  }

  flush() {
    const p = this._chain.then(() => this._flushOnce());
    this._chain = p.catch(() => {});
    return p;
  }

  async _flushOnce() {
    const changes = this.state.takeChanges();
    if (changes.empty) return;
    this._setStatus('saving');
    try {
      await this.backend.saveUniverse(this.id, changes);
      // La biblioteca (nombre, cantidades y "última vez") se actualiza solo si algo cambió o pasó un minuto.
      const sum = summary(this.state), key = JSON.stringify([this.state.meta.name, sum]), now = Date.now();
      if (key !== this._lastTouch.key || now - this._lastTouch.at > 60_000) {
        await this.library.touch(this.id, this.state.meta.name, sum);
        this._lastTouch = { key, at: now };
      }
      // Al terminar una temporada, las viejas se archivan comprimidas (si falla, quedan guardadas sueltas).
      if (changes.put.seasons?.some((s) => s.status === 'finished')) await this.library.archiveOld?.(this.id, this.state).catch(() => 0);
      this._setStatus('saved');
    } catch (err) {
      this.state.requeue(changes);
      this._setStatus('error', err);
      throw err;
    }
  }

  async _rollback() {
    const data = await this.backend.loadUniverse(this.id);
    if (data) this.state = new UniverseState(data.meta, data);
  }

  async close() {
    try {
      await this.flush();
    } catch {
      /* el error ya quedó informado en el estado */
    } finally {
      try {
        await this.backend.closeUniverse?.(this.id);
      } finally {
        this._releaseLock();
        this.onClosed?.();
      }
    }
  }
}
