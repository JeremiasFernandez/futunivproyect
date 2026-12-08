import { DEFAULT_ELO } from './constants.js';
import { createRng } from './prng.js';

// ---------- Reputación de los DT ----------
// Reemplaza a la "media" como medida de cuán buscado es un DT. Base 1000, de 300 a 3500.
// Se guarda la parte que dejan los hechos (person.coachRep); el ELO de DT suma o resta encima.
// Suben: títulos (según su gloria), cumplir objetivos, dirigir clubes grandes, renovar.
// Bajan: despidos, renuncias, descensos, objetivos fallados.
export const REP_BASE = 1000, REP_MIN = 300, REP_MAX = 3500;
export const REP_LEVELS = [
  { min: 0, id: 'desconocido', label: 'Desconocido', emoji: '❔' },
  { min: 600, id: 'promesa', label: 'Promesa', emoji: '🌱' },
  { min: 1000, id: 'respetado', label: 'Respetado', emoji: '👔' },
  { min: 1500, id: 'prestigioso', label: 'Prestigioso', emoji: '🎖️' },
  { min: 2000, id: 'elite', label: 'Elite', emoji: '💎' },
  { min: 2700, id: 'leyenda', label: 'Leyenda', emoji: '👑' },
];
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// Punto de partida de un DT sin carrera: entre 500 y 1100 (de Desconocido a Respetado).
// Nadie arranca como Prestigioso sin haber dirigido: eso se gana con títulos y objetivos.
export function initialReputation(state, person) {
  const rng = createRng(state.meta.seed + '|reputacion|' + person.id);
  return Math.round(800 + (rng.next() + rng.next() - 1) * 300);
}

export function reputationOf(state, person) {
  if (!person) return REP_BASE;
  const base = person.coachRep ?? initialReputation(state, person);
  return Math.round(clamp(base + ((person.coachElo ?? DEFAULT_ELO) - DEFAULT_ELO) * 0.8, REP_MIN, REP_MAX));
}

export function shiftReputation(state, person, delta, seq = state.meta.seq) {
  if (!person || !delta) return;
  const base = person.coachRep ?? initialReputation(state, person);
  person.coachRep = Math.round(clamp(base + delta, REP_MIN - 400, REP_MAX + 400));
  const log = person.coachRepLog ??= [];
  const rep = reputationOf(state, person);
  if (log.at(-1)?.[0] === seq) log.at(-1)[1] = rep; else log.push([seq, rep]);
  if (log.length > 80) log.splice(0, log.length - 80);
  state.put('persons', person);
}

export const reputationLevel = (rep) => REP_LEVELS.findLast((l) => rep >= l.min);

// Sueldo por temporada según la reputación: 1000 → 60 mil, 2000 → 240 mil, 3500 → 735 mil.
export function coachSalary(rep) {
  return Math.round(60_000 * (rep / 1000) ** 2 / 1000) * 1000;
}
