import { computeStandings } from './standings.js';
import { pointsOf, seasonStandings } from './compQueries.js';
import { scopedHistory } from './statistics.js';

// Replay by fixture date. A missing fixture never becomes a zero-valued point.
export function competitionTrend(state, season, metric) {
  const teams = new Map(season.participantIds.map(id => [id, new Map()]));
  const names = new Map([...state.teams.values()].map(t => [t.id, t.name]));
  const dates = new Map();
  for (const entry of scopedHistory(state, { seasonId: season.id })) {
    const day = entry.match.matchday;
    if (!dates.has(day)) dates.set(day, []);
    dates.get(day).push(entry);
  }
  const days = [...dates.keys()].sort((a,b) => a-b);
  const played = [];
  for (const day of days) {
    const entries = dates.get(day);
    if (metric === 'position') {
      played.push(...entries.map(e => e.match));
      const table = day === days.at(-1) && season.status === 'finished' ? seasonStandings(state, season)
        : computeStandings(season.participantIds, played, pointsOf(season,'league'), names);
      for (const row of table) if (row.played) teams.get(row.teamId)?.set(day,row.position);
    } else {
      for (const entry of entries) for (const side of entry.teams) {
        const values = teams.get(side.teamId);
        const value = metric === 'goals' ? side.gf : metric === 'difference' ? side.gf - side.ga : side.points;
        if (values && Number.isFinite(value)) values.set(day,(values.get(day) ?? 0) + value);
      }
    }
  }
  return { teams, totalDates: Math.max(season.structure?.matchdays ?? 0,days.at(-1) ?? 0) };
}
