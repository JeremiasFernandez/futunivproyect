// Plantillas descargables. El catálogo y los universos se publican aparte de la app (ver scripts/publicar-plantilla.mjs)
// y se bajan desde adentro del juego: la persona nunca sale de la app ni ve de dónde vienen.
// Lo que se descarga queda guardado en el dispositivo, así se puede volver a usar sin internet.

export const TEMPLATE_BASE = 'https://raw.githubusercontent.com/JeremiasFernandez/futuniv-plantillas/main/';
export const TEMPLATE_REPO_URL = 'https://github.com/JeremiasFernandez/futuniv-plantillas';
export const NEW_TEMPLATE_DAYS = 14;
const FAVORITES_KEY = 'futuniv-plantillas-favoritas';
const CATALOG_KEY = 'futuniv-plantillas-catalogo';
const CACHE_NAME = 'futuniv-plantillas';
const MAX_BYTES = 40 * 1024 * 1024;

const urlOf = (path) => TEMPLATE_BASE + path;
const universeUrl = (t) => `${urlOf(t.file)}?v=${encodeURIComponent(t.version ?? '')}`;
const hasCache = () => typeof caches !== 'undefined';
const openCache = () => (hasCache() ? caches.open(CACHE_NAME).catch(() => null) : Promise.resolve(null));
const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

