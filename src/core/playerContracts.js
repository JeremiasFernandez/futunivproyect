import { isPlayerRole } from './constants.js';
import { createRng } from './prng.js';
import { currentYear } from './years.js';
import { activeStintOf } from './selectors.js';
import { playerValue, WAGE_RATE } from './economy.js';

// ---------- Contratos de los jugadores (V0.25) ----------
// Cada jugador de un club tiene un contrato en su etapa actual: stint.deal = { until, salary, signedYear }
// (stint.contract es el de los DT, con otra forma).
// until es el último año del universo que cubre (un contrato "hasta el Año 7" vence al empezar el Año 8).
// salary es lo que cobra por año. Los clubes pagan la suma de los sueldos de su plantel.
// En universos viejos los contratos no existen: se calcula uno provisorio (siempre el mismo para la misma
// etapa) y queda guardado la primera vez que el mercado los necesita (ensureContract).

const round1000 = (n) => Math.max(1000, Math.round(n / 1000) * 1000);

// Años de contrato según la edad: los pibes firman largo; los veteranos, de a uno o dos.
export function contractYears(age, rng) {
  const a = age ?? 25;
  const [lo, hi] = a <= 21 ? [3, 5] : a <= 29 ? [2, 5] : a <= 32 ? [1, 3] : [1, 2];
  return lo + rng.int(hi - lo + 1);
}

// Sueldo por año que le corresponde hoy (el Mercenario pide un 30 % más).
export function fairSalary(state, person, team) {
  const value = playerValue(state, person, team === undefined ? {} : { team });
  return round1000(value * WAGE_RATE * (person.life?.traits?.includes('mercenario') ? 1.3 : 1));
}

// Contrato nuevo para una firma: años según la edad y el sueldo indicado (o el justo).
export function freshContract(state, person, { years, salary, team, rngKey } = {}) {
  const Y = currentYear(state);
  const rng = createRng(`${state.meta.seed}|firma|${person.id}|${rngKey ?? state.meta.seq}`);
  const n = years ?? contractYears(person.life?.age, rng);
  return { until: Y + n - 1, salary: salary ?? fairSalary(state, person, team), signedYear: Y };
}

function provisional(state, stint, person) {
  const rng = createRng(`${state.meta.seed}|contrato-j|${stint.id}`);
  const years = contractYears(person.life?.age, rng);
  const Y = currentYear(state);
  return { until: Y + rng.int(years), salary: fairSalary(state, person, state.teams.get(stint.teamId) ?? null), signedYear: Y };
}

// Contrato del jugador en su club actual. provisional = todavía no se guardó.
export function contractOf(state, person) {
  if (!person || !isPlayerRole(person.role)) return null;
  const stint = activeStintOf(state, person.id);
  if (!stint) return null;
  const team = state.teams.get(stint.teamId);
  if (!team || team.soloPlayerId === person.id) return null;
  if (stint.deal) return { stint, contract: stint.deal, provisional: false };
  return { stint, contract: provisional(state, stint, person), provisional: true };
}

// Deja guardado el contrato (si era provisorio). Devuelve el contrato o null.
export function ensureContract(state, person) {
  const info = contractOf(state, person);
  if (!info) return null;
  if (info.provisional) { info.stint.deal = info.contract; state.put('stints', info.stint); }
  return info.stint.deal;
}

// Años que le quedan: 1 = este es el último.
export const yearsLeft = (state, contract) => (contract ? contract.until - currentYear(state) + 1 : 0);

export function contractText(state, contract) {
  if (!contract) return null;
  const left = yearsLeft(state, contract);
  if (contract.leaving) return `Se va libre a fin del Año ${contract.until}`;
  return left <= 1 ? `Último año (vence al terminar el Año ${contract.until})` : `Hasta el Año ${contract.until} · quedan ${left} años`;
}
