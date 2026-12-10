import { rivalryType } from './rivalries.js';

// ---------- Calificación del partido ----------
// Puntúa el espectáculo de 0 a 10 con un decimal. La mayoría de los partidos queda entre 5 y 8;
// un 10 es un partido legendario. Se calcula del informe del partido, así que vale también para
// los partidos jugados antes de que existiera.

export const QUALITY_LEVELS = [
  { min: 9.5, id: 'legendario', label: 'Legendario' },
  { min: 8.5, id: 'partidazo', label: 'Partidazo' },
  { min: 7.5, id: 'muy-bueno', label: 'Muy bueno' },
  { min: 6.5, id: 'bueno', label: 'Bueno' },
  { min: 5.5, id: 'normal', label: 'Normal' },
  { min: 4.5, id: 'flojo', label: 'Flojo' },
  { min: -Infinity, id: 'bodrio', label: 'Bodrio' },
];
export const qualityLevel = (score) => QUALITY_LEVELS.find((level) => score >= level.min);

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const GOALS = new Set(['goal', 'penaltyGoal']);
const cache = new WeakMap();

// Repasa el marcador minuto a minuto: cambios de líder, remontadas y goles decisivos sobre el final.
function timeline(match, report) {
  const goals = (report?.events ?? []).filter((e) => GOALS.has(e.type) && !e.kick).sort((a, b) => a.minute - b.minute);
  const score = { [match.homeId]: 0, [match.awayId]: 0 };
  const worst = { [match.homeId]: 0, [match.awayId]: 0 };
  let leader = null, leadChanges = 0, lateDecisive = 0, lateGoals = 0;
  const end = report?.minutes ?? 90;
  for (const goal of goals) {
    const team = goal.teamId, rival = team === match.homeId ? match.awayId : match.homeId;
    const before = score[team] - score[rival];
    score[team]++;
    const now = score[team] - score[rival];
    const next = now > 0 ? team : now < 0 ? rival : null;
    if (leader && next && next !== leader) leadChanges++;
    if (next) leader = next;
    worst[rival] = Math.max(worst[rival], score[team] - score[rival]);
    const late = goal.minute >= end - 5;
    if (late) lateGoals++;
    if (late && (before === 0 || before === -1)) lateDecisive++; // pone en ventaja o empata sobre el final
  }
  const final = { [match.homeId]: match.result.home, [match.awayId]: match.result.away };
  let comeback = 0, comebackWin = false;
  for (const [team, rival] of [[match.homeId, match.awayId], [match.awayId, match.homeId]]) {
    if (final[team] >= final[rival] && worst[team] > comeback) {
      comeback = worst[team];
      comebackWin = final[team] > final[rival];
    }
  }
  return { leadChanges, lateDecisive, lateGoals, comeback, comebackWin, goals: goals.length };
}

// ¿Es un partido de la última ronda de una eliminatoria? (lo usa también la transmisión)
export function isFinal(season, match) {
  const rounds = season?.structure?.rounds;
  return match.stage === 'knockout' && !!rounds?.length && match.round === rounds.length - 1;
}

