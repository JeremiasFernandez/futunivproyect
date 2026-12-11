import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatch, manualNeedsPens } from '../src/core/simulation.js';
import { seasonMatches, seasonStandings, currentMatchday } from '../src/core/compQueries.js';
import { convertSolo } from '../src/core/soloTeams.js';
import { membersOf } from '../src/core/selectors.js';

const goalsOf = (m, teamId) => m.report.events.filter((e) => (e.type === 'goal' || e.type === 'penaltyGoal') && e.teamId === teamId);

async function setup(kind = 'league', config = { legs: 1 }, n = 4) {
  const { session } = await newSession(), s = session.state;
  const teams = Array.from({ length: n }, (_, i) => fullTeam(s, 'Club ' + i, 500, 10));
  const comp = createCompetition(s, { name: 'Torneo', kind, config });
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  return { s, season, teams };
}

test('un resultado cargado a mano queda tal cual, con sus goleadores, y suma en la tabla', async () => {
  const { s, season } = await setup();
  const m = seasonMatches(s, season.id).find((x) => x.matchday === currentMatchday(s, season));
  const scorer = membersOf(s, m.homeId).find((p) => p.role === 'delantero');
  simulateMatch(s, m.id, { forced: { home: 5, away: 2, scorers: { home: [scorer.id, scorer.id, null, null, null], away: [] } } });
  const played = s.matches.get(m.id);
  assert.deepEqual([played.result.home, played.result.away], [5, 2]);
  assert.equal(goalsOf(played, m.homeId).length, 5); assert.equal(goalsOf(played, m.awayId).length, 2);
  assert.equal(goalsOf(played, m.homeId).filter((e) => e.playerId === scorer.id).length >= 2, true);
  const side = played.report.sides[0];
  assert.equal(side.stats.goals, 5); assert.equal(side.players.reduce((n, p) => n + p.goals, 0), 5);
  assert.equal(played.report.manual, true);
  assert.equal(seasonStandings(s, season).find((r) => r.teamId === m.homeId).points, 3);
});

test('en una copa empatada hay que cargar los penales', async () => {
  const { s, season } = await setup('knockout', { groups: 0, format: 'single', tieRule: 'pens', finalTieRule: 'pens' });
  const m = seasonMatches(s, season.id).find((x) => !x.result && x.homeId && x.awayId);
  assert.equal(manualNeedsPens(s, m.id, 1, 1), true);
  assert.equal(manualNeedsPens(s, m.id, 2, 1), false);
  assert.throws(() => simulateMatch(s, m.id, { forced: { home: 1, away: 1 } }), /penales/);
  simulateMatch(s, m.id, { forced: { home: 1, away: 1, pens: { home: 3, away: 4 } } });
  const played = s.matches.get(m.id);
  assert.deepEqual(played.result.pens, { home: 3, away: 4 });
  assert.equal(s.ties.get(played.tieId).winnerId, m.awayId);
});

test('resultado manual con equipos de un solo jugador', async () => {
  const { s, season, teams } = await setup('league', { legs: 1 }, 2);
  for (const t of teams) convertSolo(s, t.id);
  const m = seasonMatches(s, season.id)[0];
  simulateMatch(s, m.id, { forced: { home: 0, away: 3 } });
  assert.deepEqual([s.matches.get(m.id).result.home, s.matches.get(m.id).result.away], [0, 3]);
});

test('no acepta goles inválidos ni penales empatados', async () => {
  const { s, season } = await setup();
  const m = seasonMatches(s, season.id)[0];
  assert.throws(() => simulateMatch(s, m.id, { forced: { home: -1, away: 0 } }), /enteros/);
  assert.throws(() => simulateMatch(s, m.id, { forced: { home: 1, away: 0, pens: { home: 2, away: 2 } } }), /ganador/);
});

test('con prórroga y penales, el empate cargado se mantiene en los 120 minutos', async () => {
  const { s, season } = await setup('knockout', { groups: 0, format: 'single', tieRule: 'extra_pens', finalTieRule: 'extra_pens' });
  const m = seasonMatches(s, season.id).find((x) => !x.result && x.homeId && x.awayId);
  simulateMatch(s, m.id, { forced: { home: 2, away: 2, pens: { home: 5, away: 4 } } });
  const played = s.matches.get(m.id);
  assert.equal(played.result.extraTime, true);
  assert.deepEqual([played.result.home, played.result.away], [2, 2]);
  assert.equal(s.ties.get(played.tieId).winnerId, m.homeId);
});
