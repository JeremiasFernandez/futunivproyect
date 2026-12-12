import { migrateYears } from '../core/years.js';
import { syncPreparingSeasons } from '../core/seasons.js';
import { migrateCoaches, fillVacancies } from '../core/coaches.js';
import { ensureLives } from '../core/lives.js';
import { ensurePresidentPeople } from '../core/presidents.js';
import { ensureRarity } from '../core/rarityMigration.js';
import { settleFans } from '../core/fanClubs.js';
import { validateSnapshot, encodeSeed, decodeSeed } from './seeds.js';
import { startingSetup } from '../core/startingSetup.js';
import { DomainError } from '../core/errors.js';
import { newId, newSeed } from '../core/ids.js';
import { UniverseState, createUniverseMeta, STORES } from '../core/state.js';
import { SCHEMA_VERSION, DEFAULT_ELO, isPlayerRole } from '../core/constants.js';
import { summary } from '../core/selectors.js';
import { UniverseSession } from './session.js';
import { trimNews } from '../core/press.js';
import { packData, unpackData } from './compact.js';
import { seasonMatches } from '../core/compQueries.js';

// Se archivan las temporadas terminadas que ya tienen al menos una edición más nueva terminada de la misma competición
// (comprimidas se siguen viendo y editando igual: solo ocupan unas 4 veces menos).
export const KEEP_RECENT = 1;

function cleanUniverseName(name) {
  const n = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!n) throw new DomainError('El universo necesita un nombre.', 'NAME_REQUIRED');
  if (n.length > 60) throw new DomainError('El nombre del universo es demasiado largo (máximo 60 caracteres).', 'NAME_TOO_LONG');
  return n;
}

// Migraciones de esquema. Devuelve { data, changed }.
// v2 -> v3: se agregan las colecciones de competiciones (vacías).
// v1 -> v2: el ELO pasa a ser automático. Equipos y jugadores vuelven a 500 y se descartan los
// campos editables anteriores (rating / overall).
function migrate(data) {
  if (data.meta.schemaVersion > SCHEMA_VERSION) {
    throw new DomainError('Este universo fue creado con una versión más nueva de la aplicación.', 'NEWER_SCHEMA');
  }
  let changed = false;
  if (data.meta.schemaVersion < 2) {
    for (const t of data.teams) {
      delete t.rating;
      t.elo = DEFAULT_ELO;
    }
    for (const p of data.persons) {
      delete p.overall;
      p.elo = isPlayerRole(p.role) ? DEFAULT_ELO : null;
    }
    delete data.meta.config.initialRating;
    data.meta.schemaVersion = 2;
    changed = true;
  }
  if (data.meta.schemaVersion < 3) {
    // v2 -> v3: aparecen las competiciones, temporadas, cruces y partidos (colecciones vacías).
    for (const s of ['competitions', 'seasons', 'ties', 'matches']) data[s] = data[s] || [];
    data.meta.schemaVersion = 3;
    changed = true;
  }
  const legacy=(data.competitions??[]).filter(c=>'prestige' in c);
  if(!Number.isFinite(data.meta.federationPrestige)){
    data.meta.federationPrestige=legacy.reduce((best,c)=>Number.isFinite(c.prestige)?Math.max(best,Math.min(100,c.prestige)):best,1);
    changed=true;
  }
  for(const comp of legacy){ delete comp.prestige; changed=true; }
  return { data, changed };
}

// Lista de universos y operaciones sobre ellos. Cada universo es una partida totalmente independiente.
export class Library {
  constructor(backend, now = () => Date.now()) {
    this._open = new Map(); // universos abiertos en una sesión (id → sesión)
    this.backend = backend;
    this.now = now;
  }

