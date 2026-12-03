import { STORES } from '../core/state.js';
import { packMatch, unpackMatch, gzipJson, gunzipJson, mergeArchived, rewriteArchives } from './compact.js';

const ARCHIVES = 'archives'; // temporadas viejas: todos sus partidos en un solo bloque comprimido

const LIBRARY_DB = 'tuligaza-library';
const universeDbName = (id) => `tuligaza-u-${id}`;

const wrap = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const txDone = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('La escritura fue cancelada.'));
  });

function openDb(name, upgrade, version = 1, { create = true } = {}) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    let absent = false;
    let blocked = false;
    req.onupgradeneeded = (event) => {
      if (!create && event.oldVersion === 0) {
        absent = true;
        req.transaction.abort();
      } else upgrade(req.result);
    };
    req.onsuccess = () => {
      if (blocked) req.result.close();
      else resolve(req.result);
    };
    req.onerror = () => absent ? resolve(null) : reject(req.error);
    req.onblocked = () => {
      blocked = true;
      reject(new Error('La base de datos está bloqueada por otra pestaña.'));
    };
  });
}

// Persistencia real: una base IndexedDB por universo (aislamiento total) + una base liviana con la lista.
export class IdbBackend {
  constructor() {
    this._conns = new Map();
    this._lib = null;
  }

  async backupStore() {
    if(!this._backups) this._backups=openDb('tuligaza-backups',db=>{
      db.createObjectStore('files');db.createObjectStore('entries',{keyPath:'id'});
    }).catch(error=>{this._backups=null;throw error;});
    return this._backups;
  }
  async putBackup(entry,file) {
    const box=await gzipJson(file); // los backups se guardan comprimidos
    const tx=(await this.backupStore()).transaction(['files','entries'],'readwrite');
    tx.objectStore('files').put(box,entry.id);
    tx.objectStore('entries').put(entry);
    await txDone(tx);
  }
  async listBackups() {
    return wrap((await this.backupStore()).transaction('entries').objectStore('entries').getAll());
  }
  async readBackup(id) {
    const rec=await wrap((await this.backupStore()).transaction('files').objectStore('files').get(id));
    // Backups viejos: el archivo entero; nuevos: comprimidos.
    return rec && (rec.gz || rec.json !== undefined) && !rec.format ? gunzipJson(rec) : rec;
  }

  async _library() {
    if (!this._lib) {
      this._lib = await openDb(LIBRARY_DB, (db) => db.createObjectStore('universes', { keyPath: 'id' }));
    }
    return this._lib;
  }

