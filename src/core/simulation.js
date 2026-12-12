import { canUseSuperAyudin, aidWeight } from './ayudin.js';
import { stadiumCapacity } from './clubTraits.js';
import { supporters, evolveFans, playerMedia, prestigeOf, relativeMedia, middleMedia } from './prestige.js';
import { coachSnapshot, fillVacancies, tacticalEdge } from './coaches.js';
import { rivalryType, derbyDelta } from './rivalries.js';
import { DEFAULT_ELO, GOALKEEPER, HOME_ADVANTAGE_ELO, isPlayerRole } from './constants.js';
import { adjustElo, expectedScore, playerEloDelta, soloEloDelta, teamEloDelta } from './elo.js';
import { DomainError } from './errors.js';
import { currentMatchday, seasonMatches, seasonStandings } from './compQueries.js';
import { getSeason, knockoutDecision, recordMatchResult } from './seasons.js';
import { calendarAfterMatch } from './calendar.js';
import { membersOf } from './selectors.js';
import { createRng } from './prng.js';
import { formFactor, cardFactor, isMufa, isTalisman, bigMatch, lifeOf, isInjured, rollInjuries, agedEloChange, fieldAge } from './lives.js';
import { teamFanLevel, crowdEdge } from './fans.js';
import { coachTrait, coachLifeOf } from './coachLife.js';
import { philosophyOf, chooseStyle, styleDuel, styleTune, RPS_EDGE, isProdigy, prodigyStyle } from './coachStyle.js';

export const COACH_STABILITY = { steady: 'Alta', normal: 'Normal', volatile: 'Baja', off: 'Desactivadas' };

// ---------- Cuánto pesa el nivel en los partidos ----------
// Un solo ajuste gobierna todo lo que no es suerte: ELO de equipos y jugadores, DT, ánimo, edad, rasgos y localía.
// "Poco" es la fórmula original (los universos anteriores siguen dando exactamente los mismos resultados).
// elo: peso de la diferencia de ELO entre equipos · form: peso de lo individual (ánimo, edad, rasgos, DT) · home: localía.
export const MATCH_BALANCE = { demasiado: 'Demasiado', mucho: 'Mucho', normal: 'Normal', poco: 'Poco', aleatorio: '100 % aleatorio' };
export const BALANCE_WEIGHTS = {
  aleatorio: { elo: 0, form: 0, luck: 0, home: false },
  poco: null,
  normal: { elo: 0.16, form: 1, luck: 1, home: true },
  mucho: { elo: 0.28, form: 1.25, luck: 1.25, home: true },
  demasiado: { elo: 0.44, form: 1.5, luck: 1.5, home: true },
};
const LEGACY = { form: 1, luck: 1 };
export const matchBalance = (state) => (MATCH_BALANCE[state.meta.config.matchBalance] ? state.meta.config.matchBalance : 'poco');

const between = (rng, min, max) => min + rng.int(max - min + 1);
const choose = (rng, list) => list[rng.int(list.length)];
const round2 = (n) => Math.round(n * 100) / 100;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
// Cada punto de media por encima (o debajo) del jugador inicial suma (o resta) 0,03 a la nota, hasta ±1,5.
export const MEDIA_RATING_WEIGHT = 0.03;
export const MEDIA_RATING_CAP = 1.5;
// Las diferencias habituales apenas influyen en la suerte del partido.
const luckBias = (elo, rivalElo) => Math.tanh(((elo - rivalElo) / 1000) ** 3);

export function availablePlayers(state, teamId) {
  const players = membersOf(state, teamId).filter((p) => !p.archived && isPlayerRole(p.role));
  if (state.teams.get(teamId)?.soloPlayerId && players.length===1 && players[0].id===state.teams.get(teamId).soloPlayerId) return players;
  if (!players.some((p) => p.role === GOALKEEPER) || !players.some((p) => p.role !== GOALKEEPER)) {
    throw new DomainError(`${state.teams.get(teamId).name} necesita un arquero y un jugador de campo para jugar.`, 'TEAM_INCOMPLETE');
  }
  // Los lesionados no juegan. Si sin ellos no queda arquero o jugador de campo, juega infiltrado el que haga falta.
  const healthy = players.filter((p) => !isInjured(p));
  if (!healthy.some((p) => p.role === GOALKEEPER)) healthy.push(players.find((p) => p.role === GOALKEEPER));
  if (!healthy.some((p) => p.role !== GOALKEEPER)) healthy.push(players.find((p) => p.role !== GOALKEEPER));
  return healthy;
}

