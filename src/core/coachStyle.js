import { createRng } from './prng.js';
import { coachLifeOf } from './coachLife.js';

// ---------- Filosofías y estilos ----------
// La filosofía es cómo le gusta jugar a un DT (de nacimiento). En cada partido elige un estilo dentro de ella:
// Defensivo, Equilibrado u Ofensivo. Piedra, papel o tijera: el Defensivo le gana al Ofensivo, el Equilibrado
// al Defensivo y el Ofensivo al Equilibrado. Ganar la pulseada da una ventaja chica (unos pocos puntos de
// porcentaje de victoria), atada a "Cuánto pesa el nivel" (nada en Poco ni en 100 % aleatorio).

export const STYLES = {
  def: { label: 'Defensivo', emoji: '🛡️' },
  bal: { label: 'Equilibrado', emoji: '⚖️' },
  off: { label: 'Ofensivo', emoji: '⚔️' },
};
const ORDER = ['def', 'bal', 'off'];
const BEATS = { def: 'off', bal: 'def', off: 'bal' };
// Ventaja de ganar la pulseada táctica, en la escala de fuerza del partido (0,5 = parejo).
export const RPS_EDGE = 0.065;

export const PHILOSOPHIES = {
  sacapuntos: { label: 'Sacapuntos', emoji: '🧮', mix: [0.5, 0.4, 0.1], text: 'Primero no perder: pocos goles, muchos 1-0 y 0-0.' },
  tikitaka: { label: 'Tiki-taka', emoji: '🎯', mix: [0, 0.55, 0.45], text: 'La pelota es suya: más posesión y le llegan poco.' },
  bonito: { label: 'Juego bonito', emoji: '🎨', mix: [0, 0.35, 0.65], text: 'Sale a divertir: más goles para los dos y partidos mejor calificados.' },
  pragmatico: { label: 'Pragmático', emoji: '🧩', mix: [1 / 3, 1 / 3, 1 / 3], random: true, text: 'Elige el estilo al azar: no mira al rival, mira el resultado.' },
  cerrojo: { label: 'Cerrojo', emoji: '🧱', mix: [0.8, 0.2, 0], text: 'Diez atrás de la pelota: hacerle un gol es una odisea.' },
  presion: { label: 'Presión alta', emoji: '⚡', mix: [0, 0.3, 0.7], text: 'Aprieta arriba: más faltas, tarjetas, cansancio y lesiones.' },
  contragolpe: { label: 'Contragolpe', emoji: '🏹', mix: [0.6, 0, 0.4], text: 'Espera y sale rápido: le rinde contra los que atacan.' },
  ganar: { label: 'Ganar como sea', emoji: '🥊', mix: [1 / 3, 1 / 3, 1 / 3], random: true, text: 'Estilo al azar y partidos trabados, con muchas tarjetas.' },
};

export function philosophyOf(state, person) {
  const life = coachLifeOf(state, person);
  if (!PHILOSOPHIES[life.philosophy]) {
    const keys = Object.keys(PHILOSOPHIES);
    life.philosophy = keys[createRng(`${state.meta.seed}|${person.id}|filosofia`).int(keys.length)];
  }
  return life.philosophy;
}

// El estilo del partido. Salvo Pragmático y Ganar como sea, el contexto inclina la balanza:
// favorito o de local, más ofensivo; contra uno más fuerte o de visitante, más defensivo.
export function chooseStyle(state, match, person, ownElo, rivalElo, homeEdge) {
  const philo = PHILOSOPHIES[philosophyOf(state, person)];
  let w = philo.mix.slice();
  if (!philo.random) {
    const t = Math.max(-0.5, Math.min(0.5, (ownElo + homeEdge - rivalElo) / 300));
    w = [w[0] * (1 - t), w[1], w[2] * (1 + t)];
  }
  const total = w.reduce((a, b) => a + b, 0);
  let roll = createRng(`${state.meta.seed}|estilo|${match.id}|${person.id}`).next() * total;
  for (let i = 0; i < 3; i++) { roll -= w[i]; if (roll < 0 && w[i] > 0) return ORDER[i]; }
  return ORDER[w.findLastIndex((x) => x > 0)];
}

// 1 si el estilo a le gana al b, −1 si pierde, 0 si empatan.
// Prodigio: 8 de cada 10 partidos elige justo el estilo que le gana al del rival, tenga la filosofía que tenga.
export const PRODIGY_HIT = 0.8;
export const isProdigy = (person) => !!person?.coachLife?.prodigy;
export function prodigyStyle(state, match, person, rivalStyle) {
  if (!rivalStyle) return null;
  if (createRng(`${state.meta.seed}|prodigio|${match.id}|${person.id}`).next() >= PRODIGY_HIT) return null;
  return Object.keys(BEATS).find((k) => BEATS[k] === rivalStyle);
}

export const styleDuel = (a, b) => (!a || !b ? 0 : BEATS[a] === b ? 1 : BEATS[b] === a ? -1 : 0);

// Ajustes del partido según estilo y filosofía. k: cuánto pesan (Normal 1, Mucho 1,15, Demasiado 1,3).
// att: multiplica las llegadas propias · conc: multiplica las llegadas del rival · fouls, cards, injury · poss: puntos de posesión.
export function styleTune(style, philo, rivalStyle, k) {
  const t = { att: 1, conc: 1, fouls: 1, cards: 1, injury: 1, poss: 0 };
  if (style === 'def') { t.att *= 0.85; t.conc *= 0.85; t.poss -= 4; }
  if (style === 'off') { t.att *= 1.15; t.conc *= 1.12; t.poss += 4; }
  switch (philo) {
    case 'sacapuntos': t.att *= 0.92; t.conc *= 0.92; break;
    case 'tikitaka': t.conc *= 0.9; t.poss += 8; break;
    case 'bonito': t.att *= 1.08; t.conc *= 1.06; break;
    case 'cerrojo': t.att *= 0.92; t.conc *= 0.8; t.poss -= 4; break;
    case 'presion': t.fouls *= 1.3; t.cards *= 1.15; t.injury *= 1.3; t.conc *= 0.95; t.poss += 4; break;
    case 'contragolpe': if (rivalStyle === 'off') t.att *= 1.15; break;
    case 'ganar': t.fouls *= 1.25; t.cards *= 1.3; break;
  }
  for (const key of ['att', 'conc', 'fouls', 'cards', 'injury']) t[key] = 1 + (t[key] - 1) * k;
  t.poss *= k;
  return t;
}
