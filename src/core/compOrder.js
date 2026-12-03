import { importanceOf } from './importance.js';
import { activeCompetitions, seasonsOf } from './compQueries.js';

// ---------- Orden de las competiciones ----------
// Se guarda en el universo: state.meta.compSort (criterio) y state.meta.compOrder (orden a mano).
export const COMP_SORTS = {
  importance: 'Importancia',
  recent: 'Agregadas recientemente',
  oldest: 'Más antiguas primero',
  played: 'Jugadas recientemente',
  name: 'Nombre (A-Z)',
  custom: 'Mi orden',
};
export const compSortOf = (state) => (COMP_SORTS[state.meta.compSort] ? state.meta.compSort : 'oldest');

function lastActivity(state, comp) {
  let last = comp.createdSeq ?? 0;
  for (const s of seasonsOf(state, comp.id)) last = Math.max(last, s.finishedSeq ?? 0, s.startedSeq ?? 0, s.createdSeq ?? 0);
  return last;
}

export function sortedCompetitions(state, sort = compSortOf(state)) {
  const comps = activeCompetitions(state);
  const byAge = (a, b) => (a.createdSeq ?? 0) - (b.createdSeq ?? 0);
  if (sort === 'recent') return comps.sort((a, b) => byAge(b, a));
  if (sort === 'name') return comps.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  if (sort === 'importance') return comps.sort((a, b) => importanceOf(state, b).level - importanceOf(state, a).level || (a.kind === 'league' ? -1 : 1) - (b.kind === 'league' ? -1 : 1) || byAge(a, b));
  if (sort === 'played') {
    const act = new Map(comps.map((c) => [c.id, lastActivity(state, c)]));
    return comps.sort((a, b) => act.get(b.id) - act.get(a.id) || byAge(a, b));
  }
  if (sort === 'custom') {
    const pos = new Map((state.meta.compOrder ?? []).map((id, i) => [id, i]));
    return comps.sort((a, b) => (pos.get(a.id) ?? Infinity) - (pos.get(b.id) ?? Infinity) || byAge(a, b));
  }
  return comps.sort(byAge);
}

export function setCompSort(state, sort) {
  if (!COMP_SORTS[sort]) return;
  // Al pasar a "Mi orden" se arranca desde el orden que se estaba viendo.
  if (sort === 'custom' && !state.meta.compOrder?.length) state.meta.compOrder = sortedCompetitions(state).map((c) => c.id);
  state.meta.compSort = sort;
  state.touchMeta();
}

// Mueve una competición un lugar (delta −1 sube, +1 baja) dentro de "Mi orden".
export function moveCompetition(state, id, delta) {
  const list = sortedCompetitions(state, compSortOf(state) === 'custom' ? 'custom' : compSortOf(state)).map((c) => c.id);
  const i = list.indexOf(id), j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  state.meta.compOrder = list;
  state.meta.compSort = 'custom';
  state.touchMeta();
}