// ctx: { home (true/false/undefined si es neutral), opponentId } para los rasgos que miran la localía o al rival.
export function makeSide(state, teamId, rng, big = false, must = [], ctx = {}) {
  const team = state.teams.get(teamId);
  const shuffled = rng.shuffle(availablePlayers(state, teamId));
  // Los que tienen que jugar sí o sí (goleadores cargados a mano) van primero en la lista.
  const roster = [...shuffled.filter((p) => must.includes(p.id)), ...shuffled.filter((p) => !must.includes(p.id))];
  const starters = team.soloPlayerId ? roster : [roster.find((p) => p.role === GOALKEEPER), ...roster.filter((p) => p.role !== GOALKEEPER).slice(0, 10)];
  return {
    teamId, name: team.name, ayudin: team.ayudin === true,
    superAyudin: Boolean(team.ayudin && team.superAyudin && canUseSuperAyudin(state, teamId)), eloBefore: team.elo ?? DEFAULT_ELO,
    coach: coachSnapshot(state, teamId),
    stats: { goals: 0, possession: 0, shots: 0, onTarget: 0, xg: 0, fouls: 0, corners: 0, saves: 0 },
    mufas: starters.filter(isMufa).length - starters.filter(isTalisman).length,
    players: starters.map((p) => ({
      id: p.id, name: p.name, role: p.role, eloBefore: p.elo ?? DEFAULT_ELO,
      // Ánimo, edad y rasgos: un efecto mínimo sobre el rendimiento.
      form: formFactor(state, p, { big, ...ctx }), cards: cardFactor(p), moodBefore: lifeOf(state, p).mood,
      ...playerFlags(p),
      goals: 0, assists: 0, shots: 0, onTarget: 0, xg: 0, saves: 0, facedOnTarget: 0, tackles: 0, fouls: 0, yellows: 0, red: null, sentOffAt: null,
    })),
  };
}

// Rasgos que actúan dentro del partido: Penalero (pen), De otro planeta (floor: nota mínima) y Pulpo (wall: arquero pared).
function playerFlags(p) {
  const t = p.life?.traits ?? [];
  const out = {};
  if (t.includes('penalero')) out.pen = true;
  if (t.includes('otroPlaneta')) out.floor = 7;
  if (t.includes('pulpo') && p.role === GOALKEEPER) out.wall = 0.7;
  // Imán de rebotes y Fantasma: sus remates valen más.
  if (t.includes('fantasma')) out.sharp = 1.4;
  else if (t.includes('imanRebotes')) out.sharp = 1.25;
  if (t.includes('pegador')) out.hard = true;
  return out;
}

// Rasgos del DT que tocan a los jugadores (Tirano: los suyos rinden más; Brujo: los rivales rinden menos)
// y al ritmo del partido (Amarrete: menos goles; Kamikaze: más). pace multiplica las llegadas de los dos equipos.
function coachSideEffects(state, sides) {
  const coaches = sides.map((side) => side.coach?.id && state.persons.get(side.coach.id));
  sides.forEach((side, i) => {
    const c = coaches[i];
    if (!c) return;
    if (coachTrait(state, c, 'tirano')) for (const p of side.players) p.form = round2(p.form + 0.3);
    if (coachTrait(state, c, 'brujo')) for (const p of sides[1 - i].players) p.form = round2(p.form - 0.5);
    if (coachTrait(state, c, 'amarrete')) side.pace = (side.pace ?? 1) * 0.8;
    if (coachTrait(state, c, 'kamikaze')) side.pace = (side.pace ?? 1) * 1.25;
  });
  // Pegador: los rivales le tienen miedo (hasta tres pegadores cuentan).
  sides.forEach((side, i) => {
    const hard = Math.min(3, side.players.filter((p) => p.hard).length);
    if (hard) for (const p of sides[1 - i].players) p.form = round2(p.form - 0.15 * hard);
  });
}

const onPitch = (side) => side.players.filter((p) => p.sentOffAt === null);
const averageForm = (side) => side.players.reduce((sum, p) => sum + p.form, 0) / Math.max(1, side.players.length);
function fieldPlayer(rng, players) {
  const field = players.filter((p) => p.role !== GOALKEEPER);
  return choose(rng, field.length ? field : players);
}

export const CARD_RATES = { yellow: 0.10, red: 0.0011, booked: 0.4 };

