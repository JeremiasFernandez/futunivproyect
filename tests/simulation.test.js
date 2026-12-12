import { coachLifeOf } from '../src/core/coachLife.js';
import test from 'node:test';
import { openStint } from '../src/core/stints.js';
import assert from 'node:assert/strict';
import { newSession, throwsDomain } from './helpers.js';
import { createTeam } from '../src/core/teams.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, recordMatchResult, startSeason } from '../src/core/seasons.js';
import { createPerson } from '../src/core/people.js';
import { currentMatchday, seasonMatches, seasonStandings } from '../src/core/compQueries.js';
import { activeStintOf, membersOf } from '../src/core/selectors.js';
import { simulateMatch, simulateMatchday } from '../src/core/simulation.js';
import { STORES, UniverseState } from '../src/core/state.js';
import { coachCareers } from '../src/core/coachCareer.js';
import { fillVacancies } from '../src/core/coaches.js';
import { adjustElo } from '../src/core/elo.js';

async function setup(kind, config, count = 4) {
  const { session, library, entry } = await newSession();
  const state = session.state;
  state.meta.seed = 'simulacion';
  const teams = Array.from({ length: count }, (_, i) => {
    const t = createTeam(state, { name: `Club ${i + 1}` });
    createPerson(state, { name: 'Arquero', role: 'arquero', teamId: t.id });
    createPerson(state, { name: 'Delantero', role: 'delantero', teamId: t.id });
    return t;
  });
  const comp = createCompetition(state, { name: 'Prueba', kind, config });
  const season = startSeason(state, createSeason(state, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  return { state, session, season, teams, library, entry };
}

function checkReport(match) {
  const { sides, events, minutes } = match.report;
  const [home, away] = sides;
  assert.equal(home.stats.possession + away.stats.possession, 100);
  assert.equal(home.stats.goals, match.result.home);
  assert.equal(away.stats.goals, match.result.away);
  assert.equal(minutes, match.result.extraTime ? 120 : 90);
  assert.ok(events.every((e, i) => e.minute >= (events[i - 1]?.minute ?? 1) && e.minute <= minutes));
  for (const side of sides) {
    const rival = side === home ? away : home;
    const own = events.filter((e) => e.teamId === side.teamId);
    const goals = own.filter((e) => ['goal', 'penaltyGoal'].includes(e.type));
    assert.equal(goals.length, side.stats.goals);
    assert.ok(side.stats.goals <= side.stats.onTarget && side.stats.onTarget <= side.stats.shots);
    assert.equal(side.stats.onTarget - side.stats.goals, rival.stats.saves);
    for (const p of side.players) {
      assert.ok(p.rating >= 1 && p.rating <= 10 && p.minutes > 0 && p.minutes <= minutes);
      assert.equal(p.goals, goals.filter((e) => e.playerId === p.id).length);
      assert.equal(p.assists, goals.filter((e) => e.assistId === p.id).length);
      assert.equal(p.yellows, own.filter((e) => e.type === 'yellow' && e.playerId === p.id).length);
      if (p.red === 'secondYellow') assert.equal(p.yellows, 2);
    }
  }
  if (match.result.pens) {
    assert.equal(events.filter((e) => e.type === 'shootoutGoal' && e.teamId === match.homeId).length, match.result.pens.home);
    assert.equal(events.filter((e) => e.type === 'shootoutGoal' && e.teamId === match.awayId).length, match.result.pens.away);
  }
}

test('simulación individual y por fecha guarda resultados, tabla y ELO una sola vez', async () => {
  const { session, state, season, library, entry } = await setup('league', { legs: 1 });
  const matches = seasonMatches(state, season.id);
  throwsDomain(() => simulateMatch(state, matches.at(-1).id), 'MATCH_NOT_CURRENT');
  const match = await session.run((s) => simulateMatch(s, matches[0].id));
  assert.equal(match.report.sides[0].players.length, 2);
  checkReport(match);
  const elo = state.teams.get(match.homeId).elo;
  assert.equal(elo, match.report.sides[0].eloAfter);
  throwsDomain(() => simulateMatch(state, match.id), 'MATCH_DONE');
  assert.equal(state.teams.get(match.homeId).elo, elo);
  assert.equal(simulateMatchday(state, season.id).length, 1);
  assert.equal(currentMatchday(state, season), 2);
  assert.ok(seasonStandings(state, season).every((row) => row.played === 1));
  while (currentMatchday(state, season)) {
    const played = await session.run((s) => simulateMatchday(s, season.id));
    played.forEach(checkReport);
  }
  assert.equal(season.status, 'finished');
  await session.close();
  const reopened = await library.open(entry.id);
  assert.deepEqual(reopened.state.matches.get(match.id).report, match.report);
  await reopened.close();
});

test('la ronda completa respeta las fechas y simula un desempate neutral pendiente', async () => {
  const { state, season } = await setup('knockout', { format: 'two_legs_playoff', finalFormat: 'single', finalTieRule: 'extra_pens' });
  const first = seasonMatches(state, season.id);
  const tie = first[0].tieId;
  first.filter((m) => m.tieId === tie).forEach((m) => recordMatchResult(state, m.id, { home: 1, away: 1 }));
  const round = simulateMatchday(state, season.id, { wholeRound: true });
  assert.ok(round.every((m) => m.round === 0));
  assert.ok(round.some((m) => m.leg === 3 && m.neutral && m.tieId === tie));
  round.forEach(checkReport);
  const final = simulateMatchday(state, season.id, { wholeRound: true });
  assert.equal(final.length, 1);
  checkReport(final[0]);
  assert.ok(season.championId);
});

test('un plantel grande y un DT con despidos desactivados siguen siendo válidos', async () => {
  const { state, season, teams } = await setup('league', { legs: 2 }, 6);
  state.meta.config.coachStability = 'off';
  const coach = createPerson(state, { name: 'DT', role: 'dt', teamId: teams[0].id });
  // Plantel de un universo viejo, de antes del tope de 25: se arma por fuera de las altas normales.
  for (let i = 0; i < 35; i++) openStint(state, createPerson(state, { name: `Jugador ${i}`, role: 'defensor' }), teams[0].id, 'created');
  while (currentMatchday(state, season)) simulateMatchday(state, season.id).forEach(checkReport);
  assert.equal(activeStintOf(state, coach.id).teamId, teams[0].id);
  assert.equal(membersOf(state, teams[0].id).filter((p) => p.role !== 'presidente').length, 38);
  assert.ok(seasonMatches(state, season.id).every((m) => m.report.coachDepartures.length === 0));
});

test('el mismo estado reproduce el resultado aunque cambie el identificador interno del partido', async () => {
  const { state, season } = await setup('league', { legs: 1 });
  const data = Object.fromEntries(STORES.map((store) => [store, [...state[store].values()]]));
  const copy = new UniverseState(structuredClone(state.meta), structuredClone(data));
  const first = seasonMatches(state, season.id)[0];
  const cloned = copy.matches.get(first.id);
  copy.matches.delete(first.id);
  cloned.id = 'otro-id-del-mismo-partido';
  copy.matches.set(cloned.id, cloned);
  simulateMatch(state, first.id);
  simulateMatch(copy, cloned.id);
  assert.deepEqual(first.result, cloned.result);
  assert.deepEqual(first.report, cloned.report);
});

test('una racha larga puede dejar al entrenador libre y conserva su paso por el club', async () => {
  const { state, season, teams } = await setup('league', { legs: 2 }, 6);
  state.meta.config.coachStability = 'off'; // Preparar la racha con el mismo DT.
  const teamId = teams[0].id;
  const dt = createPerson(state, { name: 'DT', role: 'dt', teamId });
  coachLifeOf(state, dt).traits = []; // sin rasgos (Tribunero, Paciente…) que lo banquen más
  const stint = activeStintOf(state, dt.id);
  for (const other of teams.slice(1)) adjustElo(state, 'team', other.id, 1800);
  const fixtures = seasonMatches(state, season.id);
  const involves = (m) => m.homeId === teamId || m.awayId === teamId;
  const last = fixtures.filter(involves).at(-1);
  for (const m of fixtures.filter((m) => m.matchday < last.matchday)) {
    const result = m.homeId === teamId ? { home: 0, away: 2 } : { home: 2, away: 0 };
    const report = involves(m) ? { sides: [{ coach: { stintId: stint.id }, players: [] }] } : null;
    recordMatchResult(state, m.id, result, report);
  }
  const data = Object.fromEntries(STORES.map((store) => [store, [...state[store].values()]]));
  state.meta.config.coachStability = 'volatile';
  let departure;
  for (let attempt = 0; attempt < 32 && !departure; attempt++) {
    const copy = new UniverseState({ ...structuredClone(state.meta), seed: `racha-${attempt}` }, structuredClone(data));
    const played = simulateMatch(copy, last.id);
    departure = played.report.coachDepartures[0];
    if (!departure) continue;
    assert.equal(departure.id, dt.id);
    assert.equal(activeStintOf(copy, dt.id), null);
    assert.equal(copy.stints.get(stint.id).endReason, departure.reason);
    const previous=coachCareers(copy).get(dt.id).played;
    assert.ok(previous>=4);
    const otherClub=createTeam(copy,{name:'Nuevo destino'});
    copy.meta.seq+=12; // pasado el respiro
    fillVacancies(copy);
    // El mercado lo ubica en otro club (los clubes eligen por grandeza y reputación).
    assert.ok(activeStintOf(copy,dt.id) && activeStintOf(copy,dt.id).teamId!==teamId);
    assert.ok(otherClub);
    assert.equal(coachCareers(copy).get(dt.id).played,previous);
    assert.equal(copy.stints.get(stint.id).endReason, departure.reason);
    assert.ok([...copy.transfers.values()].some((t) => t.personId === dt.id && t.kind === 'release'));
  }
  assert.ok(departure);
});
