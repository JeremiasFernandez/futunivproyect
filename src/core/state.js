import { SCHEMA_VERSION } from './constants.js';
import { newId, newSeed } from './ids.js';

export const STORES = ['teams', 'persons', 'stints', 'transfers', 'assets', 'competitions', 'seasons', 'ties', 'matches'];

export function createUniverseMeta(name, now = Date.now()) {
  return {
    id: newId('u_'),
    name,
    seed: newSeed(),
    schemaVersion: SCHEMA_VERSION,
    seq: 0,
    createdAt: now,
    config: { departures: 'normal', departureMode: 'ask', matchBalance: 'normal', retirement: true, market: 'normal' }, federationPrestige: 1,
  };
}

// Estado en memoria de UN universo. Todas las colecciones son Maps por id.
// Cada cambio queda registrado como "sucio" para que la capa de persistencia escriba solo lo modificado.
const stintSig = (s) => `${s.personId}|${s.teamId}|${s.fromSeq}|${s.toSeq ?? ''}|${s.role}`;

export class UniverseState {
  constructor(meta, data = {}) {
    this.meta = meta;
    this.version = 0;
    // Cuántas veces se escribió cada tipo de dato: los cachés que dependen solo de partidos (o de personas)
    // pueden saber si algo cambió sin recorrer todo.
    this.storeVer = {};
    // Registro de los partidos escritos (en orden) y cuántos se borraron: el índice histórico lee solo lo nuevo.
    this.matchLog = [];
    this.matchRemoved = 0;
    this._idx = null;
    this._idxVersion = -1;
    this._stintTouched = new Set();
    this._idxSig = new Map();
    this._metaDirty = false;
    this._dirtyPut = {};
    this._dirtyDel = {};
    for (const s of STORES) {
      this[s] = new Map();
      this._dirtyPut[s] = new Map();
      this._dirtyDel[s] = new Set();
      for (const rec of data[s] || []) this[s].set(rec.id, rec);
    }
  }

  nextSeq() {
    this.meta.seq += 1;
    this._metaDirty = true;
    this.version++;
    return this.meta.seq;
  }

  touchMeta() {
    this._metaDirty = true;
    this.version++;
  }

  put(store, rec) {
    if (store === 'stints') this._stintTouched.add(rec.id);
    this[store].set(rec.id, rec);
    this._dirtyPut[store].set(rec.id, rec);
    this._dirtyDel[store].delete(rec.id);
    this.storeVer[store] = (this.storeVer[store] ?? 0) + 1;
    if (store === 'matches') this.matchLog.push(rec.id);
    this.version++;
    return rec;
  }

  remove(store, id) {
    if (store === 'stints') this._stintTouched.add(id);
    this[store].delete(id);
    this._dirtyPut[store].delete(id);
    this._dirtyDel[store].add(id);
    this.storeVer[store] = (this.storeVer[store] ?? 0) + 1;
    if (store === 'matches') this.matchRemoved++;
    this.version++;
  }

  // Devuelve y limpia los cambios pendientes.
  takeChanges() {
    const ch = { meta: this._metaDirty ? { ...this.meta, config: { ...this.meta.config } } : null, put: {}, del: {}, empty: !this._metaDirty };
    for (const s of STORES) {
      ch.put[s] = [...this._dirtyPut[s].values()];
      ch.del[s] = [...this._dirtyDel[s]];
      if (ch.put[s].length || ch.del[s].length) ch.empty = false;
      this._dirtyPut[s].clear();
      this._dirtyDel[s].clear();
    }
    this._metaDirty = false;
    return ch;
  }

  // Si el guardado falla, los cambios vuelven a quedar pendientes.
  requeue(ch) {
    if (ch.meta) this._metaDirty = true;
    for (const s of STORES) {
      for (const rec of ch.put[s]) if (this[s].has(rec.id)) this._dirtyPut[s].set(rec.id, this[s].get(rec.id));
      for (const id of ch.del[s]) if (!this[s].has(id)) this._dirtyDel[s].add(id);
    }
  }

  // Índices derivados de los stints (planteles). Se rehacen solo si algún stint cambió de club, de persona,
  // de fecha o se dio de alta o baja: actualizar el contrato de un DT no obliga a reconstruir todo.
  index() {
    if (this._idx && this._idxVersion === this.version) return this._idx;
    if (this._idx && this._stintTouched.size <= 64 && this._patchIndex()) {
      this._stintTouched.clear();
      this._idxVersion = this.version;
      return this._idx;
    }
    this._stintTouched.clear();
    this._idxSig = new Map();
    const stintsByPerson = new Map();
    const activeByPerson = new Map();
    const activeByTeam = new Map();
    for (const s of this.stints.values()) {
      this._idxSig.set(s.id, stintSig(s));
      if (!stintsByPerson.has(s.personId)) stintsByPerson.set(s.personId, []);
      stintsByPerson.get(s.personId).push(s);
      if (s.toSeq == null) {
        activeByPerson.set(s.personId, s);
        if (!activeByTeam.has(s.teamId)) activeByTeam.set(s.teamId, []);
        activeByTeam.get(s.teamId).push(s.personId);
      }
    }
    for (const list of stintsByPerson.values()) list.sort((a, b) => a.fromSeq - b.fromSeq);
    this._idx = { stintsByPerson, activeByPerson, activeByTeam };
    this._idxVersion = this.version;
    return this._idx;
  }

  // Actualiza el índice solo con los stints que cambiaron (un pase, un contrato que termina), en vez de recorrer
  // todos los de la historia. Las listas no se modifican: se reemplazan por copias, así quien esté recorriendo una
  // no ve cambios a mitad de camino. Devuelve false si algo no cuadra y conviene reconstruir de cero.
  _patchIndex() {
    const { stintsByPerson, activeByPerson, activeByTeam } = this._idx;
    for (const id of this._stintTouched) {
      const cur = this.stints.get(id);
      const sig = cur ? stintSig(cur) : undefined;
      const oldSig = this._idxSig.get(id);
      if (sig === oldSig) continue;
      if (oldSig !== undefined) {
        const [personId, teamId, , toSeq] = oldSig.split('|');
        const list = stintsByPerson.get(personId);
        if (!list || !list.some((x) => x.id === id)) return false;
        const rest = list.filter((x) => x.id !== id);
        if (rest.length) stintsByPerson.set(personId, rest); else stintsByPerson.delete(personId);
        if (toSeq === '') {
          const team = activeByTeam.get(teamId);
          const at = team ? team.indexOf(personId) : -1;
          if (at < 0) return false;
          const left = team.slice(0, at).concat(team.slice(at + 1));
          if (left.length) activeByTeam.set(teamId, left); else activeByTeam.delete(teamId);
          if (activeByPerson.get(personId)?.id === id) {
            const other = rest.filter((x) => x.toSeq == null).at(-1);
            if (other) activeByPerson.set(personId, other); else activeByPerson.delete(personId);
          }
        }
        this._idxSig.delete(id);
      }
      if (cur) {
        this._idxSig.set(id, sig);
        const list = stintsByPerson.get(cur.personId) ?? [];
        stintsByPerson.set(cur.personId, [...list, cur].sort((a, b) => a.fromSeq - b.fromSeq));
        if (cur.toSeq == null) {
          activeByPerson.set(cur.personId, cur);
          activeByTeam.set(cur.teamId, [...(activeByTeam.get(cur.teamId) ?? []), cur.personId]);
        }
      }
    }
    return true;
  }
}
