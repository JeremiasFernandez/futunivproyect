import { importanceOf, thirdPlaceLevel } from './importance.js';

export const TITLE_MODES = {
  annual: 'Campeón por tabla acumulada',
  both: 'Dos títulos: Apertura y Clausura',
  opening: 'Solo campeón del Apertura',
  closing: 'Solo campeón del Clausura',
};

// Proyecta cada título sobre su edición para conservar los enlaces de historial.
export function seasonTitles(season) {
  if (season.status === 'finished' && season.championId) return [season];
  return (season.structure?.phases || []).filter(p => p.award).map(p => ({
    ...season, label: season.label + ' · ' + p.name, titleScope: p.id, tournament: p.name,
    championId: p.award.teamId, finishedSeq: p.award.seq, winningCoachId: p.award.coachId, awardMatchId: p.award.matchId,
    celebrationPending: p.award.celebrationPending,
  }));
}

// El tercer puesto de una copa, como título propio (con sus estrellas). null si no hubo o no da título.
export function thirdPlaceTitle(state, season) {
  if (season.status !== 'finished' || !season.thirdId) return null;
  const level = thirdPlaceLevel(state, season);
  if (level < 1) return null;
  return { ...season, label: season.label + ' · Tercer puesto', titleScope: 'third', tournament: 'Tercer puesto', third: true, level,
    // Se entrega al cerrar la copa (con el último partido), junto con el título del campeón.
    championId: season.thirdId, winningCoachId: null, awardMatchId: null, celebrationPending: false };
}

// Los títulos que de verdad cuentan (vitrina, premios, festejos, biografías): los de la copa o liga si dan título
// (1 estrella o más) y el tercer puesto si se le dieron estrellas. seasonTitles sigue mostrando a todos los campeones.
export function countedTitles(state, season) {
  const main = importanceOf(state, season.competitionId).level > 0 ? seasonTitles(season).filter((t) => t.championId) : [];
  const third = thirdPlaceTitle(state, season);
  return third ? [...main, third] : main;
}
