import { TIERS } from './constants.js';

// Cantidad de equipos por tier: total/6 para cada uno; el resto se reparte de a uno
// empezando por el tier S (S, A, B...). Con menos de 6 equipos solo se usan los primeros tiers.
export function tierSizes(total) {
  const base = Math.floor(total / TIERS.length);
  const rest = total % TIERS.length;
  return TIERS.map((_, i) => base + (i < rest ? 1 : 0));
}

function byElo(a, b) {
  return b.elo - a.elo || a.name.localeCompare(b.name, 'es') || (a.id < b.id ? -1 : 1);
}

// teams: [{id, name, elo}] -> Map(id -> tier). Orden: ELO desc, luego nombre, luego id.
// Si todos los equipos tienen exactamente el mismo ELO (todavía no se jugó nada) no hay tiers:
// repartirlos sería arbitrario.
export function computeTiers(teams) {
  const out = new Map();
  if (teams.length < 2 || teams.every((t) => t.elo === teams[0].elo)) return out;
  const sorted = [...teams].sort(byElo);
  const sizes = tierSizes(sorted.length);
  let i = 0;
  TIERS.forEach((tier, t) => {
    for (let k = 0; k < sizes[t]; k++) out.set(sorted[i++].id, tier);
  });
  return out;
}

// Posición (1-based) por ELO. Los equipos con el mismo ELO comparten puesto.
export function computeRanks(teams) {
  const out = new Map();
  for (const t of teams) out.set(t.id, 1 + teams.filter((o) => o.elo > t.elo).length);
  return out;
}
