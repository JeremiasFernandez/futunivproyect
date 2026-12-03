import { activeCompetitions, currentMatchday, openSeasonOf, seasonsOf } from './compQueries.js';
import { createSeason, startSeason, suggestParticipants, validateStart } from './seasons.js';
import { simulateMatchday } from './simulation.js';

const running = new WeakSet();
export const leagueBatchRunning = session => running.has(session);

export async function runLeagueBatch(session, action, progress = () => {}, isCurrent = () => true) {
  if (running.has(session)) return null;
  running.add(session);
  try {
    const starting = action === 'start';
    const state = session.state;
    const jobs = [];
    for (const league of activeCompetitions(state)) {
      if (league.kind !== 'league') continue;
      const season = openSeasonOf(state, league.id);
      if (starting ? season?.status === 'setup' || !seasonsOf(state, league.id).length : season?.status === 'active') {
        jobs.push({ league, season, day: season && !starting ? currentMatchday(state, season) : null });
      }
    }
    const pending = [];
    let count = 0;
    const report = message => ({ message, pending, count });
    if (!jobs.length) return report(starting ? 'No hay ligas inactivas para comenzar' : 'No hay ligas activas para simular');
    if (!starting && jobs.every(job => job.day === null)) return report('No hay fechas pendientes para simular');
    for (const [index, { league, season, day }] of jobs.entries()) {
      progress(index, jobs.length);
      if (!isCurrent()) break;
      try {
        await session.run(s => {
          if (starting) {
            let edition = season && s.seasons.get(season.id);
            if (!edition) {
              const participantIds = suggestParticipants(s, league.id).ids;
              validateStart(s, { competitionId: league.id, config: league.config, participantIds });
              edition = createSeason(s, league.id, { participantIds });
            }
            startSeason(s, edition.id);
          } else {
            const edition = s.seasons.get(season.id);
            if (day === null) throw new Error('Sin fechas pendientes.');
            if (edition?.status !== 'active' || currentMatchday(s, edition) !== day) throw new Error('La fecha ya cambió.');
            simulateMatchday(s, edition.id);
          }
        });
        count++;
      } catch (error) {
        pending.push(league.name + ': ' + error.message);
        if (session.status === 'error') throw error;
      }
    }
    return report(count + (starting ? ' ligas iniciadas' : ' ligas avanzaron una fecha') + ' · ' + pending.length + ' pendientes');
  } finally {
    running.delete(session);
  }
}
