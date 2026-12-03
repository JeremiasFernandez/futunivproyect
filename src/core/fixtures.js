import { TIERS } from './constants.js';

// ---------- Todos contra todos ----------
// Devuelve las fechas; cada fecha es una lista de [local, visitante].
// Con cantidad impar de equipos, uno descansa en cada fecha. legs: 1 = solo ida, 2 = ida y vuelta.
// Construcción clásica con aritmética modular: los equipos 0..m-1 giran y el último queda fijo. En la fecha r,
// i juega contra (r - i) mod m. La localía se decide por paridad, lo que garantiza que ningún equipo encadene
// más de 2 partidos seguidos como local o visitante y que las localías queden casi parejas.
export function roundRobin(ids, { legs = 1 } = {}) {
  const teams = [...ids];
  if (teams.length < 2) return [];
  if (teams.length % 2) teams.push(null); // descanso
  const m = teams.length - 1;
  const fixed = teams[m];
  const rounds = [];
  for (let r = 0; r < m; r++) {
    const round = [];
    for (let i = 0; i < m; i++) {
      const j = (((r - i) % m) + m) % m;
      if (j < i) continue;
      if (i === j) {
        if (fixed !== null) round.push(r % 2 === 0 ? [fixed, teams[i]] : [teams[i], fixed]);
        continue;
      }
      const d = (((i - j) % m) + m) % m;
      round.push(d % 2 === 1 ? [teams[i], teams[j]] : [teams[j], teams[i]]);
    }
    rounds.push(round);
  }
  if (legs === 2) return [...rounds, ...rounds.map((rd) => rd.map(([h, a]) => [a, h]))];
  return rounds;
}

// ---------- Cuadro eliminatorio ----------
export function nextPow2(n) {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

// Orden clásico de siembra: posiciones consecutivas se enfrentan (1-P, 4-(P-3), 2-(P-1)...).
export function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const total = order.length * 2;
    order = order.flatMap((s) => [s, total + 1 - s]);
  }
  return order;
}

export function roundName(roundIndex, totalRounds) {
  const left = totalRounds - roundIndex;
  return { 1: 'Final', 2: 'Semifinales', 3: 'Cuartos de final', 4: 'Octavos de final', 5: 'Dieciseisavos de final' }[left] || `Ronda de ${2 ** left}`;
}

// Cantidad de partidos de un cruce según el formato. La final puede ser a partido único aparte.
export function legsFor(format, roundIndex, totalRounds) {
  if (format === 'two_legs' || format === 'two_legs_neutral_second' || format === 'two_legs_playoff') return 2;
  if (format === 'two_legs_single_final') return roundIndex === totalRounds - 1 ? 1 : 2;
  return 1;
}

export function roundFormat(config, final = false) {
  if (final && config.finalFormat) return config.finalFormat;
  if (config.format === 'two_legs_single_final') return final ? 'single' : 'two_legs';
  return config.format;
}

// Cada posición ocupa una banda de semillas. Dentro de la banda inferior,
// buscamos cruces entre grupos distintos sin cambiar las posiciones ganadas.
export function qualifiersPerGroup(config) {
  return config.groupAdvanceByGroup ?? Array(config.groups).fill(config.groupAdvance);
}

export function groupQualifierSlots(counts, size) {
  const slots = [null];
  const groups = counts.map((_, i) => i);
  for (let pos = 1; pos <= Math.max(...counts); pos++) {
    const qualified = groups.filter((group) => counts[group] >= pos);
    const start = slots.length;
    slots.push(...qualified.map((group) => ({ group, pos })));
    if (pos === 1) continue;
    const seeds = qualified.map((_, i) => start + i).filter((seed) => seed > size / 2);
    const available = seeds.map((seed) => slots[seed].group);
    const assigned = new Map();
    function assign(seed, seen) {
      const opponent = slots[size + 1 - seed].group;
      const preferred = (opponent ^ 1) % groups.length;
      for (const group of [preferred, ...available.filter((g) => g !== preferred)]) {
        if (group === opponent || !available.includes(group) || seen.has(group)) continue;
        seen.add(group);
        if (!assigned.has(group) || assign(assigned.get(group), seen)) {
          assigned.set(group, seed);
          return true;
        }
      }
      return false;
    }
    for (const seed of seeds) assign(seed, new Set());
    const open = seeds.filter((seed) => ![...assigned.values()].includes(seed));
    for (const group of available) slots[assigned.get(group) ?? open.shift()] = { group, pos };
  }
  return slots;
}

export function isNeutral(format, leg, legs) {
  if (format === 'single_neutral') return true;
  if (format === 'two_legs_neutral_second') return legs === 2 && leg === 2;
  return false;
}

export const groupLetter = (i) => String.fromCharCode(65 + i);

// Ordena equipos por tier (S primero) y mezcla al azar dentro de cada tier.
// tierOf(id) puede devolver null (sin tiers todavía): en ese caso todos forman un único bombo.
export function potsByTier(ids, tierOf, rng) {
  const buckets = new Map();
  for (const id of ids) {
    const key = tierOf(id) || '-';
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(id);
  }
  const order = [...TIERS, '-'];
  return order.filter((t) => buckets.has(t)).map((t) => ({ tier: t === '-' ? null : t, teamIds: rng.shuffle(buckets.get(t)) }));
}
