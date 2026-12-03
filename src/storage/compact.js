// ---------- Formato compacto de los partidos ----------
// Las planillas de los jugadores, los eventos y las estadísticas de cada partido se guardan como listas en vez
// de objetos: [presentes, ceros, nulos, valor, valor, ...]. Cada máscara usa un bit por campo (bit i = KEYS[i]):
// "presentes" dice qué campos existen; "ceros" y "nulos" marcan los que valen 0 o null, que no se escriben.
// Algunos textos que se repiten mucho (puesto, tipo de evento) se guardan como un número de una lista fija.
// El DT, que aparecía dos veces por partido, se guarda una sola.
//
// Es sin pérdida: unpackMatch(packMatch(m)) devuelve exactamente lo mismo (no se redondea ni se descarta nada).
// En memoria el juego siempre trabaja con los objetos completos; esto se aplica solo al guardar y exportar.
//
// IMPORTANTE: las listas de campos y de textos solo pueden crecer AGREGANDO AL FINAL. Cambiar el orden rompe lo
// guardado. Un objeto con un campo desconocido, o un valor raro, se guarda entero ({ x: objeto }): nunca se pierde nada.

export const PLAYER_KEYS = ['id', 'name', 'role', 'eloBefore', 'form', 'cards', 'moodBefore', 'goals', 'assists', 'shots', 'onTarget', 'xg',
  'saves', 'facedOnTarget', 'tackles', 'fouls', 'yellows', 'red', 'sentOffAt', 'minutes', 'rating', 'eloAfter', 'mediaAfter'];
export const EVENT_KEYS = ['minute', 'type', 'teamId', 'playerId', 'assistId', 'saved', 'keeperId'];
export const STATS_KEYS = ['goals', 'possession', 'shots', 'onTarget', 'xg', 'fouls', 'corners', 'saves', 'distanceKm'];
const WORDS = {
  role: ['arquero', 'defensor', 'mediocampista', 'delantero'],
  type: ['goal', 'yellow', 'red', 'penaltyGoal', 'penaltyMiss', 'ownGoal', 'injury'],
};
const PACKED = 2; // versión del formato, guardada en report.$pk

const has = Object.prototype.hasOwnProperty;

export function packRow(obj, keys) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { x: obj };
  for (const k in obj) if (has.call(obj, k) && obj[k] !== undefined && !keys.includes(k)) return { x: obj };
  let present = 0, zeros = 0, nulls = 0;
  const values = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (!has.call(obj, k) || obj[k] === undefined) continue;
    const v = obj[k];
    present |= 1 << i;
    if (v === 0 && !Object.is(v, -0)) { zeros |= 1 << i; continue; }
    if (v === null) { nulls |= 1 << i; continue; }
    const words = WORDS[k];
    if (words) {
      if (typeof v === 'number') return { x: obj }; // un texto que vino como número: se guarda tal cual
      const at = words.indexOf(v);
      values.push(at >= 0 ? at : v);
    } else values.push(v);
  }
  return [present, zeros, nulls, ...values];
}

export function unpackRow(row, keys) {
  if (!Array.isArray(row)) return row?.x;
  const [present, zeros, nulls] = row;
  const obj = {};
  let at = 3;
  for (let i = 0; i < keys.length; i++) {
    const bit = 1 << i;
    if (!(present & bit)) continue;
    const k = keys[i];
    if (zeros & bit) obj[k] = 0;
    else if (nulls & bit) obj[k] = null;
    else {
      const v = row[at++];
      obj[k] = WORDS[k] && typeof v === 'number' ? WORDS[k][v] : v;
    }
  }
  return obj;
}

export const isPacked = (match) => match?.report?.$pk === PACKED;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function packMatch(match) {
  if (!match?.report || match.report.$pk) return match;
  const report = { ...match.report, $pk: PACKED };
  if (Array.isArray(report.events)) report.events = report.events.map((e) => packRow(e, EVENT_KEYS));
  if (Array.isArray(report.sides)) report.sides = report.sides.map((side) => {
    if (!side || typeof side !== 'object') return side;
    const out = { ...side };
    if (Array.isArray(side.players)) out.players = side.players.map((p) => packRow(p, PLAYER_KEYS));
    if (side.stats && typeof side.stats === 'object') out.stats = packRow(side.stats, STATS_KEYS);
    // El DT ya está en match.coaches: si es idéntico, se guarda solo la referencia.
    const k = side.coach ? (match.coaches ?? []).findIndex((c) => same(c, side.coach)) : -1;
    if (k >= 0) out.coach = { $c: k };
    return out;
  });
  return { ...match, report };
}

