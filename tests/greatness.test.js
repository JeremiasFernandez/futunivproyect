import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason, recordMatchResult } from '../src/core/seasons.js';
import { seasonMatches } from '../src/core/compQueries.js';
import { computeGreatnessLevels, greatnessOf, greatnessScores, campaignPoints } from '../src/core/greatness.js';
import { adjustElo } from '../src/core/elo.js';

test('computeGreatnessLevels: pirámide de 1 a 5, empates comparten nivel, sin historia no hay nivel', () => {
  const teams = Array.from({ length: 20 }, (_, i) => ({ id: 't' + i, name: 'E' + String(i).padStart(2, '0') }));
  const scores = new Map(teams.map((t, i) => [t.id, 100 - i * 5]));
  const lv = computeGreatnessLevels(teams, scores);
  assert.equal(lv.get('t0').level, 5);
  assert.equal(lv.get('t19').level, 1);
  const counts = [1, 2, 3, 4, 5].map((l) => [...lv.values()].filter((v) => v.level === l).length);
  assert.deepEqual(counts, [4, 6, 5, 3, 2]);
  const tied = computeGreatnessLevels(teams.slice(0, 4), new Map([['t0', 5], ['t1', 5], ['t2', 0], ['t3', 0]]));
  assert.equal(tied.get('t0').level, tied.get('t1').level);
  assert.equal(computeGreatnessLevels(teams, new Map()).size, 0);
});

test('campaignPoints: jugar suma, quedar arriba suma el triple', () => {
  assert.equal(campaignPoints(4, 0), 1);
  assert.equal(campaignPoints(4, 1), 3);
});

test('Nivel por grandeza: sale del historial (títulos + posiciones), no del ELO', async () => {
  const { session, library, entry } = await newSession(), s = session.state;
  const liga = createCompetition(s, { kind: 'league', name: 'Primera', config: { legs: 1 } });
  const ids = [1, 2, 3, 4, 5, 6].map((n) => fullTeam(s, 'Club ' + n).id);
  assert.equal(greatnessOf(s, ids[0]), null, 'sin historia no hay nivel');
  for (let year = 0; year < 3; year++) {
    const season = startSeason(s, createSeason(s, liga.id, { participantIds: ids }).id);
    // Club 1 gana todo, Club 6 pierde todo.
    for (const m of seasonMatches(s, season.id)) {
      const score = (id) => 6 - ids.indexOf(id);
      recordMatchResult(s, m.id, { home: score(m.homeId), away: score(m.awayId) });
    }
  }
  // El ELO se puede invertir a mano: el nivel no se mueve.
  adjustElo(s, 'team', ids[5], 400);
  const top = greatnessOf(s, ids[0]), last = greatnessOf(s, ids[5]);
  assert.equal(top.titles, 3);
  assert.equal(top.glory, 12);
  assert.equal(top.campaign, 9);
  assert.equal(top.level, 5);
  assert.equal(last.level, 1);
  assert.ok(greatnessOf(s, ids[2]).score > greatnessOf(s, ids[3]).score);
  assert.equal(greatnessScores(s).get(ids[5]).seasons, 3);
  // Funciona igual al reabrir la partida: no se guarda nada nuevo.
  await session.close();
  const restored = await library.open(entry.id);
  assert.equal(greatnessOf(restored.state, ids[0]).level, 5);
  await restored.close();
});
