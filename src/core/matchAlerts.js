import { matchQuality, qualityText } from './matchQuality.js';

// Solo avisan en pantalla los partidos de 8 puntos o más y los clásicos (rivalidad principal).
export const ALERT_MIN_QUALITY = 8;

export function isPrincipalDerby(state, match) {
  if (match.report?.rivalry?.type) return match.report.rivalry.type === 'principal';
  return state.teams.get(match.homeId)?.principalId === match.awayId || state.teams.get(match.awayId)?.principalId === match.homeId;
}

export function matchDeservesAlert(state, match) {
  if (!match?.result) return false;
  if (isPrincipalDerby(state, match)) return true;
  const q = matchQuality(state, match);
  return !!q && q.score >= ALERT_MIN_QUALITY;
}

export function qualityLine(state, match) {
  const q = matchQuality(state, match);
  return q ? ' Calificación del partido: ' + qualityText(q.score) + ' (' + q.level.label + ').' : '';
}
