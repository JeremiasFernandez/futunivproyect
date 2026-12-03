import { computeStandings } from './standings.js';

// Consultas de solo lectura sobre competiciones y temporadas.
const byNumber = (a, b) => a.number - b.number;

export const activeCompetitions = (state) => [...state.competitions.values()].filter((c) => !c.archived);
export const seasonsOf = (state, competitionId) => [...state.seasons.values()].filter((s) => s.competitionId === competitionId).sort(byNumber);
export const openSeasonOf = (state, competitionId) => seasonsOf(state, competitionId).find((s) => s.status !== 'finished') || null;
export const latestFinishedSeason = (state, competitionId) => seasonsOf(state, competitionId).filter((s) => s.status === 'finished').pop() || null;

// Partidos de cada temporada, ordenados. Los partidos no cambian de temporada ni de fecha una vez creados,
// así que el índice solo se rehace cuando se agregan o se borran partidos.
const bySeasonCache = new WeakMap();
function matchesBySeason(state) {
  const cached = bySeasonCache.get(state);
  if (cached && cached.size === state.matches.size && cached.seasons === state.seasons?.size) return cached.map;
  const map = new Map(), ties = new Map();
  for (const m of state.matches.values()) {
    if (!map.has(m.seasonId)) map.set(m.seasonId, []);
    map.get(m.seasonId).push(m);
    if (m.tieId) {
      if (!ties.has(m.tieId)) ties.set(m.tieId, []);
      ties.get(m.tieId).push(m);
    }
  }
  for (const list of map.values()) list.sort((a, b) => a.matchday - b.matchday || (a.id < b.id ? -1 : 1));
  for (const list of ties.values()) list.sort((a, b) => a.leg - b.leg);
  bySeasonCache.set(state, { size: state.matches.size, seasons: state.seasons?.size, map, ties });
  return map;
}
export function seasonMatches(state, seasonId) {
  const list = matchesBySeason(state).get(seasonId);
  // Por las dudas, si un partido se reemplazó por otro con el mismo tamaño total, se verifica que sigan siendo los mismos.
  if (list && list.some((m) => state.matches.get(m.id) !== m)) { bySeasonCache.delete(state); return seasonMatches(state, seasonId); }
  return list ? list.slice() : [];
}
// Captura la racha antes de aplicar cada marcador, incluso en fechas jugadas fuera de orden.
export function preMatchUnbeatenRuns(state, seasonId) {
  const played = seasonMatches(state, seasonId).filter(match => match.result);
  played.sort((a, b) => (a.playedSeq ?? a.report?.seq ?? 0) - (b.playedSeq ?? b.report?.seq ?? 0));
  const runs = new Map();
  const before = new Map();
  for (const { id, homeId, awayId, result } of played) {
    const home = runs.get(homeId) ?? 0;
    const away = runs.get(awayId) ?? 0;
    before.set(id, [home, away]);
    runs.set(homeId, result.home >= result.away ? home + 1 : 0);
    runs.set(awayId, result.away >= result.home ? away + 1 : 0);
  }
  return before;
}

export function seasonTies(state, seasonId) {
  return [...state.ties.values()].filter((t) => t.seasonId === seasonId).sort((a, b) => a.round - b.round || a.index - b.index);
}
export function matchesOfTie(state, tieId) {
  matchesBySeason(state);
  const list = bySeasonCache.get(state).ties.get(tieId);
  if (list && list.some((m) => state.matches.get(m.id) !== m)) { bySeasonCache.delete(state); return matchesOfTie(state, tieId); }
  return list ? list.slice() : [];
}
export const seasonHasResults = (state, seasonId) => seasonMatches(state, seasonId).some((m) => m.result);

const nameMap = (state) => new Map([...state.teams.values()].map((t) => [t.id, t.name]));

export function pointsOf(season, stage) {
  const c = season.config;
  return stage === 'group' ? { win: c.groupPointsWin, draw: c.groupPointsDraw, loss: c.groupPointsLoss } : { win: c.pointsWin, draw: c.pointsDraw, loss: c.pointsLoss };
}

function archiveOrder(rows, order) {
  if (!order) return rows;
  const byTeam = new Map(rows.map((row) => [row.teamId, row]));
  return order.map((id, index) => ({ ...byTeam.get(id), position: index + 1 }));
}

// Tabla de la liga (groupIndex = null) o de un grupo.
export function seasonStandings(state, season, groupIndex = null, phaseId = null) {
  const names = nameMap(state);
  if (groupIndex === null) {
    const matches = seasonMatches(state, season.id).filter((m) => m.stage === 'league');
    const phase = season.structure?.phases?.find(p => p.id === phaseId);
    if (phase) {
      const games = matches.filter(m => m.matchday >= phase.first && m.matchday <= phase.last);
      return archiveOrder(computeStandings(season.participantIds, games, pointsOf(season, 'league'), names, season.penalties), phase.finalOrder);
    }
    const rows = computeStandings(season.participantIds, matches, pointsOf(season, 'league'), names, season.penalties);
    const legacyOrder = !season.finalOrder && season.championId && rows[0]?.teamId !== season.championId
      ? [season.championId, ...rows.filter((row) => row.teamId !== season.championId).map((row) => row.teamId)] : null;
    return archiveOrder(rows, season.finalOrder ?? legacyOrder);
  }
  const group = season.structure.groups[groupIndex];
  const matches = seasonMatches(state, season.id).filter((m) => m.stage === 'group' && m.groupIndex === groupIndex);
  return archiveOrder(computeStandings(group.teamIds, matches, pointsOf(season, 'group'), names), season.finalGroupOrder?.[groupIndex]);
}

// Fecha "actual": la primera con partidos pendientes. Si no queda ninguno, null.
export function currentMatchday(state, season) {
  const pending = seasonMatches(state, season.id).filter((m) => !m.result);
  return pending.length ? pending[0].matchday : null;
}

// Equipos que participan en una temporada sin terminar (en preparación o en curso).
export const teamInOpenSeason = (state, teamId) => [...state.seasons.values()].some((s) => s.status !== 'finished' && s.participantIds.includes(teamId));
export const teamInActiveSeason = (state, teamId) => [...state.seasons.values()].some((s) => s.status === 'active' && s.participantIds.includes(teamId));
export const teamHasSeasons = (state, teamId) => [...state.seasons.values()].some((s) => s.participantIds.includes(teamId));
