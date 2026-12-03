import { seasonStandings } from './compQueries.js';

export function canUseSuperAyudin(state, teamId) {
  let aided = 0;
  for (const match of state.matches.values()) {
    if (!match.result || (match.homeId !== teamId && match.awayId !== teamId)) continue;
    if (match.report?.sides?.some(side => side.teamId === teamId && side.ayudin === true)) aided++;
    if (aided >= 5) break;
  }
  if (aided < 5) return false;
  for (const season of state.seasons.values()) {
    if (season.status !== 'active' || !season.config.relegateCount || !season.participantIds.includes(teamId)) continue;
    const table = seasonStandings(state, season);
    const row = table.find(entry => entry.teamId === teamId);
    if (row?.played > 0 && row.position > table.length - season.config.relegateCount) return true;
  }
  return false;
}

export function aidWeight(side) {
  return side.superAyudin ? 1.5 : Number(side.ayudin);
}