export function playPeriod(rng, sides, strength, events, first, duration, weights = LEGACY) {
  for (let minute = first; minute < first + duration; minute++) {
    for (let i = 0; i < sides.length; i++) {
      const side = sides[i];
      const opponent = sides[1 - i];
      const players = onPitch(side);
      const rivals = onPitch(opponent);
      if (rng.next() < 0.13 * (side.tune?.fouls ?? 1)) {
        const player = fieldPlayer(rng, players);
        player.fouls++;
        side.stats.fouls++;
        // Tarjetas (V0.24): ~2,5 amarillas y menos de 0,1 rojas por partido. El amonestado se cuida (la segunda cuesta más)
        // y el jugador único, que juega por todo un equipo, ve muchas menos.
        const strict = (side.tune?.cards ?? 1) * player.cards * (players.length > 1 ? 1 : 0.35);
        if (players.length > 1 && rng.next() < CARD_RATES.red * strict) {
          player.red = 'direct';
          player.sentOffAt = minute;
          events.push({ minute, type: 'red', teamId: side.teamId, playerId: player.id });
        } else if ((player.yellows === 0 || players.length > 1) && rng.next() < CARD_RATES.yellow * strict * (player.yellows ? CARD_RATES.booked : 1)) {
          player.yellows++;
          events.push({ minute, type: 'yellow', teamId: side.teamId, playerId: player.id });
          if (player.yellows === 2) {
            player.red = 'secondYellow';
            player.sentOffAt = minute;
            events.push({ minute, type: 'secondYellow', teamId: side.teamId, playerId: player.id });
          }
        }
      }
      const deficit = side.players.length - onPitch(side).length - (opponent.players.length - rivals.length);
      const edge = (i === 0 ? strength - 0.5 : 0.5 - strength) - 0.12 * deficit;
      // Sin ajustes de estilo, la fórmula de siempre; con estilos, las llegadas se estiran o se achican.
      let chance = side.tune ? clamp((0.129 + edge * 0.20) * side.tune.att * opponent.tune.conc, 0.04, 0.3) : clamp(0.129 + edge * 0.20, 0.05, 0.25);
      if (side.pace || opponent.pace) chance *= (side.pace ?? 1) * (opponent.pace ?? 1);
      if (rng.next() >= chance) continue;
      const active = onPitch(side);
      const forwards = active.filter((p) => p.role === 'delantero');
      const shooter = forwards.length && rng.next() < 0.55 ? choose(rng, forwards) : fieldPlayer(rng, active);
      const penalty = rng.next() < 0.011;
      const keeper = rivals.find((p) => p.role === GOALKEEPER) ?? rivals[0];
      const baseXg = penalty ? (shooter.pen ? 0.95 : 0.76) : 0.025 + rng.next() ** 2 * 0.23;
      const xg = baseXg * (1 + 0.003 * weights.luck * luckBias(shooter.eloBefore, keeper.eloBefore)) * (1 + 0.04 * weights.form * shooter.form) * (keeper.wall ?? 1) * (shooter.sharp ?? 1);
      const outcome = rng.next();
      const goal = outcome < xg;
      const onTarget = goal || outcome < (penalty ? 0.92 : 0.34);
      shooter.shots++;
      shooter.xg += xg;
      side.stats.shots++;
      if (onTarget) {
        side.stats.onTarget++;
        shooter.onTarget++;
        keeper.facedOnTarget++;
      }
      if (goal) {
        const eligible = active.filter((p) => p.id !== shooter.id && p.role !== GOALKEEPER);
        const assister = !penalty && eligible.length && rng.next() < 0.77 ? choose(rng, eligible) : null;
        shooter.goals++;
        side.stats.goals++;
        if (assister) assister.assists++;
        events.push({ minute, type: penalty ? 'penaltyGoal' : 'goal', teamId: side.teamId, playerId: shooter.id, assistId: assister?.id ?? null });
      } else {
        if (penalty) events.push({ minute, type: 'penaltyMiss', teamId: side.teamId, playerId: shooter.id, saved: onTarget, ...(onTarget ? { keeperId: keeper.id } : {}) });
        if (onTarget) {
          keeper.saves++;
          opponent.stats.saves++;
        } else if (!penalty && rng.next() < 0.40) side.stats.corners++;
        if (!penalty && rng.next() < 0.45) {
          const defenders = rivals.filter((p) => p.role === 'defensor');
          (defenders.length ? choose(rng, defenders) : fieldPlayer(rng, rivals)).tackles++;
        }
      }
    }
  }
}

