import { DomainError } from './errors.js';

// ---------- Años del universo ----------
// Cada competición numera sus ediciones ("Temporada 1, 2, 3…"), pero el universo tiene su propio calendario:
// el año. Si llevás 6 años con la liga y creás una copa nueva, su "Temporada 1" se juega en el Año 7.
// El historial de los clubes agrupa por año, así no se mezcla la Temporada 1 de la copa con la de la liga.
// El año se calcula solo al crear la edición y se puede cambiar a mano (season.year).

const created = (s) => s.createdSeq ?? s.startedSeq ?? 0;

// Año que le toca a una edición nueva, mirando cómo estaba el universo cuando se creó:
// - nunca antes que la edición anterior de la misma competición + 1;
// - si había ediciones sin terminar (en juego o en preparación), el año más alto de ellas;
// - si no había ninguna, el año siguiente al último terminado.
function computeYear(state, season, others) {
  const at = created(season);
  const prior = others.filter((s) => s.id !== season.id && created(s) < at && Number.isInteger(s.year));
  const prev = prior.filter((s) => s.competitionId === season.competitionId).sort((a, b) => b.number - a.number)[0];
  const open = prior.filter((s) => (s.finishedSeq ?? Infinity) > at);
  const base = open.length ? Math.max(...open.map((s) => s.year)) : prior.length ? Math.max(...prior.map((s) => s.year)) + 1 : 1;
  return Math.max(prev ? prev.year + 1 : 1, base);
}

export function assignYear(state, season) {
  season.year = computeYear(state, season, [...state.seasons.values()]);
  return season.year;
}

// Universos anteriores: se calculan los años en el orden en que se crearon las ediciones.
export function migrateYears(state) {
  const all = [...state.seasons.values()];
  if (all.every((s) => Number.isInteger(s.year))) return false;
  const done = [];
  for (const s of all.sort((a, b) => created(a) - created(b) || a.number - b.number)) {
    if (!Number.isInteger(s.year)) s.year = computeYear(state, s, done);
    done.push(s);
    state.put('seasons', s);
  }
  return true;
}

export const yearOf = (season) => (Number.isInteger(season?.year) ? season.year : season?.number ?? 1);

export function setSeasonYear(state, seasonId, year) {
  const season = state.seasons.get(seasonId);
  if (!season) throw new DomainError('La temporada no existe.', 'SEASON_NOT_FOUND');
  const n = Number(year);
  if (!Number.isInteger(n) || n < 1 || n > 9999) throw new DomainError('Elegí un año entre 1 y 9999.', 'BAD_YEAR');
  season.year = n;
  return state.put('seasons', season);
}

// Año que viene a continuación (para mostrar "Año 7 del universo").
export function currentYear(state) {
  const all = [...state.seasons.values()];
  if (!all.length) return 1;
  const open = all.filter((s) => s.status !== 'finished');
  return open.length ? Math.max(...open.map(yearOf)) : Math.max(...all.map(yearOf));
}
