import { coachBulletin } from './press.js';
import { isCoach } from './constants.js';
import { newContract } from './coachContracts.js';
import { newId } from './ids.js';

// Un "stint" es el paso de una persona por un club con un rol. Una transferencia cierra uno y abre otro.
export function openStint(state, person, teamId, reason) {
  const stint = {
    id: newId('s_'),
    personId: person.id,
    teamId,
    role: person.role, secondRole:person.secondRole ?? null,
    roleLabel: person.roleLabel || null,
    fromSeq: state.nextSeq(),
    toSeq: null,
    reason,
    endReason: null,
  };
  if (isCoach(person)) stint.contract = newContract(state, stint);
  coachBulletin(state,stint,reason);
  return state.put('stints', stint);
}

export function closeStint(state, stint, endReason) {
  stint.toSeq = state.nextSeq();
  stint.endReason = endReason;
  coachBulletin(state,stint,endReason);
  state.put('stints', stint);
}

// kind: 'transfer' | 'signing' | 'release' | 'loan' | 'loanEnd'
export function recordTransfer(state, { personId, role, fromTeamId, toTeamId, kind, fee = 0 }) {
  return state.put('transfers', {
    id: newId('x_'),
    personId,
    role,
    fromTeamId: fromTeamId || null,
    toTeamId: toTeamId || null,
    kind,
    ...(fee > 0 ? { fee } : {}),
    seq: state.nextSeq(),
  });
}
