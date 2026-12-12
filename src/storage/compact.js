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
// Nombres (formato 3): cada partido guardaba el nombre de cada jugador, DT y club, repetido en todos sus partidos.
// Ahora se guardan en un diccionario { id: nombre } y en el partido queda NAME_REF. El diccionario solo crece:
// cada id guarda el primer nombre con el que apareció y, si después alguien cambia de nombre, sus partidos nuevos
// llevan el nombre escrito como antes. Así no se pierde nada aunque se borre o se renombre a alguien.
// El diccionario de los partidos sueltos va en un registro propio del universo; cada temporada archivada lleva el
// suyo adentro del bloque comprimido. Los archivos exportados no usan diccionario (llevan los nombres escritos).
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
const PACKED_NAMES = 3; // igual que el 2, pero con los nombres en un diccionario
const NAME_REF = 1; // "el nombre está en el diccionario"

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

export const isPacked = (match) => match?.report?.$pk === PACKED || match?.report?.$pk === PACKED_NAMES;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Un nombre que vale exactamente NAME_REF no se podría distinguir de la referencia: ese partido va sin diccionario.
function namesSafe(match) {
  if ((match.coaches ?? []).some((c) => c?.name === NAME_REF)) return false;
  for (const side of match.report.sides ?? []) {
    if (side?.name === NAME_REF || side?.coach?.name === NAME_REF) return false;
    for (const p of side?.players ?? []) if (p?.name === NAME_REF) return false;
  }
  return true;
}
// Cambia el nombre por la referencia si el diccionario tiene ese mismo nombre para ese id (o lo anota si es nuevo).
function refName(obj, idKey, names) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
  const id = obj[idKey], name = obj.name;
  if (typeof id !== 'string' || typeof name !== 'string') return obj;
  if (!has.call(names, id)) names[id] = name;
  return names[id] === name ? { ...obj, name: NAME_REF } : obj;
}
function readName(obj, idKey, names) {
  if (!obj || typeof obj !== 'object' || obj.name !== NAME_REF) return obj;
  const name = names?.[obj[idKey]];
  return { ...obj, name: typeof name === 'string' ? name : '?' };
}

// names: diccionario { id: nombre } que se completa al comprimir (opcional: sin él, los nombres quedan escritos).
export function packMatch(match, names) {
  if (!match?.report || match.report.$pk) return match;
  const dict = names && namesSafe(match) ? names : null;
  const report = { ...match.report, $pk: dict ? PACKED_NAMES : PACKED };
  if (Array.isArray(report.events)) report.events = report.events.map((e) => packRow(e, EVENT_KEYS));
  const coaches = match.coaches;
  if (Array.isArray(report.sides)) report.sides = report.sides.map((side) => {
    if (!side || typeof side !== 'object') return side;
    const copy = { ...(dict ? refName(side, 'teamId', dict) : side) };
    if (Array.isArray(side.players)) copy.players = side.players.map((p) => packRow(dict ? refName(p, 'id', dict) : p, PLAYER_KEYS));
    if (side.stats && typeof side.stats === 'object') copy.stats = packRow(side.stats, STATS_KEYS);
    // El DT ya está en match.coaches: si es idéntico, se guarda solo la referencia.
    const k = side.coach ? (coaches ?? []).findIndex((c) => same(c, side.coach)) : -1;
    if (k >= 0) copy.coach = { $c: k };
    else if (dict && side.coach) copy.coach = refName(side.coach, 'id', dict);
    return copy;
  });
  const out = { ...match, report };
  if (dict && Array.isArray(coaches)) out.coaches = coaches.map((c) => refName(c, 'id', dict));
  return out;
}

export function unpackMatch(match, names) {
  if (!isPacked(match)) return match;
  const { $pk, ...report } = match.report;
  const dict = $pk === PACKED_NAMES ? names ?? {} : null;
  const coaches = dict && Array.isArray(match.coaches) ? match.coaches.map((c) => readName(c, 'id', dict)) : match.coaches;
  if (Array.isArray(report.events)) report.events = report.events.map((e) => unpackRow(e, EVENT_KEYS));
  if (Array.isArray(report.sides)) report.sides = report.sides.map((side) => {
    if (!side || typeof side !== 'object') return side;
    const out = dict ? { ...readName(side, 'teamId', dict) } : { ...side };
    if (Array.isArray(side.players)) out.players = side.players.map((p) => { const row = unpackRow(p, PLAYER_KEYS); return dict ? readName(row, 'id', dict) : row; });
    if (side.stats !== undefined && side.stats !== null) out.stats = unpackRow(side.stats, STATS_KEYS);
    if (side.coach && typeof side.coach.$c === 'number') out.coach = structuredClone(coaches[side.coach.$c]);
    else if (dict && side.coach) out.coach = readName(side.coach, 'id', dict);
    return out;
  });
  const out = { ...match, report };
  if (dict && Array.isArray(match.coaches)) out.coaches = coaches;
  return out;
}

// Datos de un universo completo (para exportar, backups y seeds).
export const packData = (data) => (data?.matches ? { ...data, matches: data.matches.map((m) => packMatch(m)) } : data);
export const unpackData = (data) => (data?.matches ? { ...data, matches: data.matches.map((m) => unpackMatch(m)) } : data);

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

// Archivo de universo para descargar: un JSON común, que se abre con cualquier editor.
export async function gameFileBlob(file) {
  return { blob: new Blob([JSON.stringify(file)], { type: 'application/json' }), ext: '.json' };
}
// Lee un archivo elegido por el usuario: el JSON de siempre o un .tuligaza comprimido de versiones anteriores.
export async function readGameFile(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return JSON.parse(isGzip(bytes) ? await gunzipText(bytes) : new TextDecoder().decode(bytes));
}

// ---------- Temporadas archivadas ----------
// Un archivo es { id: seasonId, ids: [ids de partidos], box: caja comprimida con los partidos compactos }.
// Al cargar: primero los partidos archivados y después los sueltos, que pisan a los archivados (si un partido
// archivado se modificó, su versión nueva quedó guardada suelta).
// El bloque comprimido es la lista de partidos (formato viejo) o { names, matches } (con diccionario de nombres).
const archiveContent = (content) => (Array.isArray(content) ? { names: null, matches: content } : { names: content?.names ?? {}, matches: content?.matches ?? [] });
// Comprime los partidos de una temporada en un bloque con su propio diccionario de nombres.
export async function archiveBox(matches) {
  const names = {};
  const packed = matches.map((m) => packMatch(m, names));
  return gzipJson({ names, matches: packed });
}
// looseNames: el diccionario de los partidos sueltos.
export async function mergeArchived(archives, loose, looseNames) {
  const byId = new Map();
  for (const a of archives ?? []) {
    const { names, matches } = archiveContent(await gunzipJson(a.box));
    for (const m of matches) byId.set(m.id, unpackMatch(m, names));
  }
  for (const m of loose) byId.set(m.id, unpackMatch(m, looseNames));
  return [...byId.values()];
}
// Saca de los archivos los partidos borrados. Devuelve solo los archivos que cambiaron (con ids vacíos si hay que borrarlos).
export async function rewriteArchives(archives, deletedIds) {
  const gone = new Set(deletedIds);
  const out = [];
  for (const a of archives ?? []) {
    if (!a.ids.some((id) => gone.has(id))) continue;
    const { names, matches } = archiveContent(await gunzipJson(a.box));
    const kept = matches.filter((m) => !gone.has(m.id));
    out.push({ id: a.id, ids: kept.map((m) => m.id), box: await gzipJson(names ? { names, matches: kept } : kept) });
  }
  return out;
}