async function fetchWithTimeout(url, ms) {
  const ctrl = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try {
    const res = await fetch(url, { cache: 'no-store', signal: ctrl?.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } finally { if (timer) clearTimeout(timer); }
}

// Acepta solo entradas con lo mínimo; el resto de los datos se muestran si vienen.
function cleanCatalog(raw) {
  const list = Array.isArray(raw?.templates) ? raw.templates : [];
  return list.filter((t) => t && typeof t.id === 'string' && typeof t.title === 'string' && typeof t.file === 'string' && !/(^|\/)\.\.(\/|$)|^[a-z]+:/i.test(t.file + (t.image ?? '') + (t.details ?? '')))
    .map((t) => ({ ...t, tags: Array.isArray(t.tags) ? t.tags.filter((x) => typeof x === 'string').map((x) => x.toLowerCase()) : [] }));
}

export const isNewTemplate = (t, now = Date.now()) => {
  const at = Date.parse(t.publishedAt ?? '');
  return Number.isFinite(at) && now - at < NEW_TEMPLATE_DAYS * 86400000 && now >= at;
};

// Devuelve { items, offline }. Sin conexión se usa el último catálogo conocido y solo se ofrecen las guardadas.
export async function loadTemplates({ now = Date.now() } = {}) {
  let catalog = null;
  let offline = false;
  try {
    catalog = cleanCatalog(await (await fetchWithTimeout(urlOf('catalogo.json'), 8000)).json());
    storage()?.setItem(CATALOG_KEY, JSON.stringify({ templates: catalog }));
  } catch {
    offline = true;
    try { catalog = cleanCatalog(JSON.parse(storage()?.getItem(CATALOG_KEY) ?? 'null')); } catch { catalog = []; }
  }
  const cache = await openCache();
  const items = [];
  for (const t of catalog) {
    const current = cache ? await cache.match(universeUrl(t)).catch(() => null) : null;
    const older = current || !cache ? null : await cache.match(urlOf(t.file), { ignoreSearch: true }).catch(() => null);
    const saved = !!(current || older);
    const savedBytes = saved ? Number((current || older).headers.get('content-length')) || (await (current || older).clone().blob()).size : 0;
    if (offline && !saved) continue;
    const cachedImage = t.image && cache ? await cache.match(urlOf(t.image)).catch(() => null) : null;
    const image = cachedImage ? URL.createObjectURL(await cachedImage.blob()) : t.image ? urlOf(t.image) : null;
    items.push({
      ...t,
      image,
      imagePath: t.image ?? null,
      isNew: isNewTemplate(t, now),
      saved,
      savedBytes,
      outdated: saved && !current,
      favorite: isFavorite(t.id),
      loadDetails: () => loadTemplateDetails(t, { offline }),
      loadUniverse: () => downloadTemplate(t, { offline }),
    });
  }
  return { items, offline };
}

// Baja (o lee de lo guardado) el universo de una plantilla.
export async function downloadTemplate(t, { offline = false } = {}) {
  const cache = await openCache();
  if (!offline) {
    try {
      const res = await fetchWithTimeout(universeUrl(t), 60000);
      const size = Number(res.headers.get('content-length')) || 0;
      if (size > MAX_BYTES) throw new Error('La plantilla es demasiado grande.');
      const text = await res.text();
      if (text.length > MAX_BYTES) throw new Error('La plantilla es demasiado grande.');
      const universe = JSON.parse(text.replace(/^﻿/, ''));
      if (cache) {
        // Se guarda esta versión y se borran las anteriores de la misma plantilla.
        for (const old of await cache.keys()) if (old.url.split('?')[0] === urlOf(t.file)) await cache.delete(old);
        await cache.put(universeUrl(t), new Response(text, { headers: { 'content-type': 'application/json' } }));
        const image = t.imagePath ?? t.image;
        if (image && !/^(blob|data|https?):/.test(image)) await fetch(urlOf(image)).then((r) => (r.ok ? cache.put(urlOf(image), r) : null)).catch(() => {});
      }
      return universe;
    } catch (err) {
      if (err?.message === 'La plantilla es demasiado grande.') throw err;
      // Si falló la red pero hay una copia guardada, se usa esa.
    }
  }
  const saved = cache ? await cache.match(urlOf(t.file), { ignoreSearch: true }).catch(() => null) : null;
  if (saved) return JSON.parse((await saved.text()).replace(/^﻿/, ''));
  throw new Error('No se pudo descargar la plantilla. Revisá tu conexión e intentá de nuevo.');
}

// Ficha de la plantilla (competiciones, clubes, escudos). También queda guardada para verla sin internet.
export async function loadTemplateDetails(t, { offline = false } = {}) {
  if (!t.details) return null;
  const url = `${urlOf(t.details)}?v=${encodeURIComponent(t.version ?? '')}`;
  const cache = await openCache();
  if (!offline) {
    try {
      const res = await fetchWithTimeout(url, 15000);
      const text = await res.text();
      if (cache) {
        for (const old of await cache.keys()) if (old.url.split('?')[0] === urlOf(t.details)) await cache.delete(old);
        await cache.put(url, new Response(text, { headers: { 'content-type': 'application/json' } }));
      }
      return JSON.parse(text);
    } catch { /* sigue con lo guardado */ }
  }
  const saved = cache ? await cache.match(urlOf(t.details), { ignoreSearch: true }).catch(() => null) : null;
  return saved ? JSON.parse(await saved.text()) : null;
}

// Borra del dispositivo lo descargado de una plantilla (universo, portada y ficha).
export async function deleteSavedTemplate(t) {
  const cache = await openCache();
  if (!cache) return;
  const paths = [t.file, t.imagePath ?? t.image, t.details].filter((p) => p && !/^(blob|data|https?):/.test(p)).map(urlOf);
  for (const req of await cache.keys()) if (paths.includes(req.url.split('?')[0])) await cache.delete(req);
}

// ---------- Favoritas ----------
function favoriteIds() {
  try { return new Set(JSON.parse(storage()?.getItem(FAVORITES_KEY) ?? '[]')); } catch { return new Set(); }
}
export const isFavorite = (id) => favoriteIds().has(id);
export function toggleFavorite(id) {
  const ids = favoriteIds();
  if (ids.has(id)) ids.delete(id); else ids.add(id);
  storage()?.setItem(FAVORITES_KEY, JSON.stringify([...ids]));
  return ids.has(id);
}

// "1,2 MB", "850 KB".
export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(n / 1024)).toLocaleString('es-AR')} KB`;
}
