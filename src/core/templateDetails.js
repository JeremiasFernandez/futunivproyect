// Resumen y ficha de una plantilla a partir de los datos de un universo exportado.
// Lo usan el comando que publica plantillas y la app (para las plantillas personales).

const PLAYER_ROLES = new Set(['arquero', 'defensor', 'mediocampista', 'delantero']);
const live = (list) => (Array.isArray(list) ? list.filter((x) => x && !x.archived) : []);

export function templateStats(data) {
  const persons = live(data?.persons);
  return {
    teams: live(data?.teams).length,
    competitions: live(data?.competitions).length,
    players: persons.filter((p) => PLAYER_ROLES.has(p.role)).length,
    coaches: persons.filter((p) => p.role === 'dt').length,
  };
}

// Tamaño para filtrar: chico (hasta 16 clubes), mediano (17 a 39) o grande (40 o más).
export const SIZE_GROUPS = [
  { id: 'chico', label: 'Chico', hint: 'hasta 16 clubes', test: (n) => n <= 16 },
  { id: 'mediano', label: 'Mediano', hint: '17 a 39 clubes', test: (n) => n > 16 && n < 40 },
  { id: 'grande', label: 'Grande', hint: '40 o más clubes', test: (n) => n >= 40 },
];
export const sizeOf = (teams) => SIZE_GROUPS.find((g) => g.test(Number(teams) || 0))?.id ?? 'chico';

// Ficha completa: números, competiciones (con cuántos equipos juegan) y clubes, con sus escudos si tienen.
export function templateDetails(data) {
  const assets = new Map((data?.assets ?? []).map((a) => [a.id, a.dataUrl]));
  const emblem = (x) => (x?.imageId && assets.get(x.imageId)) || null;
  const seasons = data?.seasons ?? [];
  const competitions = live(data?.competitions).map((c) => {
    const edition = seasons.filter((s) => s.competitionId === c.id).sort((a, b) => (b.number ?? 0) - (a.number ?? 0))[0];
    return {
      name: String(c.name ?? ''),
      kind: c.recopa ? 'recopa' : c.kind,
      importance: Number(c.importance) || null,
      teams: edition?.participantIds?.length ?? 0,
      emblem: emblem(c),
    };
  }).sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0) || a.name.localeCompare(b.name, 'es'));
  const clubs = live(data?.teams).map((t) => ({ name: String(t.name ?? ''), emblem: emblem(t) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return { ...templateStats(data), competitionList: competitions, clubList: clubs };
}

// Escudo de la competición más importante, para usar de portada cuando no hay una.
export function mainEmblem(data) {
  return templateDetails(data).competitionList.find((c) => c.emblem)?.emblem ?? null;
}

// Etiquetas libres: en minúscula, sin espacios de más, sin repetir.
export function cleanTags(list) {
  const raw = Array.isArray(list) ? list : String(list ?? '').split(',');
  const out = [];
  for (const t of raw) {
    const tag = String(t).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 24);
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out.slice(0, 8);
}
