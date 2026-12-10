import { seasonTitles, countedTitles } from './titles.js';
import { importanceOf, titleImportance } from './importance.js';
import { seasonStandings } from './compQueries.js';
import { cupReached } from './coachGoals.js';

// ---------- Nivel del club: su grandeza histórica ----------
// El nivel NO depende del ELO (el ELO sigue mandando en los tiers S/A/B/C). Mide lo que el club
// hizo en la historia del universo y se recalcula siempre desde el historial, así que no se guarda
// nada y funciona igual con partidas viejas.
//
// Grandeza = gloria de sus títulos + puntos de campaña de cada edición terminada.
//   · Gloria: lo de siempre (Menor 1, Común 2, Importante 4, Grande 8, Máxima 15).
//   · Campaña: cada edición terminada suma  peso × (1 + 2 × rendimiento) / 4,
//     donde peso es la gloria de esa competición y rendimiento va de 0 (último / eliminado de entrada)
//     a 1 (primero / campeón). Jugar la primera ya suma algo; quedar arriba suma el triple.
//     Ejemplo en una liga Importante (peso 4): campeón 4 + 3 = 7, mitad de tabla 2, último 1.
//     En una de ascenso (peso 2): campeón 2 + 1,5 = 3,5, mitad de tabla 1.
// El nivel es relativo al resto del universo (una pirámide): pocos gigantes y muchos chicos.

export const GREATNESS_LEVELS = [
  { level: 1, id: 'chico', label: 'Chico', upTo: 1 },
  { level: 2, id: 'mediano', label: 'Mediano', upTo: 0.8 },
  { level: 3, id: 'tradicional', label: 'Tradicional', upTo: 0.5 },
  { level: 4, id: 'grande', label: 'Grande', upTo: 0.25 },
  { level: 5, id: 'gigante', label: 'Gigante', upTo: 0.08 },
];
export const greatnessLevel = (level) => GREATNESS_LEVELS[level - 1] ?? null;

// Rendimiento de cada equipo en una edición terminada: Map(teamId -> 0..1). Una edición terminada no
// cambia más, así que se guarda en memoria (no en la partida) por id y cierre.
const performanceCache = new Map();
export function seasonPerformance(state, season) {
  const key = season.id + '|' + (season.finishedSeq ?? '') + '|' + season.participantIds.length;
  const hit = performanceCache.get(key);
  if (hit) return hit;
  const out = new Map();
  try {
    const comp = state.competitions.get(season.competitionId);
    if (comp?.kind === 'league') {
      const rows = seasonStandings(state, season);
      const n = rows.length;
      for (const row of rows) out.set(row.teamId, n > 1 ? (n - row.position) / (n - 1) : 1);
    } else {
      for (const id of season.participantIds) {
        const r = cupReached(state, season, id);
        const total = (season.structure?.groups?.length ? 1 : 0) + (season.structure?.rounds?.length ?? 0);
        out.set(id, season.championId === id ? 1 : total ? Math.min(1, r.steps / total) : 0);
      }
    }
  } catch {
    // Una edición rara o incompleta de una versión vieja no rompe el cálculo: solo no suma campaña.
    for (const id of season.participantIds) if (!out.has(id)) out.set(id, 0);
  }
  if (performanceCache.size > 5000) performanceCache.clear();
  performanceCache.set(key, out);
  return out;
}

export const campaignPoints = (weight, performance) => weight * (1 + 2 * performance) / 4;

// Grandeza de todos los equipos: Map(teamId -> { glory, campaign, score, seasons, titles }).
export function greatnessScores(state) {
  const out = new Map();
  const row = (id) => {
    if (!out.has(id)) out.set(id, { glory: 0, campaign: 0, score: 0, seasons: 0, titles: 0 });
    return out.get(id);
  };
  for (const season of state.seasons.values()) {
    if (season.status === 'setup') continue;
    const weight = importanceOf(state, season.competitionId).glory;
    for (const t of countedTitles(state, season)) if (t.championId) { const r = row(t.championId); r.glory += titleImportance(state, t).glory; r.titles++; }
    if (season.status !== 'finished') continue;
    for (const [id, perf] of seasonPerformance(state, season)) { const r = row(id); r.campaign += campaignPoints(weight, perf); r.seasons++; }
  }
  for (const r of out.values()) r.score = Math.round((r.glory + r.campaign) * 10) / 10;
  return out;
}

// Reparte niveles 1..5 según el puesto en la tabla de grandeza. Los empatados comparten nivel.
// Si nadie tiene historia todavía, nadie tiene nivel (sería arbitrario).
// teams: [{id, name}], scores: Map(id -> number) -> Map(id -> {level, rank, total, score})
export function computeGreatnessLevels(teams, scores) {
  const out = new Map();
  const score = (t) => scores.get(t.id) ?? 0;
  if (!teams.length || teams.every((t) => score(t) === score(teams[0]))) return out;
  const sorted = [...teams].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, 'es'));
  const n = sorted.length;
  sorted.forEach((t) => {
    const rank = 1 + sorted.filter((o) => score(o) > score(t)).length;
    const share = (rank - 1) / n;
    const lvl = [...GREATNESS_LEVELS].reverse().find((l) => share < l.upTo) ?? GREATNESS_LEVELS[0];
    out.set(t.id, { level: lvl.level, rank, total: n, score: score(t) });
  });
  return out;
}

const cache = new WeakMap();
function greatnessData(state) {
  const hit = cache.get(state);
  if (hit && hit.version === state.version) return hit;
  const scores = greatnessScores(state);
  const teams = [...state.teams.values()].filter((t) => !t.archived);
  // Las selecciones se comparan entre ellas, los clubes entre ellos.
  const levels = new Map();
  for (const pool of [teams.filter((t) => !t.national), teams.filter((t) => t.national)]) {
    const plain = new Map(pool.map((t) => [t.id, scores.get(t.id)?.score ?? 0]));
    for (const [id, v] of computeGreatnessLevels(pool, plain)) levels.set(id, v);
  }
  const data = { version: state.version, scores, levels };
  cache.set(state, data);
  return data;
}

// { level, label, rank, total, score, glory, campaign, seasons, titles } o null si todavía no hay historia.
export function greatnessOf(state, teamId) {
  const d = greatnessData(state);
  const lv = d.levels.get(teamId);
  if (!lv) return null;
  const s = d.scores.get(teamId) ?? { glory: 0, campaign: 0, seasons: 0, titles: 0 };
  return { ...lv, ...s, score: lv.score, label: greatnessLevel(lv.level).label, id: greatnessLevel(lv.level).id };
}

export const greatnessScoreOf = (state, teamId) => greatnessData(state).scores.get(teamId)?.score ?? 0;
