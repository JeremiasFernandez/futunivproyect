// ---------- Historial del valor de mercado (V0.25.1) ----------
// life.values = [[seq, año, valor, precio?, club?], ...]: los dos últimos solo si fue un pase (lo que se pagó y adónde
// fue). Se anota cada 10 partidos jugados, al empezar el año y en cada pase. Se guarda poco: hasta 30 puntos (los
// viejos se van raleando de a uno sí, uno no; los pases quedan siempre).
import { isPlayerRole } from './constants.js';
import { playerValue } from './economy.js';
import { currentYear } from './years.js';
import { activeStintOf } from './selectors.js';

const MAX_POINTS = 30;
const EVERY_APPS = 10;

// Devuelve [{ s, y, v, f?, t? }] para mostrar.
export const valueHistory = (person) => (person?.life?.values ?? []).map(([s, y, v, f, t]) => (t !== undefined ? { s, y, v, f, t } : { s, y, v }));

export function recordValue(state, person, move = null) {
  const life = person?.life;
  if (!life || person.retired || !isPlayerRole(person.role)) return;
  const team = state.teams.get(activeStintOf(state, person.id)?.teamId) ?? null;
  const v = playerValue(state, person, { team });
  const list = (life.values ??= []);
  const last = list.at(-1);
  if (!move && last && (last[2] === v || last[0] === state.meta.seq)) return; // sin cambios
  list.push(move ? [state.meta.seq, currentYear(state), v, move.f ?? 0, move.t] : [state.meta.seq, currentYear(state), v]);
  if (list.length > MAX_POINTS) {
    const half = list.length >> 1;
    life.values = [...list.slice(0, half).filter((p, i) => p.length > 3 || i % 2 === 0), ...list.slice(half)];
  }
  state.put('persons', person);
}

export function valuesAfterMatch(state, match) {
  for (const side of match.report?.sides ?? []) for (const row of side.players ?? []) {
    const person = state.persons.get(row.id);
    const apps = person?.life?.apps ?? 0;
    if (apps > 0 && apps % EVERY_APPS === 0) recordValue(state, person);
  }
}
