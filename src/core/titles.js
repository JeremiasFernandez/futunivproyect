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
