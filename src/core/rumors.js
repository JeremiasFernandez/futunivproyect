// ---------- Rumores del mercado (V0.25.1) ----------
// Antes de cada pase hay un rumor que va creciendo:
//   1 Se lo nombra · 2 Hay posibilidad · 3 Es probable · 4 Casi confirmado.
// La mayoría se cae en el camino. Un rumor de nivel 4 es una oferta concreta: con "Te piden permiso" está en Pedidos.
// Se guardan en meta.rumors: { id, kind, personId, teamId (el interesado), fromTeamId, level, born, moved, note,
//   fee?, need?, rival?, pending?, end? }. kind: 'buy' | 'loan' | 'coach' | 'noise' (humo: nunca pasa de 2).
// idle: partidos del club interesado sin novedades (si son muchos, se enfría).
// born / moved / end.at se cuentan en "días de mercado" (meta.marketTick: uno por partido jugado).

export const RUMOR_LEVELS = [
  null,
  { level: 1, label: 'Se lo nombra', short: 'Se nombra' },
  { level: 2, label: 'Hay posibilidad', short: 'Posible' },
  { level: 3, label: 'Es probable', short: 'Probable' },
  { level: 4, label: 'Casi confirmado', short: 'Casi listo' },
];
// Un rumor caído o cerrado se sigue viendo un rato (unas 15 fechas: depende de cuántos partidos hay por fecha).
const keepEnded = (state) => Math.max(60, state.teams.size * 8);
const MAX_RUMORS = 500;

export const marketTick = (state) => state.meta.marketTick ?? 0;
export const allRumors = (state) => state.meta.rumors ?? [];
export const liveRumors = (state) => allRumors(state).filter((r) => !r.end);
export const rumorById = (state, id) => allRumors(state).find((r) => r.id === id) ?? null;

export function addRumor(state, data) {
  const list = (state.meta.rumors ??= []);
  if (list.some((r) => !r.end && r.personId === data.personId && r.teamId === data.teamId)) return null;
  state.meta.rumorSeq = (state.meta.rumorSeq ?? 0) + 1;
  const t = marketTick(state);
  const rumor = { id: `rm${state.meta.rumorSeq}`, level: 1, born: t, moved: t, ...data };
  list.push(rumor);
  state.touchMeta();
  return rumor;
}

export function raiseRumor(state, rumor, level) {
  rumor.level = level;
  rumor.idle = 0;
  rumor.moved = marketTick(state);
  state.touchMeta();
}

// outcome: 'fell' (se cayó) · 'done' (se hizo) · 'denied' (lo frenaste vos)
export function endRumor(state, rumor, outcome, text = null) {
  if (rumor.end) return;
  rumor.end = { at: marketTick(state), outcome, text };
  rumor.pending = false;
  state.touchMeta();
}

// Un paso del reloj del mercado y limpieza de lo viejo.
export function tickRumors(state) {
  const t = (state.meta.marketTick = marketTick(state) + 1);
  const list = state.meta.rumors;
  if (list?.length && t % 10 === 0) {
    const keep = keepEnded(state);
    let kept = list.filter((r) => !r.end || t - r.end.at <= keep);
    if (kept.length > MAX_RUMORS) kept = [...kept.filter((r) => !r.end), ...kept.filter((r) => r.end).slice(-(MAX_RUMORS / 5))];
    state.meta.rumors = kept;
  }
  state.touchMeta();
  return t;
}

export const rumorsOfPerson = (state, personId) => liveRumors(state).filter((r) => r.personId === personId);
export const rumorsOfTeam = (state, teamId) => liveRumors(state).filter((r) => r.teamId === teamId);
