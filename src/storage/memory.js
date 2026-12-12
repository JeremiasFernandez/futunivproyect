import { STORES } from '../core/state.js';
import { packMatch, gzipJson, gunzipJson, mergeArchived, rewriteArchives, archiveBox } from './compact.js';

const clone = (v) => structuredClone(v);

// Backend en memoria con la misma interfaz que el de IndexedDB. Se usa en las pruebas.
export class MemoryBackend {
  constructor() {
    this.library = new Map();
    this.backups = new Map();
    this.universes = new Map(); // id -> { meta, stores: {name: Map} }
  }

  async putBackup(entry,file){this.backups.set(entry.id,{entry:clone(entry),file:await gzipJson(file)});}
  async listBackups(){return [...this.backups.values()].map(b=>clone(b.entry));}
  async readBackup(id){const b=this.backups.get(id);return b?gunzipJson(b.file):undefined;}
  async listLibrary() {
    return [...this.library.values()].map(clone);
  }
  async putLibraryEntry(entry) {
    this.library.set(entry.id, clone(entry));
  }
  async deleteLibraryEntry(id) {
    this.library.delete(id);
  }

  async loadMeta(id) {
    const u = this.universes.get(id);
    return u ? clone(u.meta) : null;
  }

  async loadUniverse(id) {
    const u = this.universes.get(id);
    if (!u) return null;
    const out = { meta: clone(u.meta) };
    for (const s of STORES) out[s] = [...u.stores[s].values()].map(clone);
    const legacyMatches = out.matches.filter((m) => m.report && !m.report.$pk).length;
    out.matches = await mergeArchived([...(u.archives?.values() ?? [])], out.matches, clone(u.names ?? {}));
    Object.defineProperty(out, 'legacyMatches', { value: legacyMatches, enumerable: false });
    return out;
  }

  async saveUniverse(id, changes) {
    let u = this.universes.get(id);
    if (!u) {
      u = { meta: null, stores: Object.fromEntries(STORES.map((s) => [s, new Map()])) };
      this.universes.set(id, u);
    }
    u.archives ??= new Map();
    for (const a of await rewriteArchives([...u.archives.values()], changes.del?.matches ?? [])) a.ids.length ? u.archives.set(a.id, a) : u.archives.delete(a.id);
    if (changes.meta) u.meta = clone(changes.meta);
    u.names ??= {};
    for (const s of STORES) {
      for (const rec of changes.put[s] || []) u.stores[s].set(rec.id, clone(s === 'matches' ? packMatch(rec, u.names) : rec));
      for (const rid of changes.del[s] || []) u.stores[s].delete(rid);
    }
  }

  async looseMatchIds(id) {
    return [...(this.universes.get(id)?.stores.matches.keys() ?? [])];
  }
  async listArchives(id) {
    return [...(this.universes.get(id)?.archives?.keys() ?? [])];
  }
  async archiveSeasons(id, items) {
    const u = this.universes.get(id);
    if (!u || !items.length) return;
    u.archives ??= new Map();
    for (const { seasonId, matches } of items) {
      u.archives.set(seasonId, { id: seasonId, ids: matches.map((m) => m.id), box: await archiveBox(matches) });
      for (const m of matches) u.stores.matches.delete(m.id);
    }
  }

  async deleteUniverse(id) {
    this.universes.delete(id);
  }

  // Bloqueo para evitar dos pestañas editando el mismo universo (en memoria siempre disponible).
  async acquireLock() {
    return () => {};
  }
}
