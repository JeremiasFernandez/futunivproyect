// Plantillas personales: universos propios guardados en este dispositivo para empezar partidas nuevas.
// Se guardan en dos almacenes: la ficha (liviana, para listar) y el archivo del universo (para usarla).
import { templateDetails } from '../core/templateDetails.js';

const DB = 'futuniv-mis-plantillas';
const newId = () => 'mine_' + Math.random().toString(36).slice(2, 10);

// Backend en memoria para tests o navegadores sin IndexedDB.
export function memoryTemplateStore() {
  const meta = new Map(), files = new Map();
  return {
    async list() { return [...meta.values()].map((m) => structuredClone(m)); },
    async get(id) { return meta.has(id) ? structuredClone(meta.get(id)) : null; },
    async file(id) { return files.has(id) ? structuredClone(files.get(id)) : null; },
    async put(m, f) { meta.set(m.id, structuredClone(m)); if (f) files.set(m.id, structuredClone(f)); },
    async remove(id) { meta.delete(id); files.delete(id); },
  };
}

function idbTemplateStore() {
  let dbp = null;
  const open = () => (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('meta', { keyPath: 'id' }); req.result.createObjectStore('files'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
  const tx = async (stores, mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(stores, mode);
      let out;
      Promise.resolve(fn(t)).then((v) => { out = v; });
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  };
  const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  return {
    list: () => tx(['meta'], 'readonly', (t) => req(t.objectStore('meta').getAll())),
    get: (id) => tx(['meta'], 'readonly', (t) => req(t.objectStore('meta').get(id))).then((v) => v ?? null),
    file: (id) => tx(['files'], 'readonly', (t) => req(t.objectStore('files').get(id))).then((v) => v ?? null),
    put: (m, f) => tx(['meta', 'files'], 'readwrite', (t) => { t.objectStore('meta').put(m); if (f) t.objectStore('files').put(f, m.id); }),
    remove: (id) => tx(['meta', 'files'], 'readwrite', (t) => { t.objectStore('meta').delete(id); t.objectStore('files').delete(id); }),
  };
}

let defaultStore = null;
export const templateStore = () => (defaultStore ??= typeof indexedDB === 'undefined' ? memoryTemplateStore() : idbTemplateStore());

// Guarda una plantilla nueva a partir del archivo de un universo ({ format, version, data }).
export async function saveMyTemplate(store, { file, title, description = '', image = null, sourceName = null, now = Date.now() }) {
  const details = templateDetails(file.data);
  const meta = {
    id: newId(),
    title: (title || sourceName || 'Mi plantilla').trim().slice(0, 60),
    description: description.trim().slice(0, 400),
    image,
    sourceName,
    createdAt: now,
    updatedAt: now,
    bytes: JSON.stringify(file).length,
    details,
    teams: details.teams, competitions: details.competitions, players: details.players, coaches: details.coaches,
  };
  await store.put(meta, file);
  return meta;
}

export async function updateMyTemplate(store, id, { title, description, image }, now = Date.now()) {
  const meta = await store.get(id);
  if (!meta) throw new Error('No se encontró la plantilla.');
  if (title !== undefined) meta.title = title.trim().slice(0, 60) || meta.title;
  if (description !== undefined) meta.description = description.trim().slice(0, 400);
  if (image !== undefined) meta.image = image;
  meta.updatedAt = now;
  await store.put(meta);
  return meta;
}