export function shootout(rng, sides, events, minute, weights = LEGACY) {
  const kickers = sides.map((side) => rng.shuffle(onPitch(side)));
  const scores = [0, 0];
  for (let round = 1; ; round++) {
    for (let i = 0; i < sides.length; i++) {
      const player = kickers[i][(round - 1) % kickers[i].length];
      const opponents = kickers[1 - i];
      const keeper = opponents.find((p) => p.role === GOALKEEPER) ?? opponents[0];
      const scored = rng.next() < (player.pen ? 0.95 : 0.75) * (keeper.wall ? 0.85 : 1) * (1 + 0.003 * weights.luck * luckBias(player.eloBefore, keeper.eloBefore))
        + 0.003 * (aidWeight(sides[i]) - aidWeight(sides[1 - i]));
      if (scored) scores[i]++;
      events.push({ minute, type: scored ? 'shootoutGoal' : 'shootoutMiss', teamId: sides[i].teamId, playerId: player.id, kick: round });
      if (round <= 5 && (scores[0] > scores[1] + 5 - round + (i === 0 ? 1 : 0) || scores[1] > scores[0] + 5 - round)) {
        return { home: scores[0], away: scores[1] };
      }
    }
    if (round >= 5 && scores[0] !== scores[1]) return { home: scores[0], away: scores[1] };
  }
}

// Rasgos del DT (solo con el ajuste de nivel nuevo): el Estratega le saca un 30 % más a su táctica
// y el Copero se agranda en los mano a mano.
function traitEdge(state, match, side, rival) {
  const person = side.coach?.id && state.persons.get(side.coach.id);
  if (!person) return 0;
  let edge = 0;
  if (coachTrait(state, person, 'estratega')) edge += 0.3 * tacticalEdge(side.coach, side.eloBefore);
  const knockout = match.tieId || (match.stage && match.stage !== 'league' && match.stage !== 'group');
  if (coachTrait(state, person, 'copero') && knockout) edge += 0.008;
  if (coachTrait(state, person, 'reyCopas') && knockout) edge += 0.025;
  // Libretero: rinde más de favorito y menos de punto.
  if (coachTrait(state, person, 'libretero') && rival) { const gap = side.eloBefore - rival.eloBefore; edge += gap > 40 ? 0.01 : gap < -40 ? -0.008 : 0; }
  const life = coachLifeOf(state, person);
  // Zorro viejo: desde los 45, cada año suma un poquito.
  if (life.traits.includes('zorroViejo')) edge += clamp((life.age - 45) * 0.0008, 0, 0.016);
  // Bombero: sus primeros partidos en un club nuevo.
  if (life.traits.includes('bombero') && (life.club?.teamId !== side.teamId || life.club.games < 6)) edge += 0.015;
  // Milagrero: después de tres derrotas seguidas saca un conejo de la galera.
  if (life.traits.includes('milagrero') && (life.lossStreak ?? 0) >= 3) edge += 0.025;
  return edge;
}

// Cada DT elige su estilo según su filosofía. Los ajustes solo valen con Normal, Mucho o Demasiado;
// en Poco y en 100 % aleatorio el estilo se elige igual (para mostrarlo) pero no cambia nada.
const STYLE_WEIGHT = { normal: 1, mucho: 1.15, demasiado: 1.3 };
function applyStyles(state, match, sides, balance) {
  const people = sides.map((side) => side.coach?.id && state.persons.get(side.coach.id));
  sides.forEach((side, i) => {
    const person = people[i];
    if (!person) return;
    side.philo = philosophyOf(state, person);
    side.style = chooseStyle(state, match, person, side.eloBefore, sides[1 - i].eloBefore, i === 0 && !match.neutral ? HOME_ADVANTAGE_ELO : 0);
  });
  // El prodigio lee el planteo que el rival iba a usar (si los dos son prodigios, cada uno lee la idea original del otro).
  const natural = sides.map((s) => s.style);
  sides.forEach((side, i) => {
    if (!people[i] || !isProdigy(people[i])) return;
    const read = prodigyStyle(state, match, people[i], natural[1 - i]);
    if (read) side.style = read;
  });
  const k = balance && balance.elo > 0 ? STYLE_WEIGHT[matchBalance(state)] ?? 1 : 0;
  if (k && sides.some((s) => s.style)) sides.forEach((side, i) => { side.tune = styleTune(side.style, side.philo, sides[1 - i].style, k); });
  const duel = styleDuel(sides[0].style, sides[1].style);
  const winner = duel > 0 ? people[0] : duel < 0 ? people[1] : null;
  return duel * (winner && coachTrait(state, winner, 'estratega') ? 1.3 : 1);
}

