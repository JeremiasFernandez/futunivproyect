import { isPlayerRole } from './constants.js';
import { createRng } from './prng.js';
import { adjustElo } from './elo.js';
import { publish } from './press.js';
import { addMilestone } from './lives.js';

// ---------- Crecimiento de los jóvenes (V0.25.1) ----------
// Cada jugador de 23 años o menos tiene un margen oculto de crecimiento: cuánto ELO puede sumar por encima de lo
// que le den los resultados. Algunos son cracks en potencia y otros no pasan de promesa. Cada partido que juega se
// come un pedacito de lo que le falta; si no juega, no crece. Por eso conviene prestar a los pibes a un club donde
// sean titulares: vuelven mejores. A los 24 deja de crecer y el margen que no usó se pierde.
// life.potential = margen total (fijo, siempre igual para el mismo jugador) · life.grown = lo que ya creció.
// Va con el mercado entre clubes: los universos con el mercado apagado no cambian.

export const GROWTH_MAX_AGE = 23;
const STEP = 0.035; // por partido jugado se come un 3,5 % de lo que le falta
const PER_YEAR = 36; // margen máximo por cada año que le falta para cumplir 24

export function potentialOf(state, person) {
  const life = person.life;
  if (!life || !isPlayerRole(person.role)) return null;
  if (life.potential != null) return life.potential;
  const age = life.age ?? 25;
  if (age > GROWTH_MAX_AGE) return null;
  const rng = createRng(`${state.meta.seed}|techo|${person.id}`);
  // Cuanto más joven, más margen. El azar está sesgado: la mayoría crece algo y pocos crecen muchísimo.
  life.potential = Math.round((GROWTH_MAX_AGE + 1 - age) * PER_YEAR * rng.next() ** 1.6);
  life.grown = 0;
  return life.potential;
}

// Lo que todavía le queda por crecer (0 si ya no crece).
export function growthLeft(state, person) {
  if ((person.life?.age ?? 99) > GROWTH_MAX_AGE) return 0;
  const room = potentialOf(state, person);
  return room == null ? 0 : Math.max(0, room - (person.life.grown ?? 0));
}

// Después de cada partido: los jóvenes que jugaron crecen. Devuelve [{ id, delta }].
export function growthAfterMatch(state, match) {
  const out = [];
  for (const side of match.report?.sides ?? []) for (const row of side.players ?? []) {
    const person = state.persons.get(row.id);
    if (!person?.life || person.retired) continue;
    const left = growthLeft(state, person);
    if (!(left > 0.5)) continue;
    const delta = Math.round(left * STEP * 100) / 100;
    const before = person.life.grown ?? 0;
    person.life.grown = Math.round((before + delta) * 100) / 100;
    // El pibe que explota: noticia cuando creció mucho por encima de lo que le dieron los resultados.
    const mark = [80, 160].find((m) => before < m && person.life.grown >= m);
    if (mark) breakout(state, person, side.teamId, mark);
    adjustElo(state, 'person', person.id, delta); // guarda a la persona
    out.push({ id: person.id, delta });
  }
  return out;
}

function breakout(state, person, teamId, mark) {
  const team = state.teams.get(teamId);
  const age = person.life.age;
  const text = mark >= 160 ? `${person.name} es la gran revelación: a los ${age} años ya juega como un crack` : `${person.name} no para de crecer`;
  addMilestone(person.life, { seq: state.meta.seq, kind: 'growth', teamId, text: mark >= 160 ? 'Explotó: la revelación del fútbol' : 'Dio un salto enorme de nivel' });
  publish(state, `crece-${person.id}-${mark}`, 'Figuras', text,
    `${team ? `En ${team.name} ` : ''}lo ven mejorar partido a partido. ${mark >= 160 ? 'Los clubes grandes ya preguntan por él.' : 'Si sigue así, va a dar que hablar.'}`,
    teamId, person.id, { minor: mark < 160 });
}
