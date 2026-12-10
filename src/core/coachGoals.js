import { expectedScore } from './elo.js';
import { seasonTies } from './compQueries.js';

// ---------- Objetivos de copa para los DT ----------
// En una liga el objetivo es un puesto ("Top 4"). En una copa no hay puestos: el objetivo es hasta dónde
// llegar. Se cuenta en "pasos": pasar la fase de grupos (si hay) y cada ronda ganada. Salir campeón son
// todos los pasos. La directiva pide más pasos cuanto más fuerte es el club comparado con el resto.

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export const isCup = (season) => season?.structure?.kind === 'knockout';

function shape(season) {
  const groups = season.structure.groups?.length ? 1 : 0;
  const rounds = season.structure.rounds ?? [];
  return { groups, rounds, total: groups + rounds.length };
}

// Cuántos pasos le pide la directiva al DT.
export function cupGoal(state, season, teamId) {
  const { total } = shape(season);
  if (!total) return 1;
  const team = state.teams.get(teamId);
  const others = season.participantIds.filter((id) => id !== teamId).map((id) => state.teams.get(id)?.elo ?? 500);
  const avg = others.length ? others.reduce((a, b) => a + b, 0) / others.length : team.elo;
  // Probabilidad de superar cada paso contra un rival promedio: los pasos que espera dar con 50 % de chance.
  const p = clamp(expectedScore(team?.elo ?? 500, avg), 0.05, 0.95);
  return clamp(Math.round(Math.log(0.5) / Math.log(p)), 1, total);
}

// Pasos que ya dio el equipo y si sigue en carrera.
export function cupReached(state, season, teamId) {
  const { groups, rounds, total } = shape(season);
  const ties = seasonTies(state, season.id).filter((t) => !t.third); // el tercer puesto no es un paso hacia el título
  const inRound = (r) => ties.some((t) => t.round === r && (t.a === teamId || t.b === teamId));
  const qualified = groups ? inRound(0) : true;
  const wins = ties.filter((t) => t.winnerId === teamId).length;
  const lost = ties.some((t) => t.winnerId && t.winnerId !== teamId && (t.a === teamId || t.b === teamId));
  const groupsDone = !groups || !!season.finalGroupOrder;
  const steps = (groups && qualified ? 1 : 0) + wins;
  const out = (groups && groupsDone && !qualified) || lost;
  return { steps, out, champion: steps >= total && total > 0, alive: !out && season.status !== 'finished' && steps < total };
}

const articled = (name) => (name === 'Final' ? 'la final' : name.charAt(0).toLowerCase() + name.slice(1));

// "Pasar la fase de grupos", "Llegar a semifinales", "Salir campeón".
export function cupGoalText(season, k) {
  const { groups, rounds, total } = shape(season);
  if (k >= total) return 'Salir campeón';
  if (groups && k === 1) return 'Pasar la fase de grupos';
  const wins = k - groups;
  return wins <= 0 ? 'Jugar la copa' : `Llegar a ${articled(rounds[wins]?.name ?? 'la siguiente ronda')}`;
}

// "Campeón", "Final", "Semifinales", "Fase de grupos".
export function cupReachedText(season, reached) {
  const { groups, rounds, total } = shape(season);
  if (reached.steps >= total) return 'Campeón';
  if (groups && reached.steps === 0) return 'Fase de grupos';
  return rounds[reached.steps - groups]?.name ?? 'Primera ronda';
}

// Para la evaluación del DT después de cada partido de copa: entre −0,7 y +0,5.
export function cupGap(state, season, teamId, goal, tie) {
  if (!tie?.winnerId) return 0;
  if (tie.winnerId === teamId) return 0.5;
  return cupReached(state, season, teamId).steps >= goal ? -0.1 : -0.7;
}
