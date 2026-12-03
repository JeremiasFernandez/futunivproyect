import { createRng } from './prng.js';
import { DEFAULT_ELO } from './constants.js';
import { DomainError } from './errors.js';
import { reputationOf, coachSalary } from './coachReputation.js';

export function initialCoachElo(value = DEFAULT_ELO) {
  const n = Number(value);
  if (value === null || String(value).trim() === '' || !Number.isFinite(n) || n < 0 || n > 10000)
    throw new DomainError('Elegí un ELO inicial entre 0 y 10.000.', 'BAD_COACH_ELO');
  return n;
}

export function newContract(state, stint) {
  const active = [...state.seasons.values()].filter(s => s.status === 'active' && s.participantIds.includes(stint.teamId));
  // De 2 a 4 temporadas. Se cuentan temporadas de liga: las copas no consumen contrato.
  const duration = 2 + createRng(state.meta.seed + '|contrato|' + stint.fromSeq).int(3);
  const person = state.persons.get(stint.personId);
  // El Mercenario pide un 30 % más.
  const salary = Math.round(coachSalary(reputationOf(state, person)) * (person?.coachLife?.traits?.includes('mercenario') ? 1.3 : 1) / 1000) * 1000;
  return { duration, remaining: duration, signedSeasonId: active.at(-1)?.id ?? null, salary,
    confidence: 65, seasons: [], lastSeasonEnd: 0, goals: {} };
}

export function confidenceLabel(value) {
  return value >= 80 ? 'Excelente' : value >= 60 ? 'Buena' : value >= 35 ? 'Regular' : 'En peligro';
}