// Devuelve { score, level, reasons } o null si el partido no se jugó.
export function matchQuality(state, match) {
  if (!match?.result) return null;
  const hit = cache.get(match);
  if (hit && hit.result === match.result) return hit.value;
  const { result, report } = match;
  const season = state.seasons.get(match.seasonId);
  const goals = result.home + result.away;
  const margin = Math.abs(result.home - result.away);
  const t = timeline(match, report);
  const reasons = [];
  let score = 4.6;
  // Goles: cada uno suma, con rendimiento decreciente después del sexto.
  score += goals <= 6 ? goals * 0.5 : 3 + (goals - 6) * 0.25;
  if (goals === 0) { score -= 0.2; reasons.push('Sin goles'); }
  else if (goals >= 5) reasons.push(`${goals} goles`);
  // Llegadas al arco: un partido con muchas situaciones entretiene aunque no haya goles.
  const sides = report?.sides ?? [];
  const onTarget = sides.reduce((n, s) => n + (s.stats?.onTarget ?? 0), 0);
  if (sides.length) score += clamp((onTarget - 8) * 0.07, -0.4, 0.8);
  // Paridad: los partidos cerrados valen más que las goleadas.
  if (goals > 0 && margin === 0) score += 0.35;
  else if (margin === 1) score += 0.45;
  else if (margin >= 3) { score -= 0.3 * (margin - 2); reasons.push('Goleada'); }
  // Drama: remontadas, cambios de líder y goles decisivos sobre el final.
  if (t.comeback >= 2) { score += 1.2 + (t.comebackWin ? 0.6 : 0); reasons.push(t.comebackWin ? `Remontada de ${t.comeback} goles` : `Levantó ${t.comeback} goles`); }
  else if (t.comeback === 1) { score += 0.4 + (t.comebackWin ? 0.5 : 0); if (t.comebackWin) reasons.push('Lo dio vuelta'); }
  if (t.leadChanges) { score += 0.35 * t.leadChanges; if (t.leadChanges >= 2) reasons.push(`${t.leadChanges} cambios de líder`); }
  if (t.lateDecisive) { score += 0.6 * Math.min(t.lateDecisive, 2); reasons.push('Gol decisivo sobre el final'); }
  score += 0.1 * Math.max(0, t.lateGoals - t.lateDecisive);
  // Condimentos: expulsiones, penales, prórroga y tanda.
  const events = report?.events ?? [];
  const reds = events.filter((e) => e.type === 'red' || e.type === 'secondYellow').length;
  if (reds) { score += Math.min(0.6, reds * 0.2); if (reds >= 2) reasons.push(`${reds} expulsados`); }
  score += Math.min(0.45, events.filter((e) => (e.type === 'penaltyGoal' || e.type === 'penaltyMiss') && !e.kick).length * 0.15);
  const hauls = sides.some((s) => s.players?.some((p) => p.goals >= 3));
  if (hauls) { score += 0.3; reasons.push('Hat-trick'); }
  if (result.extraTime) { score += 0.4; reasons.push('Prórroga'); }
  if (result.pens) {
    const kicks = events.filter((e) => e.kick).length;
    score += 0.6 + (kicks > 10 ? 0.3 : 0);
    reasons.push(kicks > 10 ? 'Tanda de penales eterna' : 'Definición por penales');
  }
  // Importancia: clásicos y finales.
  const derby = report?.rivalry?.type ?? rivalryType(state, match.homeId, match.awayId);
  if (derby) { score += derby === 'principal' ? 0.5 : 0.25; reasons.push(derby === 'principal' ? 'Clásico' : 'Clásico secundario'); }
  if (isFinal(season, match)) { score += 0.6; reasons.push('Final'); }
  // Juego bonito: sus equipos salen a divertir.
  if (sides.some((s) => s.philo === 'bonito' && s.style !== 'def')) { score += 0.3; reasons.push('Juego bonito'); }
  // Los 10 quedan para lo excepcional: arriba de 8 cuesta cada vez más.
  if (score > 8) score = 8 + (score - 8) * 0.45;
  const value = Math.round(clamp(score, 0, 10) * 10) / 10;
  const out = { score: value, level: qualityLevel(value), reasons };
  cache.set(match, { result: match.result, value: out });
  return out;
}

const decimal = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const qualityText = (score) => decimal.format(score);

// Ranking de partidos: los mejores (o peores) de un conjunto de entradas del historial.
export function rankMatches(state, entries, { limit = 20, worst = false } = {}) {
  return entries.map((entry) => ({ ...entry, quality: matchQuality(state, entry.match) }))
    .filter((row) => row.quality)
    .sort((a, b) => (worst ? a.quality.score - b.quality.score : b.quality.score - a.quality.score) || (b.seq ?? 0) - (a.seq ?? 0))
    .slice(0, limit);
}
