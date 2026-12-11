import { DomainError } from './errors.js';

// ---------- Importancia de las competiciones ----------
// La elige el usuario (de 1 a 5 estrellas; las copas también pueden tener 0: se juegan, pero no dan título).
// El tercer puesto de una copa es un título aparte, con al menos una estrella menos que la copa. Pesa en todo lo que rodea a un título: cuánto festeja la
// hinchada, el premio en plata, cuánto se encariñan los jugadores, cuánto pesa cada partido para la
// tribuna y el orden de la vitrina. Ganar una competición Máxima lleva a la hinchada al Éxtasis.

// Copa sin título (0 estrellas): un torneo de exhibición. Hay campeón, pero no suma a la vitrina, no da premio ni festejo.
export const NO_TITLE = { level: 0, glory: 0, id: 'exhibicion', label: 'Sin título', text: 'Un torneo de exhibición: se juega y hay ganador, pero no da un título de verdad.', fans: 0, prize: 0, mood: 0, bond: 0, match: 0.6, ecstasy: false };

export const IMPORTANCE = [
  { level: 1, glory: 1, id: 'menor', label: 'Menor', text: 'Un torneo de verano o una copita: alegra, pero nadie lo festeja mucho.', fans: 12, prize: 0.3, mood: 0.5, bond: 0.5, match: 0.75, ecstasy: false },
  { level: 2, glory: 2, id: 'comun', label: 'Común', text: 'Una copa nacional o una liga de ascenso. Se festeja, pero no es la gloria.', fans: 20, prize: 0.6, mood: 0.75, bond: 0.75, match: 0.9, ecstasy: false },
  { level: 3, glory: 4, id: 'importante', label: 'Importante', text: 'La liga de primera. Ganarla es un gran logro.', fans: 30, prize: 1, mood: 1, bond: 1, match: 1, ecstasy: false },
  { level: 4, glory: 8, id: 'grande', label: 'Grande', text: 'Una copa internacional o un torneo de mucho peso: los hinchas lo recuerdan por años.', fans: 45, prize: 2, mood: 1.3, bond: 1.4, match: 1.15, ecstasy: false },
  { level: 5, glory: 15, id: 'maxima', label: 'Máxima', text: 'La copa más grande de tu universo: ganarla lleva a la hinchada al Éxtasis.', fans: 65, prize: 4, mood: 1.6, bond: 2, match: 1.3, ecstasy: true },
];

// La descripción de cada nivel cambia según sea liga o copa (una liga "Grande" no es "una copa internacional").
const KIND_TEXT = {
  league: {
    1: 'Una liga de verano o una liguita amistosa: alegra, pero nadie la festeja mucho.',
    2: 'Una liga de ascenso. Se festeja, pero no es la gloria.',
    3: 'La liga de primera. Ganarla es un gran logro.',
    4: 'Una liga de mucho peso, como una superliga: los hinchas la recuerdan por años.',
    5: 'La liga más grande de tu universo: ganarla lleva a la hinchada al Éxtasis.',
  },
  cup: {
    1: 'Un torneo de verano o una copita: alegra, pero nadie lo festeja mucho.',
    2: 'Una copa nacional. Se festeja, pero no es la gloria.',
    3: 'Una copa importante. Ganarla es un gran logro.',
    4: 'Una copa internacional o un torneo de mucho peso: los hinchas lo recuerdan por años.',
    5: 'La copa más grande de tu universo: ganarla lleva a la hinchada al Éxtasis.',
  },
};
export const importanceText = (level, kind) => (level ? KIND_TEXT[kind === 'league' ? 'league' : 'cup'][level] : null) ?? levelInfo(level).text;

// Si nunca se eligió: las ligas de primera son Importantes; las de ascenso y las copas, Comunes.
export function defaultImportance(state, comp) {
  if (!comp) return 3;
  if (comp.kind !== 'league') return 2;
  const levels = state.meta.divisions ?? [];
  const at = levels.findIndex((l) => l.id === comp.id);
  return at > 0 ? 2 : 3;
}

export const levelInfo = (level) => (level <= 0 ? NO_TITLE : IMPORTANCE[Math.min(5, level) - 1]);

export function importanceOf(state, compOrId) {
  const comp = typeof compOrId === 'string' ? state.competitions.get(compOrId) : compOrId;
  const level = comp?.importance ?? defaultImportance(state, comp);
  // Solo las copas pueden ser de 0 estrellas.
  return levelInfo(comp?.kind === 'league' ? Math.max(1, level) : Math.max(0, level));
}

// Importancia de un título: la de su competición, salvo el tercer puesto, que trae la suya.
export const titleImportance = (state, title) => (title.third ? levelInfo(title.level) : importanceOf(state, title.competitionId));

// Estrellas del tercer puesto de una edición: las elegidas, nunca más que la copa menos una.
export function thirdPlaceLevel(state, season) {
  const cup = importanceOf(state, season.competitionId).level;
  return Math.max(0, Math.min(season.config?.thirdPlaceLevel ?? cup - 1, cup - 1));
}

export function setImportance(state, compId, level) {
  const comp = state.competitions.get(compId);
  if (!comp) throw new DomainError('Esa competición no existe.', 'NOT_FOUND');
  const min = comp.kind === 'league' ? 1 : 0;
  if (!Number.isInteger(level) || level < min || level > 5) throw new DomainError(min ? 'La importancia de una liga va de 1 a 5 estrellas.' : 'La importancia va de 0 a 5 estrellas.', 'BAD_IMPORTANCE');
  comp.importance = level;
  return state.put('competitions', comp);
}

export const stars = (level) => '★'.repeat(level) + '☆'.repeat(5 - level);

// Gloria: un título vale según su importancia (Menor 1, Común 2, Importante 4, Grande 8, Máxima 15).
// Sirve para comparar vitrinas: una Libertadores pesa casi como cuatro ligas.
export function gloryOf(state, titles) {
  return titles.reduce((sum, t) => sum + titleImportance(state, t).glory, 0);
}

// Títulos agrupados por nivel, del más importante al menos: [{ imp, count }].
export function titlesByLevel(state, titles) {
  const counts = new Map();
  for (const t of titles) {
    const imp = titleImportance(state, t);
    counts.set(imp.level, (counts.get(imp.level) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[0] - a[0]).map(([level, count]) => ({ imp: levelInfo(level), count }));
}
