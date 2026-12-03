import { availablePlayers, makeSide, playPeriod, shootout, BALANCE_WEIGHTS, matchBalance } from './simulation.js';
import { expectedScore } from './elo.js';
import { HOME_ADVANTAGE_ELO } from './constants.js';
import { createRng } from './prng.js';
import { DomainError } from './errors.js';
import { getTeam } from './teams.js';

// ---------- Amistosos ----------
// Un partido suelto entre dos clubes. No cuenta para nada: ni ELO, ni estadísticas, ni hinchas, ni DT, ni lesiones.
// Se guarda un resumen (resultado, goles y algunas estadísticas) en state.meta.friendlies (los últimos 60).

export const FRIENDLY_RULES = {
  draw: 'Puede terminar empatado',
  pens: 'Penales si empatan',
  extra: 'Prórroga (puede terminar empatado)',
  extra_pens: 'Prórroga y penales',
  golden: 'Gol de oro (y penales si nadie convierte)',
};
const KEEP = 60;
const GOALS = new Set(['goal', 'penaltyGoal']);

export const friendliesOf = (state) => state.meta.friendlies ?? [];

export function playFriendly(state, { homeId, awayId, rule = 'extra_pens', neutral = false } = {}) {
  const home = getTeam(state, homeId), away = getTeam(state, awayId);
  if (home.id === away.id) throw new DomainError('Elegí dos clubes distintos.', 'SAME_TEAM');
  if (home.archived || away.archived) throw new DomainError('Los clubes archivados no juegan amistosos.', 'ARCHIVED');
  if (!FRIENDLY_RULES[rule]) throw new DomainError('Elegí cómo se desempata.', 'BAD_RULE');
  availablePlayers(state, home.id);
  availablePlayers(state, away.id);
  const n = (state.meta.friendlyCount ?? 0) + 1;
  const rng = createRng([state.meta.seed, 'amistoso', n, home.id, away.id].join('|'));
  const sides = [makeSide(state, home.id, rng), makeSide(state, away.id, rng)];
  const balance = BALANCE_WEIGHTS[matchBalance(state)];
  const weights = balance ?? { form: 1, luck: 1 };
  const homeEdge = neutral ? 0 : HOME_ADVANTAGE_ELO;
  const strength = balance
    ? 0.5 + (balance.home && !neutral ? expectedScore(HOME_ADVANTAGE_ELO, 0) - 0.5 : 0) + balance.elo * (expectedScore(sides[0].eloBefore, sides[1].eloBefore) - 0.5)
    : expectedScore(homeEdge, 0) + 0.005 * Math.tanh(((sides[0].eloBefore - sides[1].eloBefore) / 1000) ** 3);
  const events = [];
  playPeriod(rng, sides, strength, events, 1, 90, weights);
  const tied = () => sides[0].stats.goals === sides[1].stats.goals;
  let extraTime = false, golden = null, minutes = 90, pens = null;
  if (tied() && (rule === 'extra' || rule === 'extra_pens')) { extraTime = true; minutes = 120; playPeriod(rng, sides, strength, events, 91, 30, weights); }
  if (tied() && rule === 'golden') {
    extraTime = true;
    for (let m = 91; m <= 120; m++) {
      playPeriod(rng, sides, strength, events, m, 1, weights);
      minutes = m;
      if (!tied()) { golden = m; break; }
    }
  }
  if (tied() && (rule === 'pens' || rule === 'extra_pens' || rule === 'golden')) pens = shootout(rng, sides, events, minutes, weights);
  const names = new Map(sides.flatMap((s) => s.players.map((p) => [p.id, p.name])));
  const friendly = {
    id: 'f' + n, n, seq: state.meta.seq, homeId: home.id, awayId: away.id, rule, neutral,
    result: { home: sides[0].stats.goals, away: sides[1].stats.goals, extraTime, pens, golden },
    goals: events.filter((e) => GOALS.has(e.type) && !e.kick).map((e) => ({ m: e.minute, t: e.teamId === home.id ? 0 : 1, name: names.get(e.playerId) ?? '', pen: e.type === 'penaltyGoal' || undefined })),
    reds: events.filter((e) => e.type === 'red' || e.type === 'secondYellow').map((e) => ({ m: e.minute, t: e.teamId === home.id ? 0 : 1, name: names.get(e.playerId) ?? '' })),
    stats: sides.map((s) => ({ shots: s.stats.shots, onTarget: s.stats.onTarget })),
    coaches: sides.map((s) => s.coach?.name ?? null),
  };
  state.meta.friendlyCount = n;
  state.meta.friendlies = [friendly, ...friendliesOf(state)].slice(0, KEEP);
  state.touchMeta();
  return friendly;
}

export function deleteFriendly(state, id) {
  state.meta.friendlies = friendliesOf(state).filter((f) => f.id !== id);
  state.touchMeta();
}