const COACH_EXTRA = 0.3;

// ---------- Resultado cargado a mano ----------
// forced = { home, away, pens?: { home, away }, scorers?: { home: [id|null…], away: [id|null…] } }
// El partido se juega igual que uno simulado (tarjetas, tiros, notas, ELO), pero los goles se acomodan
// al resultado que cargó el usuario y, si los eligió, a sus goleadores.
export const MAX_MANUAL_GOALS = 30;
export const manualResults = (state) => state.meta.config.manualResults === true;
function checkForced(forced) {
  const goals = (n) => Number.isInteger(n) && n >= 0 && n <= MAX_MANUAL_GOALS;
  if (!goals(forced.home) || !goals(forced.away)) throw new DomainError(`Los goles tienen que ser números enteros entre 0 y ${MAX_MANUAL_GOALS}.`, 'BAD_RESULT');
  if (forced.pens && (!goals(forced.pens.home) || !goals(forced.pens.away) || forced.pens.home === forced.pens.away))
    throw new DomainError('En los penales tiene que haber un ganador.', 'BAD_RESULT');
}
// ¿Este resultado deja el cruce empatado y hay que ir a penales? Sirve para pedir los penales al cargar.
export function manualNeedsPens(state, matchId, home, away) {
  const match = state.matches.get(matchId);
  const season = match && getSeason(state, match.seasonId);
  const decision = season && knockoutDecision(state, season, match);
  return !!decision && decision.rule !== 'none' && decision.margin + home === away;
}
const isGoalOf = (side) => (e) => (e.type === 'goal' || e.type === 'penaltyGoal') && e.teamId === side.teamId;
const keeperOf = (side) => side.players.find((p) => p.role === GOALKEEPER) ?? side.players[0];
function forceGoals(rng, side, opponent, target, events, maxMinute, scorers) {
  const player = (id) => side.players.find((p) => p.id === id);
  const named = (scorers ?? []).slice(0, target).map((id) => (id && player(id)) || null);
  const remove = (e) => {
    events.splice(events.indexOf(e), 1);
    const shooter = player(e.playerId), keeper = keeperOf(opponent);
    shooter.goals--; side.stats.goals--;
    if (e.assistId) player(e.assistId).assists--;
    keeper.saves++; opponent.stats.saves++;
    if (e.type === 'penaltyGoal') events.push({ minute: e.minute, type: 'penaltyMiss', teamId: side.teamId, playerId: e.playerId, saved: true, keeperId: keeper.id });
  };
  // Fuera los goles después del tiempo pedido y, si hay goleadores elegidos, todos (se vuelven a hacer con ellos).
  for (const e of events.filter((e) => isGoalOf(side)(e) && (e.minute > maxMinute || named.some(Boolean)))) remove(e);
  while (side.stats.goals > target) remove(choose(rng, events.filter(isGoalOf(side))));
  let next = 0;
  while (side.stats.goals < target) {
    const wanted = named[next++] ?? null;
    const field = side.players.filter((p) => p.role !== GOALKEEPER && (p.sentOffAt ?? 99) > 1);
    const forwards = field.filter((p) => p.role === 'delantero');
    const shooter = wanted ?? (forwards.length && rng.next() < 0.55 ? choose(rng, forwards) : choose(rng, field.length ? field : side.players));
    const minute = 1 + rng.int(Math.max(1, Math.min(maxMinute, (shooter.sentOffAt ?? 999) - 1)));
    const mates = side.players.filter((p) => p !== shooter && p.role !== GOALKEEPER && (p.sentOffAt ?? 999) > minute);
    const assister = mates.length && rng.next() < 0.7 ? choose(rng, mates) : null;
    shooter.shots++; shooter.onTarget++; shooter.xg += 0.25; shooter.goals++;
    side.stats.shots++; side.stats.onTarget++; side.stats.goals++;
    keeperOf(opponent).facedOnTarget++;
    if (assister) assister.assists++;
    events.push({ minute, type: 'goal', teamId: side.teamId, playerId: shooter.id, assistId: assister?.id ?? null });
  }
  events.sort((a, b) => a.minute - b.minute);
}
function forcedShootout(rng, sides, events, minute, pens) {
  const scores = [pens.home, pens.away];
  const rounds = Math.max(5, ...scores);
  const kicks = scores.map((goals) => rng.shuffle(Array.from({ length: rounds }, (_, i) => i < goals)));
  const takers = sides.map((side) => rng.shuffle(onPitch(side)));
  for (let round = 1; round <= rounds; round++) {
    sides.forEach((side, i) => {
      const scored = kicks[i][round - 1];
      events.push({ minute, type: scored ? 'shootoutGoal' : 'shootoutMiss', teamId: side.teamId, playerId: takers[i][(round - 1) % takers[i].length].id, kick: round });
    });
  }
  return { home: pens.home, away: pens.away };
}

