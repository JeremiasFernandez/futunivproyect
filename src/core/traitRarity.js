import { createRng } from './prng.js';

// ---------- Rarezas de rasgos ----------
// Además de sus rasgos normales, cada jugador, DT y presidente tira los dados una sola vez al nacer.
// La chance es por persona: es pura suerte, no "a uno de cada tantos le toca".
//   Raro 15 % · Extraordinario 5 % · Legendario 1 % · Mítico 0,1 % (solo jugadores, y uno solo vivo a la vez).
// El rasgo especial se suma a los normales. Los universos que ya existían tiran una vez al abrirse (ensureRarity).
// La tirada sale de la semilla del universo y del id: es reproducible.

export const TIERS = {
  normal: { label: 'Normal', odds: 0, color: null },
  raro: { label: 'Raro', odds: 0.15, color: 'bronce' },
  extraordinario: { label: 'Extraordinario', odds: 0.05, color: 'plata' },
  legendario: { label: 'Legendario', odds: 0.01, color: 'oro' },
  mitico: { label: 'Mítico', odds: 1 / 1000, color: 'mitico' },
};
export const TIER_ORDER = ['normal', 'raro', 'extraordinario', 'legendario', 'mitico'];
export const tierOf = (def) => def?.tier ?? 'normal';
export const isSpecial = (def) => tierOf(def) !== 'normal';

// Interruptor interno (config.rareTraits = false): rasgos clásicos, los de antes de la V0.26.1 (sin los normales nuevos
// ni tiradas de rareza). Lo usan los tests escritos antes de esta actualización.
export const rarityOn = (state) => state.meta.config?.rareTraits !== false;

// El único rasgo mítico.
export const CHOSEN = 'elegido';

// Quién tiene hoy al elegido (null si nadie vivo lo tiene).
export function chosenHolder(state) {
  const id = state.meta.elegidoId;
  const p = id && state.persons.get(id);
  return p && !p.retired && !p.archived && p.life?.traits?.includes(CHOSEN) ? p : null;
}
export function claimChosen(state, personId) {
  state.meta.elegidoId = personId;
  state.touchMeta();
}

// Tira la rareza. defs: el catálogo de la familia (jugador, DT o presidente). Devuelve la clave o null.
// canChosen: si puede salir el mítico (solo jugadores y si no hay otro elegido vivo).
export function rollSpecial(seedText, defs, { canChosen = false } = {}) {
  const rng = createRng(`${seedText}|rareza`);
  let r = rng.next();
  let tier = null;
  for (const t of ['mitico', 'legendario', 'extraordinario', 'raro']) {
    if (r < TIERS[t].odds) { tier = t; break; }
    r -= TIERS[t].odds;
  }
  if (!tier) return null;
  // Si ya hay un elegido (o la familia no tiene mítico), baja a legendario.
  if (tier === 'mitico' && !(canChosen && defs[CHOSEN])) tier = 'legendario';
  const pool = tier === 'mitico' ? [CHOSEN] : Object.keys(defs).filter((k) => tierOf(defs[k]) === tier);
  if (!pool.length) return null;
  return pool[rng.int(pool.length)];
}

// Suma el rasgo especial a una lista de rasgos, sacando el normal que choque con él.
export function withSpecial(traits, key, clashes) {
  if (!key || traits.includes(key)) return traits;
  const out = traits.filter((t) => !clashes.some(([a, b]) => (a === key && b === t) || (b === key && a === t)));
  return [...out, key];
}
