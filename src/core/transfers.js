import { isCoach } from './constants.js';
import { DomainError } from './errors.js';
import { getPerson, checkHeadCoach, releaseReplacedCoach } from './people.js';
import { getTeam } from './teams.js';
import { activeStintOf, squadFull, SQUAD_LIMIT } from './selectors.js';
import { isPlayerRole } from './constants.js';
import { assertStaysComplete } from './locks.js';
import { openStint, closeStint, recordTransfer } from './stints.js';
import { noteJoin, noteMove } from './lives.js';
import { fansOnMove } from './fans.js';
import { recordValue } from './marketValue.js';
import { settleTransfer } from './economy.js';
import { freshContract } from './playerContracts.js';

// Mueve a una persona de club. toTeamId = null la libera (agente libre).
// No copia ni borra a la persona: cambia su stint actual y conserva su identidad e historial.
// fee: precio pactado (mercado entre clubes); contract: el contrato que firma en el club nuevo.
// kind: 'loan' (se va a préstamo) o 'loanEnd' (vuelve al club dueño); loan: { ownerId, until, option } en la etapa nueva.
export function movePerson(state, personId, toTeamId, { replaceDT = false, fee: agreedFee = null, contract = null, kind: forcedKind = null, loan = null } = {}) {
  const person = getPerson(state, personId);
  if (person.retired) throw new DomainError(`${person.name} está retirado.`, 'RETIRED');
  const stint = activeStintOf(state, personId);
  const fromTeamId = stint ? stint.teamId : null;
  const toTeam = toTeamId ? getTeam(state, toTeamId) : null;

  if ((fromTeamId || null) === (toTeam ? toTeam.id : null)) {
    throw new DomainError(
      toTeam ? `${person.name} ya está en ${toTeam.name}.` : `${person.name} ya es agente libre.`,
      'SAME_TEAM',
    );
  }
  if (toTeam?.soloPlayerId) throw new DomainError('Este club admite solo a su jugador único.', 'SOLO_TEAM');
  if (toTeam && isPlayerRole(person.role) && squadFull(state, toTeam.id)) throw new DomainError(`Plantel completo: ${toTeam.name} ya tiene ${SQUAD_LIMIT} jugadores.`, 'SQUAD_FULL');
  const replaced = toTeam ? checkHeadCoach(state, toTeam.id, isCoach(person)?"dt":person.role, person.id, replaceDT) : null;
  if (toTeam && stint && isCoach(person) && !replaceDT) {
    throw new DomainError('El DT tiene contrato. Liberalo antes de firmar con otro club.', 'COACH_UNAVAILABLE');
  }
  if (stint) assertStaysComplete(state, personId);

  if (replaced) releaseReplacedCoach(state, replaced);
  if (stint) fansOnMove(state, person, fromTeamId, toTeam?.id ?? null);
  const fee = stint && toTeam ? settleTransfer(state, person, fromTeamId, toTeam.id, agreedFee) : 0;
  if (stint && toTeam) noteMove(state, person, fromTeamId, toTeam.id);
  if (stint) closeStint(state, stint, toTeam ? 'transfer' : 'release');
  const kind = forcedKind ?? (toTeam ? (fromTeamId ? 'transfer' : 'signing') : 'release');
  if (toTeam) {
    const fresh = openStint(state, person, toTeam.id, kind);
    // Todo jugador que llega a un club firma contrato (años según la edad, sueldo según su valor).
    if (isPlayerRole(person.role) && toTeam.soloPlayerId !== person.id) {
      fresh.deal = contract ?? freshContract(state, person, { team: toTeam, rngKey: fresh.id });
      if (loan) fresh.loan = loan;
      state.put('stints', fresh);
    }
    noteJoin(state, person, toTeam.id);
    // Historial de valor: cada pase deja un punto con lo que se pagó.
    if (isPlayerRole(person.role) && (state.meta.config.market ?? 'off') !== 'off') recordValue(state, state.persons.get(person.id), { f: fee || 0, t: toTeam.id });
  }
  return recordTransfer(state, { personId, role: person.role, fromTeamId, toTeamId: toTeam ? toTeam.id : null, kind, fee });
}

export function releasePerson(state, personId) {
  return movePerson(state, personId, null);
}
