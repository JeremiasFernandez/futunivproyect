import { DomainError } from './errors.js';
import { GOALKEEPER, isPlayerRole } from './constants.js';
import { activeStintOf, membersOf } from './selectors.js';
import { teamInActiveSeason } from './compQueries.js';

// Un equipo que está jugando una temporada no puede quedarse sin arquero o sin jugadores de campo.
// newRole: el rol que tendría la persona si solo cambia de rol y se queda en el club.
export function assertStaysComplete(state, personId, { newRole = null } = {}) {
  const stint = activeStintOf(state, personId);
  if (stint && state.teams.get(stint.teamId)?.soloPlayerId===personId) {
    if (isPlayerRole(newRole)) return;
    throw new DomainError('Primero desactivá la modalidad de jugador único.', 'SOLO_TEAM');
  }
  if (!stint || !teamInActiveSeason(state, stint.teamId)) return;
  const others = membersOf(state, stint.teamId, personId).filter((p) => isPlayerRole(p.role));
  let gk = others.filter((p) => p.role === GOALKEEPER).length;
  let field = others.length - gk;
  if (newRole && isPlayerRole(newRole)) {
    if (newRole === GOALKEEPER) gk++;
    else field++;
  }
  if (gk < 1 || field < 1) {
    const team = state.teams.get(stint.teamId);
    throw new DomainError(`${team.name} está jugando una temporada y necesita al menos un arquero y un jugador de campo.`, 'TEAM_IN_SEASON');
  }
}