  async _universe(id, create = false) {
    if (!this._conns.has(id)) {
      // Versión 2: tablas de competiciones. Versión 3: archivo de temporadas viejas. Es idempotente: crea solo las que faltan.
      const opening = openDb(universeDbName(id), (d) => {
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'key' });
        for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
        if (!d.objectStoreNames.contains(ARCHIVES)) d.createObjectStore(ARCHIVES, { keyPath: 'id' });
      }, 3, { create }).then((db) => {
        if (db) {
          db.onversionchange = () => {
            if (this._conns.get(id) === opening) this._conns.delete(id);
            db.close();
          };
        }
        return db;
      });
      this._conns.set(id, opening);
    }
    const opening = this._conns.get(id);
    try {
      const db = await opening;
      if (db) return db;
    } catch (error) {
      if (this._conns.get(id) === opening) this._conns.delete(id);
      throw error;
    }
    // Una lectura de una partida inexistente no deja una base vacía.
    if (this._conns.get(id) === opening) this._conns.delete(id);
    return create ? this._universe(id, true) : null;
  }

  async listLibrary() {
    const db = await this._library();
    return wrap(db.transaction('universes').objectStore('universes').getAll());
  }
  async putLibraryEntry(entry) {
    const db = await this._library();
    const tx = db.transaction('universes', 'readwrite');
    tx.objectStore('universes').put(entry);
    await txDone(tx);
  }
  async deleteLibraryEntry(id) {
    const db = await this._library();
    const tx = db.transaction('universes', 'readwrite');
    tx.objectStore('universes').delete(id);
    await txDone(tx);
  }

  async loadMeta(id) {
    const db = await this._universe(id);
    if (!db) return null;
    const rec = await wrap(db.transaction('meta').objectStore('meta').get('universe'));
    if (!rec) return null;
    const { key, ...meta } = rec;
    return meta;
  }

  async loadUniverse(id) {
    const db = await this._universe(id);
    if (!db) return null;
    const tx = db.transaction(['meta', ARCHIVES, ...STORES]);
    const [rec, stores, archives] = await Promise.all([
      wrap(tx.objectStore('meta').get('universe')),
      Promise.all(STORES.map(async (s) => [s, await wrap(tx.objectStore(s).getAll())])),
      wrap(tx.objectStore(ARCHIVES).getAll()),
    ]);
    if (!rec) return null;
    const { key, ...meta } = rec;
    const data = { meta, ...Object.fromEntries(stores) };
    // Partidos guardados con el formato viejo (sin comprimir): se avisan para convertirlos al abrir.
    const legacyMatches = data.matches.filter((m) => m.report && !m.report.$pk).length;
    data.matches = await mergeArchived(archives, data.matches);
    Object.defineProperty(data, 'legacyMatches', { value: legacyMatches, enumerable: false });
    return data;
  }

  async saveUniverse(id, changes, { create = false } = {}) {
    const db = await this._universe(id, create);
    if (!db) throw new Error('El universo ya no existe.');
    // Si se borran partidos que estaban archivados, se rearma su bloque antes de escribir (la compresión no puede
    // ocurrir dentro de la transacción).
    const gone = changes.del.matches ?? [];
    const rewritten = gone.length ? await rewriteArchives(await wrap(db.transaction(ARCHIVES).objectStore(ARCHIVES).getAll()), gone) : [];
    const tx = db.transaction(['meta', ARCHIVES, ...STORES], 'readwrite');
    for (const a of rewritten) a.ids.length ? tx.objectStore(ARCHIVES).put(a) : tx.objectStore(ARCHIVES).delete(a.id);
    if (changes.meta) tx.objectStore('meta').put({ key: 'universe', ...changes.meta });
    for (const s of STORES) {
      const store = tx.objectStore(s);
      for (const rec of changes.put[s] || []) store.put(s === 'matches' ? packMatch(rec) : rec);
      for (const rid of changes.del[s] || []) store.delete(rid);
    }
    await txDone(tx);
  }

  async looseMatchIds(id) {
    const db = await this._universe(id);
    return db ? wrap(db.transaction('matches').objectStore('matches').getAllKeys()) : [];
  }

  async listArchives(id) {
    const db = await this._universe(id);
    return db ? wrap(db.transaction(ARCHIVES).objectStore(ARCHIVES).getAllKeys()) : [];
  }

  // Guarda cada temporada como un bloque comprimido y borra sus partidos sueltos, en una sola escritura.
  async archiveSeasons(id, items) {
    const db = await this._universe(id);
    if (!db || !items.length) return;
    const records = await Promise.all(items.map(async ({ seasonId, matches }) =>
      ({ id: seasonId, ids: matches.map((m) => m.id), box: await gzipJson(matches.map(packMatch)) })));
    const tx = db.transaction([ARCHIVES, 'matches'], 'readwrite');
    for (const r of records) {
      tx.objectStore(ARCHIVES).put(r);
      for (const mid of r.ids) tx.objectStore('matches').delete(mid);
    }
    await txDone(tx);
  }

  async closeUniverse(id) {
    const opening = this._conns.get(id);
    this._conns.delete(id);
    const db = await opening?.catch(() => null);
    db?.close();
  }

  async deleteUniverse(id, onBlocked) {
    await this.closeUniverse(id);
    await new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase(universeDbName(id));
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => onBlocked?.();
    });
  }

  // Evita que dos pestañas editen el mismo universo a la vez. Devuelve una función para soltar el bloqueo,
  // o null si otra pestaña ya lo tiene. Si el navegador no soporta Web Locks, no bloquea.
  async acquireLock(id) {
    if (typeof navigator === 'undefined' || !navigator.locks) return () => {};
    return new Promise((resolve) => {
      navigator.locks.request(`tuligaza-universe-${id}`, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(null);
          return undefined;
        }
        return new Promise((release) => resolve(() => release()));
      });
    });
  }
}