  async list() {
    await Promise.all([...this._open.values()].map((s) => s.flush().catch(() => {})));
    const entries = await this.backend.listLibrary();
    return entries.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async create(name) {
    const meta = createUniverseMeta(cleanUniverseName(name), this.now());
    const state = new UniverseState(meta);
    state.touchMeta();
    await this.backend.saveUniverse(meta.id, state.takeChanges(), { create: true });
    const entry = { id: meta.id, name: meta.name, createdAt: meta.createdAt, updatedAt: this.now(), summary: summary(state) };
    await this.backend.putLibraryEntry(entry);
    return entry;
  }

  async open(id) {
    const release = await this.backend.acquireLock(id);
    if (!release) {
      throw new DomainError('Este universo ya está abierto en otra pestaña. Cerrala para poder editarlo acá.', 'LOCKED');
    }
    try {
      const raw = await this.backend.loadUniverse(id);
      if (!raw) throw new DomainError('No se encontró el universo.', 'UNIVERSE_NOT_FOUND');
      const { data, changed } = migrate(raw);
      const state = new UniverseState(data.meta, data);
      const updatedSelections = syncPreparingSeasons(state);
      const upgradedCoaches = migrateCoaches(state);
      migrateYears(state);
      if (upgradedCoaches) fillVacancies(state);
      const lived = ensureLives(state);
      const presidents = ensurePresidentPeople(state);
      const rarity = ensureRarity(state);
      const fans = settleFans(state);
      const trimmed = trimNews(state.meta.newsroom);
      if (trimmed) state.touchMeta();
      if (changed) {
        for(const c of state.competitions.values())state.put('competitions',c);
        for (const t of state.teams.values()) state.put('teams', t);
        for (const p of state.persons.values()) state.put('persons', p);
        state.touchMeta();
      }
      // Universos guardados antes del formato compacto: backup primero y después se reescriben los partidos comprimidos.
      const legacy = raw.legacyMatches > 0;
      if (legacy) {
        await this.backup(id);
        for (const m of state.matches.values()) if (m.report) state.put('matches', m);
      }
      const session = new UniverseSession({ backend: this.backend, library: this, state, releaseLock: release });
      if (changed || upgradedCoaches || updatedSelections || lived || presidents || rarity || fans || legacy || trimmed) await session.flush();
      this._open.set(id, session);
      session.onClosed = () => { if (this._open.get(id) === session) this._open.delete(id); };
      await this.archiveOld(id, state).catch(() => 0); // si falla, los partidos siguen guardados sueltos
      return session;
    } catch (err) {
      release();
      throw err;
    }
  }

  // Comprime en un solo bloque los partidos de cada temporada vieja. No cambia nada en memoria: al abrir el universo
  // se descomprimen y todo sigue disponible (estadísticas, historiales, partidos). Devuelve cuántas archivó.
  async archiveOld(id, state) {
    if (!this.backend.archiveSeasons) return 0;
    const archived = new Set(await this.backend.listArchives(id));
    const loose = new Set(await this.backend.looseMatchIds(id));
    const byComp = new Map();
    for (const s of state.seasons.values()) {
      if (s.status !== 'finished') continue;
      if (!byComp.has(s.competitionId)) byComp.set(s.competitionId, []);
      byComp.get(s.competitionId).push(s);
    }
    const items = [];
    for (const list of byComp.values()) {
      list.sort((a, b) => (a.finishedSeq ?? 0) - (b.finishedSeq ?? 0) || (a.number ?? 0) - (b.number ?? 0));
      for (const s of list.slice(0, Math.max(0, list.length - KEEP_RECENT))) {
        const matches = seasonMatches(state, s.id);
        // Ya archivada y sin copias sueltas (por ejemplo, un partido que se modificó después): no hay nada que hacer.
        if (archived.has(s.id) && !matches.some((m) => loose.has(m.id))) continue;
        if (matches.length) items.push({ seasonId: s.id, matches });
      }
    }
    await this.backend.archiveSeasons(id, items);
    return items.length;
  }

  async touch(id, name, sum) {
    const entries = await this.backend.listLibrary();
    const entry = entries.find((e) => e.id === id);
    if (!entry) return;
    await this.backend.putLibraryEntry({ ...entry, name, summary: sum, updatedAt: this.now() });
  }

  // Renombrar un universo que NO está abierto en una sesión (para el abierto usar session.run).
  async rename(id, name) {
    const clean = cleanUniverseName(name);
    const meta = await this.backend.loadMeta(id);
    if (!meta) throw new DomainError('No se encontró el universo.', 'UNIVERSE_NOT_FOUND');
    meta.name = clean;
    await this.backend.saveUniverse(id, { meta, put: {}, del: {} });
    const entries = await this.backend.listLibrary();
    const entry = entries.find((e) => e.id === id);
    if (entry) await this.backend.putLibraryEntry({ ...entry, name: clean });
  }

  async remove(id, onBlocked) {
    const release = await this.backend.acquireLock(id);
    if (!release) throw new DomainError('Este universo está abierto en otra pestaña. Cerrala y volvé a intentar.', 'LOCKED');
    try {
      await this.backend.deleteUniverse(id, onBlocked);
      await this.backend.deleteLibraryEntry(id);
    } finally {
      release();
    }
  }

  // Copia exacta del universo (misma seed de simulación) con otra identidad.
  // El guardado va en segundo plano: antes de leer un universo abierto desde la base, se espera lo pendiente.
  async settled(id) {
    await this._open.get(id)?.flush().catch(() => {});
  }

  async duplicate(id, name) {
    await this.settled(id);
    const data = await this.backend.loadUniverse(id);
    if (!data) throw new DomainError('No se encontró el universo.', 'UNIVERSE_NOT_FOUND');
    return this.saveCopy(data,cleanUniverseName(name ?? `${data.meta.name} (copia)`));
  }

  async exportGame(id) {
    await this.settled(id);
    const data=await this.backend.loadUniverse(id);
    if(!data) throw new Error('No se encontró la partida.');
    return {format:'Futuniv',version:1,data:packData(data)};
  }

  unpack(file) {
    if(!['Futuniv','TuLigaza'].includes(file?.format) || file.version!==1 || !file.data?.meta) throw new Error('Archivo de universo inválido.');
    const {data}=migrate(unpackData(structuredClone(file.data)));
    validateSnapshot(data);
    if(data.meta.initialSetup)validateSnapshot(data.meta.initialSetup);
    return data;
  }

  async importGame(file,name) {
    const data=this.unpack(file);
    return this.saveCopy(data,cleanUniverseName(name ?? data.meta.name));
  }

  async backup(id) {
    const file=await this.exportGame(id);
    const entry={id:newId('backup_'),name:file.data.meta.name,date:this.now()};
    await this.backend.putBackup(entry,file);
    return entry;
  }
  async restoreBackup(id) {
    const file=await this.backend.readBackup(id);
    return this.importGame(file);
  }

  async shareSeed(id,kind) {
    const file=await this.exportGame(id);
    if(kind==='initial'){
      const name=file.data.meta.name;
      file.data=startingSetup(file.data.meta.initialSetup ?? unpackData(file.data));
      file.data.meta.name=name;
    }
    return encodeSeed(file,kind);
  }

  async importSeed(text,name) {
    const {kind,file}=await decodeSeed(text);
    if(kind==='full')return this.importGame(file,name);
    const data=startingSetup(this.unpack(file));
    data.meta.config.retirement??=true;
    data.meta.config.market??='normal';
    validateSnapshot(data);
    return this.saveCopy(data,cleanUniverseName(name??data.meta.name));
  }

  // Archivo de plantilla de una partida guardada, tal como empezó (sin nada jugado).
  async templateFile(id) {
    const file=await this.exportGame(id);
    const data=startingSetup(file.data.meta.initialSetup ?? unpackData(file.data));
    validateSnapshot(data);
    return {format:'Futuniv',version:1,data:packData(data)};
  }

  async useTemplate(file,name) {
    const data=startingSetup(this.unpack(file));
    data.meta.seed=newSeed();
    data.meta.config.retirement??=true; // universo nuevo: retiro por edad activado salvo que la plantilla diga otra cosa
    data.meta.config.market??='normal'; // y con mercado entre clubes (V0.25), salvo que la plantilla diga otra cosa
    validateSnapshot(data);
    return this.saveCopy(data,cleanUniverseName(name));
  }

  async saveCopy(data,newName) {
    const meta = { ...data.meta, id: newId('u_'), name: newName, createdAt: this.now() };
    const changes = { meta, put: {}, del: {} };
    for (const s of STORES) changes.put[s] = data[s];
    const state = new UniverseState(meta, data);
    const entry = { id: meta.id, name: newName, createdAt: meta.createdAt, updatedAt: this.now(), summary: summary(state) };
    await this.backend.saveUniverse(meta.id, changes, { create: true });
    try {
      await this.backend.putLibraryEntry(entry);
    } catch (error) {
      await this.backend.deleteUniverse(meta.id);
      throw error;
    }
    return entry;
  }
}
