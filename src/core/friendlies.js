import { availablePlayers, makeSide, playPeriod, shootout, BALANCE_WEIGHTS, matchBalance } from './simulation.js';
import { expectedScore, teamEloDelta, adjustElo } from './elo.js';
import { HOME_ADVANTAGE_ELO } from './constants.js';
import { createRng } from './prng.js';
import { DomainError } from './errors.js';
import { getTeam } from './teams.js';
import { rivalryType } from './rivalries.js';

// ---------- Amistosos ----------
// Un partido suelto entre dos clubes. Mueve el ELO de los clubes (a mitad de peso que un partido oficial, como en el
// fútbol de verdad), pero no las estadísticas, los hinchas, los DT ni las lesiones.
// Se guarda un resumen (resultado, goles, algunas estadísticas y el ELO que movió) en state.meta.friendlies (los últimos 60).
// playFriendly devuelve además un partido armado al vuelo (no se guarda) para verlo en la transmisión.

export const FRIENDLY_RULES = {
  draw: 'Puede terminar empatado',
  pens: 'Penales si empatan',
  extra: 'Prórroga (puede terminar empatado)',
  extra_pens: 'Prórroga y penales',
  golden: 'Gol de oro (y penales si nadie convierte)',
};
const KEEP = 60;
export const FRIENDLY_ELO_WEIGHT = 0.5;
const GOALS = new Set(['goal', 'penaltyGoal']);

export const friendliesOf = (state) => state.meta.friendlies ?? [];

// Valida antes de jugar (también lo usa el formulario, para avisar sin cerrar).
export function checkFriendly(state, { homeId, awayId, rule = 'extra_pens' } = {}) {
  const home = getTeam(state, homeId), away = getTeam(state, awayId);
  if (home.id === away.id) throw new DomainError('Elegí dos clubes distintos.', 'SAME_TEAM');
  if (home.archived || away.archived) throw new DomainError('Los clubes archivados no juegan amistosos.', 'ARCHIVED');
  if (!FRIENDLY_RULES[rule]) throw new DomainError('Elegí cómo se desempata.', 'BAD_RULE');
  availablePlayers(state, home.id);
  availablePlayers(state, away.id);
  return [home, away];
}

// Dos clubes al azar entre los que pueden jugar (no archivados y con arquero y jugador de campo).
// rand: función que da un número entre 0 y 1 (por defecto Math.random: es un sorteo para divertirse, no parte de la simulación).
export function randomFriendlyPair(state, rand = Math.random) {
  const able = [...state.teams.values()].filter((t) => {
    if (t.archived) return false;
    try { availablePlayers(state, t.id); return true; } catch { return false; }
  });
  if (able.length < 2) throw new DomainError('Hacen falta al menos dos clubes con arquero y jugador de campo.', 'NOT_ENOUGH_TEAMS');
  const i = Math.floor(rand() * able.length);
  let j = Math.floor(rand() * (able.length - 1));
  if (j >= i) j++;
  return { homeId: able[i].id, awayId: able[j].id };
}

export function playFriendly(state, { homeId, awayId, rule = 'extra_pens', neutral = false } = {}) {
  const [home, away] = checkFriendly(state, { homeId, awayId, rule });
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
  // ELO de los clubes: la cuenta de siempre (los penales no cuentan, como en los partidos oficiales), a mitad de peso.
  const base = teamEloDelta({ eloHome: sides[0].eloBefore, eloAway: sides[1].eloBefore, goalsHome: sides[0].stats.goals, goalsAway: sides[1].stats.goals, neutral });
  const elo = [base.home, base.away].map((d) => Math.round(d * FRIENDLY_ELO_WEIGHT * 100) / 100);
  sides.forEach((side, i) => { side.eloAfter = adjustElo(state, 'team', side.teamId, elo[i]); });
  const friendly = {
    id: 'f' + n, n, seq: state.meta.seq, homeId: home.id, awayId: away.id, rule, neutral,
    result: { home: sides[0].stats.goals, away: sides[1].stats.goals, extraTime, pens, golden },
    goals: events.filter((e) => GOALS.has(e.type) && !e.kick).map((e) => ({ m: e.minute, t: e.teamId === home.id ? 0 : 1, name: names.get(e.playerId) ?? '', pen: e.type === 'penaltyGoal' || undefined })),
    reds: events.filter((e) => e.type === 'red' || e.type === 'secondYellow').map((e) => ({ m: e.minute, t: e.teamId === home.id ? 0 : 1, name: names.get(e.playerId) ?? '' })),
    stats: sides.map((s) => ({ shots: s.stats.shots, onTarget: s.stats.onTarget })),
    coaches: sides.map((s) => s.coach?.name ?? null),
    elo,
  };
  state.meta.friendlyCount = n;
  state.meta.friendlies = [friendly, ...friendliesOf(state)].slice(0, KEEP);
  state.touchMeta();
  // Partido de mentira (no se guarda) con lo que necesita la transmisión.
  const match = {
    id: friendly.id, friendly: true, homeId: home.id, awayId: away.id, neutral,
    result: { home: friendly.result.home, away: friendly.result.away, extraTime, pens },
    report: { events, minutes, rivalry: { type: rivalryType(state, home.id, away.id) }, sides: sides.map((s) => ({ teamId: s.teamId, name: s.name ?? state.teams.get(s.teamId)?.name, eloBefore: s.eloBefore, eloAfter: s.eloAfter, players: s.players.map((p) => ({ id: p.id, name: p.name, role: p.role })) })) },
  };
  Object.defineProperty(friendly, 'match', { value: match, enumerable: false });
  return friendly;
}

export function deleteFriendly(state, id) {
  state.meta.friendlies = friendliesOf(state).filter((f) => f.id !== id);
  state.touchMeta();
}
