import { shownTeamElo } from './elo.js';
import { GOALKEEPER } from './constants.js';
import { pointsOf } from './compQueries.js';
import { matchOutcome } from './standings.js';

const indexed = new WeakMap();
const add = (map, key, value) => {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(value);
};
const numeric = (v) => Number.isFinite(v);
const mean = (sum, count) => count ? sum / count : null;
const countsFor = { win: 'won', draw: 'drawn', loss: 'lost' };

// Suma un partido al índice (equipos, jugadores, temporada). El orden de llegada es el orden cronológico.
function addEntry(index, entry) {
  const { match, season } = entry;
  const { result, report } = match;
  const { byTeam, byPlayer, bySeason, byMatch } = index;
  const sides = new Map((report?.sides ?? []).map((side) => [side.teamId, side]));
  entry.teams = [];
  entry.players = [];
  byMatch.set(match.id, entry);
  add(bySeason, season.id, entry);
  for (const [teamId, opponentId, gf, ga, local] of [
    [match.homeId, match.awayId, result.home, result.away, true],
    [match.awayId, match.homeId, result.away, result.home, false],
  ]) {
    const side = sides.get(teamId);
    const rival = sides.get(opponentId);
    const outcome = matchOutcome(gf, ga);
    const points = match.stage === 'knockout' ? null : pointsOf(season, match.stage)[outcome];
    const taken = (report?.events ?? []).filter((event) => event.teamId === teamId);
    const saved = (report?.events ?? []).filter((event) => event.teamId === opponentId && event.type === 'penaltyMiss' && event.saved);
    const team = { match, season, teamId, opponentId, gf, ga, outcome, points, location: match.neutral ? 'neutral' : local ? 'home' : 'away',
      side, attendance: report?.attendance, penaltiesFor: report?.events ? taken.filter((e) => e.type === 'penaltyGoal' || e.type === 'penaltyMiss').length : null };
    entry.teams.push(team);
    add(byTeam, teamId, team);
    const penalties = new Map();
    for (const event of taken) add(penalties, event.playerId, event.type);
    for (const player of side?.players ?? []) {
      const isKeeper = player.role === GOALKEEPER;
      const wholeMatch = player.minutes === report.minutes;
      const shotsOnTarget = player.facedOnTarget ?? (isKeeper && wholeMatch ? rival?.stats?.onTarget : null);
      const stats = {
        match, season, teamId, opponentId, player, gf, ga,
        cleanSheet: isKeeper && wholeMatch && ga === 0,
        savesFaced: isKeeper && numeric(shotsOnTarget) ? shotsOnTarget : null,
        penaltiesSaved: isKeeper ? saved.filter((event) => event.keeperId === player.id || (!event.keeperId && wholeMatch)).length : 0,
        penaltiesScored: (penalties.get(player.id) ?? []).filter((type) => type === 'penaltyGoal').length,
        penaltiesMissed: (penalties.get(player.id) ?? []).filter((type) => type === 'penaltyMiss').length,
        solo: (side?.players?.length ?? 0) === 1,
      };
      entry.players.push(stats);
      add(byPlayer, player.id, stats);
    }
  }
  index.matches.push(entry);
}

const seqOf = (match, season) => match.playedSeq ?? match.report?.seq ?? season.startedSeq ?? 0;
const byOrder = (a, b) => a.seq - b.seq || a.match.matchday - b.match.matchday || a.match.id.localeCompare(b.match.id);

// Índice de toda la historia: cada partido jugado, por equipo, por jugador y por temporada.
// Es incremental: la partida anota cada partido que se escribe (state.matchLog), así que el índice lee solo los
// nuevos en vez de recorrer toda la historia (con muchos años eso se volvía cada vez más lento). Si se borró un
// partido o una temporada, si un partido ya indexado cambió de orden o si llega uno más viejo que el último, se
// reconstruye de cero.
// `rev` cambia cada vez que el índice crece, para que otros cachés sepan que hay partidos nuevos.
export function historyIndex(state) {
  const cached = indexed.get(state);
  if (cached?.version === state.version) return cached;
  const log = state.matchLog;
  if (cached && log && cached.removed === state.matchRemoved && cached.seasons === state.seasons.size && cached.logAt <= log.length) {
    if (cached.logAt === log.length) { cached.version = state.version; return cached; }
    const fresh = [];
    const seen = new Set();
    let ok = true;
    for (let i = cached.logAt; i < log.length && ok; i++) {
      const id = log[i];
      if (seen.has(id)) continue;
      seen.add(id);
      const match = state.matches.get(id);
      const season = match && state.seasons.get(match.seasonId);
      const old = cached.byMatch.get(id);
      if (old) { ok = !!(match?.result && season) && old.seq === seqOf(match, season); continue; } // ya estaba: igual que antes
      if (!match?.result || !season) continue;
      fresh.push({ match, season, seq: seqOf(match, season) });
    }
    const lastSeq = cached.matches.at(-1)?.seq ?? -Infinity;
    if (ok && fresh.every((e) => e.seq > lastSeq)) {
      fresh.sort(byOrder);
      for (const entry of fresh) addEntry(cached, entry);
      cached.logAt = log.length;
      cached.version = state.version;
      if (fresh.length) cached.rev++;
      return cached;
    }
  }
  const index = { version: state.version, rev: (cached?.rev ?? 0) + 1, built: (cached?.built ?? 0) + 1,
    logAt: log?.length ?? 0, removed: state.matchRemoved, seasons: state.seasons.size,
    matches: [], byTeam: new Map(), byPlayer: new Map(), bySeason: new Map(), byMatch: new Map() };
  const entries = [];
  for (const match of state.matches.values()) {
    const season = state.seasons.get(match.seasonId);
    if (!match.result || !season) continue;
    entries.push({ match, season, seq: seqOf(match, season) });
  }
  entries.sort(byOrder);
  for (const entry of entries) addEntry(index, entry);
  indexed.set(state, index);
  return index;
}

