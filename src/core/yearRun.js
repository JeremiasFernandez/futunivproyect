import { calendarComps, currentYear, startTriggered, yearStatus } from './calendar.js';
import { openSeasonOf, currentMatchday } from './compQueries.js';
import { simulateMatchday } from './simulation.js';
import { yearOf } from './years.js';

// Una "fecha del año": arranca lo que esté listo y juega una fecha de cada competición en juego.
// Las copas cortas terminan antes; lo que destraban arranca solo (calendarAfterMatch).
export function playYearDate(state) {
  const Y = currentYear(state);
  const report = startTriggered(state, Y);
  let played = 0;
  for (const comp of calendarComps(state)) {
    const season = openSeasonOf(state, comp.id);
    if (season?.status !== 'active' || yearOf(season) !== Y || currentMatchday(state, season) === null) continue;
    played += simulateMatchday(state, season.id).length;
  }
  startTriggered(state, Y, report);
  return { played, started: report.started, blocked: report.blocked, status: yearStatus(state) };
}