export function simulateMatch(state, matchId, { forced = null } = {}) {
  const match = state.matches.get(matchId);
  if (!match) throw new DomainError('El partido no existe.', 'MATCH_NOT_FOUND');
  if (match.result) throw new DomainError('Este partido ya tiene resultado.', 'MATCH_DONE');
  const season = getSeason(state, match.seasonId);
  if (season.status !== 'active' || match.matchday !== currentMatchday(state, season)) {
    throw new DomainError('Solo se pueden simular partidos de la fecha actual.', 'MATCH_NOT_CURRENT');
  }
  const rng = createRng([state.meta.seed, season.id, season.drawNonce, match.stage, match.matchday, match.homeId, match.awayId].join('|'));
  availablePlayers(state, match.homeId);
  availablePlayers(state, match.awayId);
  fillVacancies(state);
  const big = bigMatch(state, match, season);
  if (forced) checkForced(forced);
  // Para los rasgos: cuánto va de la temporada y si es una final (partido grande que no es clásico).
  const lastDay = Math.max(1, ...seasonMatches(state, season.id).map((m) => m.matchday ?? 1));
  const shared = { progress: (match.matchday ?? 1) / lastDay, final: big && !rivalryType(state, match.homeId, match.awayId) };
  const sides = [makeSide(state, match.homeId, rng, big, forced?.scorers?.home?.filter(Boolean) ?? [], { ...shared, home: match.neutral ? undefined : true, opponentId: match.awayId }),
    makeSide(state, match.awayId, rng, big, forced?.scorers?.away?.filter(Boolean) ?? [], { ...shared, home: match.neutral ? undefined : false, opponentId: match.homeId })];
  const [home, away] = sides;
  coachSideEffects(state, sides);
  const balance = BALANCE_WEIGHTS[matchBalance(state)];
  const weights = balance ?? LEGACY;
  const rps = applyStyles(state, match, sides, balance);
  const individual = tacticalEdge(home.coach, home.eloBefore) - tacticalEdge(away.coach, away.eloBefore)
    + traitEdge(state, match, home, away) - traitEdge(state, match, away, home)
    + 0.006 * (averageForm(home) - averageForm(away)) - 0.003 * (home.mufas - away.mufas);
  const strength = balance
    ? 0.5 + (balance.home && !match.neutral ? expectedScore(HOME_ADVANTAGE_ELO, 0) - 0.5 : 0)
      + 0.012 * (aidWeight(home) - aidWeight(away))
      + balance.elo * (expectedScore(home.eloBefore, away.eloBefore) - 0.5)
      + balance.form * individual
      // Los DT pesan un poco más que antes: +30 % a la diferencia de nivel entre técnicos.
      + balance.form * COACH_EXTRA * (tacticalEdge(home.coach, home.eloBefore) - tacticalEdge(away.coach, away.eloBefore))
      // Piedra, papel o tijera entre los estilos de los DT: un empujoncito al que gana la pulseada
      // (el Estratega le saca un 30 % más). Crece con "Cuánto pesa el nivel"; nada en 100 % aleatorio.
      + (balance.elo > 0 ? RPS_EDGE * balance.form * rps : 0)
      // La tribuna empuja (o pesa) al local. Nada en Poco ni en 100 % aleatorio.
      + (balance.home && !match.neutral ? balance.form * crowdEdge(state.teams.get(match.homeId)) : 0)
    // Fórmula original, en el mismo orden de operaciones para reproducir exactamente los resultados.
    : expectedScore(match.neutral ? 0 : HOME_ADVANTAGE_ELO, 0) + 0.012 * (aidWeight(home) - aidWeight(away))
      + 0.005 * luckBias(home.eloBefore, away.eloBefore)
      + tacticalEdge(home.coach, home.eloBefore) - tacticalEdge(away.coach, away.eloBefore)
      + 0.006 * (averageForm(home) - averageForm(away)) - 0.003 * (home.mufas - away.mufas);
  const events = [];
  playPeriod(rng, sides, strength, events, 1, 90, weights);
  const decision = knockoutDecision(state, season, match);
  if (forced) { // el resultado cargado vale a los 90 (si hay prórroga, termina sin goles)
    forceGoals(rng, home, away, forced.home, events, 90, forced.scorers?.home);
    forceGoals(rng, away, home, forced.away, events, 90, forced.scorers?.away);
  }
  const regular = { home: home.stats.goals, away: away.stats.goals };
  const level = () => decision.margin + home.stats.goals === away.stats.goals;
  const extraTime = decision?.rule === 'extra_pens' && level();
  if (extraTime) playPeriod(rng, sides, strength, events, 91, 30, weights);
  if (extraTime && forced) for (const [side, rival, target] of [[home, away, forced.home], [away, home, forced.away]]) forceGoals(rng, side, rival, target, events, 90, null);
  const minutes = extraTime ? 120 : 90;
  const needsPens = decision && decision.rule !== 'none' && level();
  if (forced && needsPens && !forced.pens) throw new DomainError('El cruce quedó empatado: cargá cómo salieron los penales.', 'BAD_RESULT');
  const pens = needsPens ? (forced ? forcedShootout(rng, sides, events, minutes, forced.pens) : shootout(rng, sides, events, minutes, weights)) : null;
  home.stats.possession = Math.round(clamp(50 + (strength - 0.5) * 32 + between(rng, -9, 9) + (home.tune?.poss ?? 0) - (away.tune?.poss ?? 0), 25, 75));
  away.stats.possession = 100 - home.stats.possession;
  // Ambas defensas se evalúan contra las ocasiones del rival ya contabilizadas.
  for (const side of sides) {
    for (const p of side.players) p.xg = round2(p.xg);
    side.stats.xg = round2(side.players.reduce((total, p) => total + p.xg, 0));
  }
  const federation=prestigeOf(state);
  // La media del jugador inclina su nota: los mejores suelen calificar más alto y los flojos más bajo.
  // Se mide contra la media de un jugador de la mitad de la tabla del universo, que no recibe ni suma ni resta.
  const baseMedia=middleMedia(state, federation);
  const mediaEdge=(p)=>clamp(MEDIA_RATING_WEIGHT*(relativeMedia(state, p.eloBefore, federation)-baseMedia), -MEDIA_RATING_CAP, MEDIA_RATING_CAP);
  for (const [side, opponent] of [[home, away], [away, home]]) {
    const soloId = state.teams.get(side.teamId).soloPlayerId;
    for (const p of side.players) {
      p.minutes = p.sentOffAt ?? minutes;
      const participation = p.minutes / minutes;
      const variation = rng.next() - 0.5;
      if (soloId === p.id) {
        // Un solo jugador concentra todas las ocasiones, los goles y las atajadas.
        // Se premia superar la calidad de las ocasiones a favor y en contra por 90 minutos.
        const attack = p.goals - p.xg;
        const defense = opponent.stats.xg - opponent.stats.goals;
        const performance = (0.74 * attack + 0.48 * defense) * 90 / minutes;
        p.rating = round2(clamp(7.10 + performance + 0.18 * variation - 0.25 * p.yellows, 1, 10));
        continue;
      }
      p.rating = round2(clamp(6 + variation * 2 * participation + 1.1 * p.goals + 0.75 * p.assists
        + 0.22 * p.saves + 0.16 * p.tackles + 0.35 * (participation - 1) - 0.18 * p.yellows - (p.red ? 1.35 : 0) + 0.25 * p.form
        + mediaEdge(p) * participation, 1, 10));
      if (p.floor && p.rating < p.floor) p.rating = p.floor;
    }
  }
  // Semilla separada para mantener la secuencia de resultados y calificaciones.
  const context = createRng([state.meta.seed, season.id, match.matchday, match.homeId, match.awayId, 'contexto'].join('|'));
  const fans=sides.map(side=>supporters(state,state.teams.get(side.teamId)));
  // El humor de la hinchada llena o vacía la cancha.
  const crowd=sides.map(side=>teamFanLevel(state.teams.get(side.teamId)).crowd);
  const venueDraw=match.neutral?(fans[0]*crowd[0]+fans[1]*crowd[1])*0.30:fans[0]*0.48*crowd[0]+fans[1]*0.12*crowd[1];
  // El estadio pone el techo: si no entra más gente, no entra.
  const capacity=match.neutral?null:stadiumCapacity(state,state.teams.get(match.homeId));
  const attendance=Math.min(capacity??Infinity,Math.round(venueDraw*between(context,75,100)/100));
  for (const side of sides) {
    side.stats.distanceKm = round2(side.players.reduce((distance, p) => distance
      + (p.role === GOALKEEPER ? between(context, 4, 6) : between(context, 8, 12)) * p.minutes / 90, 0));
  }
  const result = { home: home.stats.goals, away: away.stats.goals, extraTime, pens };
  const base=teamEloDelta({eloHome:home.eloBefore,eloAway:away.eloBefore,goalsHome:result.home,goalsAway:result.away,neutral:match.neutral});
  const rivalry=derbyDelta(base.home,rivalryType(state,match.homeId,match.awayId),home.eloBefore,away.eloBefore);
  const injuries = rollInjuries(state, match, sides);
  for (const side of sides) { delete side.tune; delete side.pace; for (const p of side.players) { delete p.pen; delete p.floor; delete p.wall; delete p.sharp; delete p.hard; } }
  // Alquimista: sus jugadores suben de nivel el doble de rápido.
  for (const side of sides) { const c = side.coach?.id && state.persons.get(side.coach.id); if (c && coachTrait(state, c, 'alquimista')) Object.defineProperty(side, 'alchemist', { value: true, enumerable: false }); }
  recordMatchResult(state,match.id,result,{events,sides,minutes,regular,attendance,coachDepartures:[],rivalry,injuries,...(forced?{manual:true}:{})});
  calendarAfterMatch(state,match.seasonId);
  const deltas={home:rivalry.delta,away:-rivalry.delta};
  for (const [side, opponent, delta] of [[home, away, deltas.home], [away, home, deltas.away]]) {
    side.eloAfter = adjustElo(state, 'team', side.teamId, delta);
    evolveFans(state,state.teams.get(side.teamId));
    const average = opponent.players.reduce((sum, p) => sum + p.eloBefore, 0) / opponent.players.length;
    for (const p of side.players) {
      const change = state.teams.get(side.teamId).soloPlayerId === p.id
        ? soloEloDelta(p.eloBefore, average, side.stats.goals, opponent.stats.goals, p.rating)
        : agedEloChange(fieldAge(state.persons.get(p.id)?.life), playerEloDelta({ elo: p.eloBefore, opponentAvgElo: average, matchRating: p.rating, minutes: p.minutes }));
      // Alquimista (DT) y Tapado (hasta los 22): suben de nivel el doble de rápido.
      const life = state.persons.get(p.id)?.life;
      const fast = side.alchemist || (life?.traits?.includes('tapado') && life.age <= 22);
      p.eloAfter = adjustElo(state, 'player', p.id, change > 0 && fast ? round2(change * 2) : change);
    }
    side.coach = match.coaches[side === home ? 0 : 1];
  }
  // La media depende del ranking de todos: se calcula cuando ya se movió el ELO de los dos planteles.
  // Mismo cálculo que mediaOf, sin reconstruir el índice de pertenencias.
  for (const side of sides) {
    const solo = state.teams.get(side.teamId).soloPlayerId;
    for (const p of side.players) p.mediaAfter = solo === p.id ? playerMedia(p.eloAfter, federation, true) : relativeMedia(state, p.eloAfter, federation);
  }
  return match;
}

export function simulateMatchday(state, seasonId, { wholeRound = false } = {}) {
  const season = getSeason(state, seasonId);
  const day = currentMatchday(state, season);
  if (season.status !== 'active' || day === null) return [];
  const pending = seasonMatches(state, seasonId).filter((m) => !m.result);
  const round = wholeRound && pending[0].stage === 'knockout' ? pending[0].round : null;
  const selected = round === null ? pending.filter((m) => m.matchday === day) : pending.filter((m) => m.stage === 'knockout' && m.round === round);
  for (const id of new Set(selected.flatMap((m) => [m.homeId, m.awayId]))) availablePlayers(state, id);
  const played = selected.map((m) => simulateMatch(state, m.id));
  if (round !== null) {
    const playoffs = seasonMatches(state, seasonId).filter((m) => !m.result && m.stage === 'knockout' && m.round === round);
    played.push(...playoffs.map((m) => simulateMatch(state, m.id)));
  }
  return played;
}