function optionalMean(rows, read) {
  const values = rows.map(read).filter(numeric);
  return mean(values.reduce((total, v) => total + v, 0), values.length);
}

function optionalSum(rows, read) {
  const values = rows.map(read).filter(numeric);
  return values.length ? values.reduce((total, v) => total + v, 0) : null;
}

export function teamTotals(entries) {
  const row = { played: entries.length, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: null, cleanSheets: 0 };
  for (const entry of entries) {
    row[countsFor[entry.outcome]]++;
    row.gf += entry.gf;
    row.ga += entry.ga;
    if (numeric(entry.points)) row.points = (row.points ?? 0) + entry.points;
    if (entry.ga === 0) row.cleanSheets++;
  }
  return {
    ...row, gd: row.gf - row.ga, goalsAverage: mean(row.gf, row.played), concededAverage: mean(row.ga, row.played),
    possession: optionalMean(entries, (e) => e.side?.stats?.possession), attendance: optionalMean(entries, (e) => e.attendance),
    distance: optionalMean(entries, (e) => e.side?.stats?.distanceKm), penaltiesFor: optionalSum(entries, (e) => e.penaltiesFor),
    elo: numeric(entries.findLast((e) => numeric(e.side?.eloAfter))?.side.eloAfter) ? shownTeamElo(entries.findLast((e) => numeric(e.side?.eloAfter)).side.eloAfter) : null,
  };
}

export function playerTotals(entries) {
  const row = { played: entries.length, goals: 0, assists: 0, minutes: 0, yellows: 0, reds: 0, penaltiesScored: 0, penaltiesMissed: 0,
    penaltiesSaved: 0, shots: 0, cleanSheets: 0, saves: 0, goalkeepingMatches: 0 };
  let faced = 0;
  let countedSaves = 0;
  for (const entry of entries) {
    const { player } = entry;
    for (const key of ['goals', 'assists', 'minutes', 'yellows', 'shots']) row[key] += player[key] ?? 0;
    for (const key of ['penaltiesScored', 'penaltiesMissed', 'penaltiesSaved']) row[key] += entry[key];
    row.reds += player.redWeight ?? Number(!!player.red);
    if (player.role === GOALKEEPER) {
      row.goalkeepingMatches++;
      row.saves += player.saves ?? 0;
      row.cleanSheets += Number(entry.cleanSheet);
      if (numeric(entry.savesFaced)) {
        faced += entry.savesFaced;
        countedSaves += player.saves ?? 0;
      }
    }
  }
  return { ...row, involvement: row.goals + row.assists, cards: row.yellows + row.reds,
    rating: optionalMean(entries, (e) => e.player.rating), savePercentage: faced ? 100 * countedSaves / faced : null,
    xg: optionalSum(entries, (e) => e.player.xg), onTarget: optionalSum(entries, (e) => e.player.onTarget),
    detailedMatches: entries.filter((e) => numeric(e.player.xg)).length,
    elo: entries.findLast((e) => numeric(e.player.eloAfter))?.player.eloAfter ?? null };
}

export function scopedHistory(state, { seasonId, competitionId } = {}) {
  const index = historyIndex(state);
  if (seasonId) return index.bySeason.get(seasonId) ?? [];
  return competitionId ? index.matches.filter((e) => e.season.competitionId === competitionId) : index.matches;
}

// Un jugador único concentra todo lo que hace un equipo entero. En las estadísticas generales
// (rankings, tablas y récords del universo) sus números se dividen por 5 para compararlo con el resto.
// La ficha del partido y la carrera en su perfil muestran los valores reales.
export const SOLO_STATS_DIVISOR = 5;
const SOLO_COUNTS = ['goals', 'assists', 'shots', 'onTarget', 'xg', 'saves', 'facedOnTarget', 'tackles', 'fouls', 'yellows'];
export function generalView(item) {
  if (!item.solo) return item;
  const player = { ...item.player };
  for (const key of SOLO_COUNTS) if (numeric(player[key])) player[key] /= SOLO_STATS_DIVISOR;
  player.redWeight = Number(!!player.red) / SOLO_STATS_DIVISOR;
  const scaled = { ...item, player };
  for (const key of ['penaltiesScored', 'penaltiesMissed', 'penaltiesSaved', 'savesFaced']) if (numeric(item[key])) scaled[key] = item[key] / SOLO_STATS_DIVISOR;
  return scaled;
}

export function statsByEntity(entries, kind) {
  const player = kind === 'players';
  const groups = new Map();
  for (const entry of entries) {
    for (const item of entry[kind]) add(groups, player ? item.player.id : item.teamId, player ? generalView(item) : item);
  }
  return [...groups].map(([id, logs]) => ({ id, ...(player ? playerTotals(logs) : teamTotals(logs)), logs }));
}

export function groupHistory(entries, key, summarize) {
  const groups = new Map();
  for (const entry of entries) add(groups, key(entry), entry);
  return [...groups].map(([id, logs]) => ({ id, ...summarize(logs), logs }));
}

export function leaguePointsPerDate(state, season) {
  const teams = new Map(season.participantIds.map((id) => [id, new Map()]));
  for (const entry of scopedHistory(state, { seasonId: season.id })) {
    if (entry.match.stage !== 'league') continue;
    for (const row of entry.teams) teams.get(row.teamId)?.set(entry.match.matchday, row.points);
  }
  return { totalDates: season.structure?.matchdays ?? 0, teams, rules: pointsOf(season, 'league') };
}