export function unpackMatch(match) {
  if (!isPacked(match)) return match;
  const { $pk, ...report } = match.report;
  if (Array.isArray(report.events)) report.events = report.events.map((e) => unpackRow(e, EVENT_KEYS));
  if (Array.isArray(report.sides)) report.sides = report.sides.map((side) => {
    if (!side || typeof side !== 'object') return side;
    const out = { ...side };
    if (Array.isArray(side.players)) out.players = side.players.map((p) => unpackRow(p, PLAYER_KEYS));
    if (side.stats !== undefined && side.stats !== null) out.stats = unpackRow(side.stats, STATS_KEYS);
    if (side.coach && typeof side.coach.$c === 'number') out.coach = structuredClone(match.coaches[side.coach.$c]);
    return out;
  });
  return { ...match, report };
}

// Datos de un universo completo (para exportar, backups y seeds).
export const packData = (data) => (data?.matches ? { ...data, matches: data.matches.map(packMatch) } : data);
export const unpackData = (data) => (data?.matches ? { ...data, matches: data.matches.map(unpackMatch) } : data);

// ---------- Compresión (gzip del navegador) ----------
// Si el navegador no tiene CompressionStream, se guarda el texto tal cual: nunca falla, solo ocupa más.
const canGzip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
const gzipBytes = async (text) => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
const gunzipText = (bytes) => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
const isGzip = (bytes) => bytes?.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

// Caja comprimida: { gz: Uint8Array } o, sin soporte, { json: texto }.
export async function gzipJson(value) {
  const text = JSON.stringify(value);
  return canGzip() ? { gz: await gzipBytes(text) } : { json: text };
}
export async function gunzipJson(box) {
  if (box?.json !== undefined) return JSON.parse(box.json);
  return JSON.parse(await gunzipText(box.gz));
}

// Archivo de universo para descargar: comprimido (.tuligaza) si se puede, JSON si no.
export async function gameFileBlob(file) {
  const text = JSON.stringify(file);
  return canGzip() ? { blob: new Blob([await gzipBytes(text)], { type: 'application/gzip' }), ext: '.tuligaza' }
    : { blob: new Blob([text], { type: 'application/json' }), ext: '.json' };
}
// Lee un archivo elegido por el usuario: acepta el comprimido nuevo y el JSON de siempre.
export async function readGameFile(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return JSON.parse(isGzip(bytes) ? await gunzipText(bytes) : new TextDecoder().decode(bytes));
}

// ---------- Temporadas archivadas ----------
// Un archivo es { id: seasonId, ids: [ids de partidos], box: caja comprimida con los partidos compactos }.
// Al cargar: primero los partidos archivados y después los sueltos, que pisan a los archivados (si un partido
// archivado se modificó, su versión nueva quedó guardada suelta).
export async function mergeArchived(archives, loose) {
  const byId = new Map();
  for (const a of archives ?? []) for (const m of await gunzipJson(a.box)) byId.set(m.id, unpackMatch(m));
  for (const m of loose) byId.set(m.id, unpackMatch(m));
  return [...byId.values()];
}
// Saca de los archivos los partidos borrados. Devuelve solo los archivos que cambiaron (con ids vacíos si hay que borrarlos).
export async function rewriteArchives(archives, deletedIds) {
  const gone = new Set(deletedIds);
  const out = [];
  for (const a of archives ?? []) {
    if (!a.ids.some((id) => gone.has(id))) continue;
    const kept = (await gunzipJson(a.box)).filter((m) => !gone.has(m.id));
    out.push({ id: a.id, ids: kept.map((m) => m.id), box: await gzipJson(kept) });
  }
  return out;
}
