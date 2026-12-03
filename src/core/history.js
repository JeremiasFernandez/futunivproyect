import { seasonTitles } from './titles.js';
import { isCoach, isPlayerRole } from './constants.js';
import { seasonStandings, seasonTies } from './compQueries.js';
import { historyIndex, scopedHistory, statsByEntity, groupHistory, playerTotals, teamTotals } from './statistics.js';

const byFinish = (a, b) => (a.finishedSeq ?? 0) - (b.finishedSeq ?? 0);
const playedSeasons = (state) => [...state.seasons.values()].filter((season) => season.status !== 'setup');


export function titlesOf(state, { teamId, playerId, competitionId } = {}) {
  const stints = playerId ? state.index().stintsByPerson.get(playerId) ?? [] : [];
  return [...state.seasons.values()].flatMap(seasonTitles).filter((s) => (!competitionId || s.competitionId === competitionId)
    && (!teamId || s.championId === teamId)
    && (!playerId || stints.some((stint) => stint.teamId === s.championId && isPlayerRole(stint.role)
      && stint.fromSeq <= s.finishedSeq && (stint.toSeq == null || stint.toSeq > s.finishedSeq))))
    .sort((a, b) => byFinish(b, a));
}

export function bestOf(rows, metric) {
  const ranked = rows.filter((row) => Number.isFinite(row[metric]));
  const max = ranked.reduce((a, row) => Math.max(a, row[metric]), -Infinity);
  return ranked.filter((row) => row[metric] === max);
}

export function playerCareer(state, id) {
  const logs = historyIndex(state).byPlayer.get(id) ?? [];
  const ratings = [];
  const evolution = logs.map((log) => {
    ratings.push(log.player.rating);
    const recent = ratings.slice(-10).filter(Number.isFinite);
    const rollingRating = recent.length ? recent.reduce((sum, rating) => sum + rating, 0) / recent.length : null;
    return { ...log, rollingRating };
  }).reverse();
  return {
    periods: groupHistory(logs, log=>JSON.stringify([log.teamId,log.season.id]),playerTotals),
    totals: playerTotals(logs), evolution, byTeam: groupHistory(logs, (log) => log.teamId, playerTotals),
    bySeason: groupHistory(logs, (log) => log.season.id, playerTotals).reverse(),
    byCompetition: groupHistory(logs, (log) => log.season.competitionId, playerTotals),
    titles: titlesOf(state, { playerId: id }),

  };
}

function seasonTeamResult(state, season, teamId) {
  const comp = state.competitions.get(season.competitionId);
  if (comp.kind === 'league') {
    const row = seasonStandings(state, season).find((entry) => entry.teamId === teamId);
    return `${season.status === 'finished' ? 'Puesto final' : 'Puesto actual'} · ${row.position}.º`;
  }
  if (season.championId === teamId) return 'Campeón';
  const ties = seasonTies(state, season.id).filter((tie) => tie.a === teamId || tie.b === teamId);
  const last = ties.at(-1);
  if (last) {
    const name = season.structure.rounds[last.round].name;
    if (!last.winnerId) return name;
    if (last.winnerId !== teamId) return name === 'Final' ? 'Subcampeón' : `Eliminado · ${name}`;
    return `Clasificó desde ${name.toLowerCase()}`;
  }
  if (!season.structure.groups?.length) return 'Cuadro eliminatorio';
  const group = season.structure.groups.findIndex((g) => g.teamIds.includes(teamId));
  const row = seasonStandings(state, season, group).find((entry) => entry.teamId === teamId);
  return `${season.structure.groups[group].name} · ${row.position}.º`;
}

function pickMovement(state, origin, dest, teamId, promote, count) {
  if (!count || !origin.participantIds.includes(teamId)) return null;
  const table = seasonStandings(state, origin);
  const eligible = promote ? table.slice(0, count) : table.slice(-count);
  return eligible.some((row) => row.teamId === teamId) ? { origin, dest, type: promote ? 'Ascenso' : 'Descenso' } : null;
}

export function leagueMovements(state, id) {
  const leagues = playedSeasons(state).filter((s) => state.competitions.get(s.competitionId).kind === 'league');
  return leagues.filter((s) => s.participantIds.includes(id)).flatMap((dest) => {
    const previous = new Map();
    for (const s of leagues) {
      if (s.status !== 'finished' || s.finishedSeq >= dest.startedSeq) continue;
      if (!previous.has(s.competitionId) || byFinish(s, previous.get(s.competitionId)) > 0) previous.set(s.competitionId, s);
    }
    const fromDest = previous.get(dest.competitionId);
    if (fromDest?.participantIds.includes(id)) return [];
    return [...previous.values()].filter((origin) => origin.competitionId !== dest.competitionId).flatMap((origin) => {
      if (origin.config.relegateTargetId === dest.competitionId) return pickMovement(state, origin, dest, id, false, origin.config.relegateCount) ?? [];
      if (fromDest?.config.relegateTargetId === origin.competitionId) return pickMovement(state, origin, dest, id, true, fromDest.config.relegateCount) ?? [];
      return [];
    });
  }).sort((a, b) => b.dest.startedSeq - a.dest.startedSeq);
}

export function bestStreak(logs, accept) {
  let start = 0;
  let bestStart = 0;
  let length = 0;
  for (const [i, log] of logs.entries()) {
    if (!accept(log)) start = i + 1;
    else if (i + 1 - start > length) {
      bestStart = start;
      length = i + 1 - start;
    }
  }
  return logs.slice(bestStart, bestStart + length);
}

export function teamCareer(state, id) {
  const logs = historyIndex(state).byTeam.get(id) ?? [];
  return {
    totals: teamTotals(logs), evolution: logs.slice().reverse(),
    venues: groupHistory(logs, (log) => log.location, teamTotals),
    byCompetition: groupHistory(logs, (log) => log.season.competitionId, teamTotals),
    titles: titlesOf(state, { teamId: id }), movements: leagueMovements(state, id),
    seasons: playedSeasons(state).filter((s) => s.participantIds.includes(id)).sort((a, b) => b.startedSeq - a.startedSeq)
      .map((season) => ({ season, outcome: seasonTeamResult(state, season, id), totals: teamTotals(logs.filter((log) => log.season.id === season.id)) })),
    members: [...state.stints.values()].filter((stint) => stint.teamId === id && (isCoach(stint) || isPlayerRole(stint.role)))
      .sort((a, b) => b.fromSeq - a.fromSeq)
      .map((stint) => ({ ...stint, appearances: isCoach(stint)
        ? logs.filter((log) => log.side?.coach?.stintId === stint.id).length
        : (historyIndex(state).byPlayer.get(stint.personId) ?? []).filter((log) => log.teamId === id && log.player.role === stint.role &&
          (log.match.playedSeq ?? log.match.report?.seq) >= stint.fromSeq &&
          (stint.toSeq === null || (log.match.playedSeq ?? log.match.report?.seq) < stint.toSeq)).length })),
    records: [
      ['Mayor goleada a favor', logs.filter((log) => log.gf > log.ga).reduce((best, log) => !best || log.gf - log.ga > best.gf - best.ga ? log : best, null)],
      ['Racha de victorias', bestStreak(logs, (log) => log.outcome === 'win')],
      ['Racha invicta', bestStreak(logs, (log) => log.outcome !== 'loss')],
    ],
  };
}
