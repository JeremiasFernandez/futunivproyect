import { ELO_LEVEL_SIZE, ELO_SCALE, TEAM_ELO_K, PLAYER_ELO_K, HOME_ADVANTAGE_ELO, DEFAULT_ELO, TEAM_ELO_STRETCH } from './constants.js';
import { DomainError } from './errors.js';

// El ELO NO se edita a mano: ninguna operación de equipos o personas lo acepta.
// Estas funciones son la única vía de cambio y las usará la simulación de partidos (Etapa 3).
// El ELO mide la evolución a largo plazo; la calificación de un partido es un dato independiente.

const round2 = (n) => Math.round(n * 100) / 100;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// ELO de club tal como se muestra: estirado alrededor del valor inicial (500) y nunca por debajo de 0.
// Es solo presentación: tiers, puestos y partidos usan el valor guardado (el orden es el mismo).
export function shownTeamElo(elo) {
  return Math.max(0, DEFAULT_ELO + ((elo ?? DEFAULT_ELO) - DEFAULT_ELO) * TEAM_ELO_STRETCH);
}
export const shownTeamEloDelta = (delta) => delta * TEAM_ELO_STRETCH;

export function expectedScore(eloA, eloB) {
  return 1 / (1 + 10 ** ((eloB - eloA) / ELO_SCALE));
}

// Cambio de ELO de dos equipos tras un partido (suma cero). Chico y progresivo:
// depende de lo inesperado del resultado y, levemente, de la diferencia de gol.
export function teamEloDelta({ eloHome, eloAway, goalsHome, goalsAway, neutral = false }) {
  const expected = expectedScore(eloHome + (neutral ? 0 : HOME_ADVANTAGE_ELO), eloAway);
  const actual = goalsHome > goalsAway ? 1 : goalsHome < goalsAway ? 0 : 0.5;
  const margin = 1 + Math.min(Math.max(Math.abs(goalsHome - goalsAway) - 1, 0), 3) * 0.15;
  const home = round2(TEAM_ELO_K * margin * (actual - expected));
  return { home, away: 0 - home };
}

// Cambio de ELO de un jugador según su desempeño individual frente a lo esperado.
// matchRating: calificación del partido (1 a 10), un dato aparte que NO se reemplaza por el ELO.
// Una calificación de 6 equivale a un rendimiento "normal"; el cambio se pondera por minutos jugados.
export function playerEloDelta({ elo, opponentAvgElo, matchRating, minutes }) {
  const expected = expectedScore(elo, opponentAvgElo);
  const performance = clamp(0.5 + (matchRating - 6) / 8, 0, 1);
  const weight = clamp(minutes / 90, 0, 1);
  return round2(PLAYER_ELO_K * weight * (performance - expected));
}

// El integrante único concentra todos los goles y atajadas. Su resultado y su
// nota se evalúan juntos para que las carreras puedan progresar o retroceder.
export function soloEloDelta(elo, opponentElo, goalsFor, goalsAgainst, rating) {
  const result = goalsFor === goalsAgainst ? 0.5 : Number(goalsFor > goalsAgainst);
  const performance = 0.8 * result + 0.2 * clamp((rating - 6) / 4, 0, 1);
  const expected = expectedScore(elo, 0.8 * opponentElo + 0.2 * 500);
  return round2(64 * (performance - expected));
}

// Cambia cada vez que se mueve el ELO de un jugador: la media por ranking (prestige.js) lo usa para saber
// cuándo volver a ordenar a todos.
let playerEloVersion = 0;
export const playerEloStamp = () => playerEloVersion;

// Única función que modifica un ELO. kind: 'team' | 'player'.
export function adjustElo(state, kind, id, delta) {
  const rec = kind === 'team' ? state.teams.get(id) : state.persons.get(id);
  if (!rec || typeof rec.elo !== 'number') throw new DomainError('No se puede ajustar el ELO de esa entidad.', 'BAD_ELO_TARGET');
  if (!Number.isFinite(delta)) throw new DomainError('Cambio de ELO inválido.', 'BAD_ELO');
  rec.elo = Math.max(0, round2(rec.elo + delta));
  if (kind !== 'team') playerEloVersion++;
  state.put(kind === 'team' ? 'teams' : 'persons', rec);
  return rec.elo;
}

export function applyEloChanges(state, changes) {
  for (const c of changes) adjustElo(state, c.kind, c.id, c.delta);
}

// Solo para mostrar: nivel y progreso hacia el siguiente (cada 100 de ELO).
export function eloLevel(elo) {
  const level = Math.floor(elo / ELO_LEVEL_SIZE);
  const into = elo - level * ELO_LEVEL_SIZE;
  return { level, into: Math.round(into), size: ELO_LEVEL_SIZE, pct: Math.round((into / ELO_LEVEL_SIZE) * 100) };
}

