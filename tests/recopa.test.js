import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason, suggestParticipants } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { seasonStandings, seasonTies } from '../src/core/compQueries.js';
import { createRecopa, updateRecopa, recopaEntrants } from '../src/core/recopa.js';

async function world() {
  const { session } = await newSession(); const s = session.state;
  const teams = Array.from({ length: 6 }, (_, i) => fullTeam(s, 'Club ' + i, 400 + i * 30));
  const liga = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 1 } });
  const copa = createCompetition(s, { name: 'Copa', kind: 'knockout' });
  const supercopa = createCompetition(s, { name: 'Copa chica', kind: 'knockout' });
  const play = (comp, ids) => { const season = startSeason(s, createSeason(s, comp.id, { participantIds: ids }).id); while (season.status === 'active') simulateMatchday(s, season.id); return season; };
  const ls = play(liga, teams.map((t) => t.id));
  const table = seasonStandings(s, ls).map((r) => r.teamId);
  const force = (season, winner) => { const f = seasonTies(s, season.id).at(-1); f.winnerId = winner; season.championId = winner; };
  return { s, teams, table, liga, copa, supercopa, play, force };
}

test('recopa final: juegan los dos campeones', async () => {
  const { s, table, liga, copa, play, force } = await world();
  const cs = play(copa, [table[2], table[3]]); force(cs, table[3]);
  const recopa = createRecopa(s, { name: 'Recopa', sourceIds: [liga.id, copa.id], format: 'final', legs: 1 });
  assert.equal(recopa.kind, 'knockout');
  const p = suggestParticipants(s, recopa.id);
  assert.deepEqual(p.ids, [table[0], table[3]]);
  // Se arma y se juega sola.
  const season = startSeason(s, createSeason(s, recopa.id).id);
  while (season.status === 'active') simulateMatchday(s, season.id);
  assert.ok([table[0], table[3]].includes(season.championId));
});

test('si un club ganó dos, entra el subcampeón del torneo más importante que ganó', async () => {
  const { s, table, liga, copa, play, force } = await world();
  const cs = play(copa, [table[0], table[4]]); force(cs, table[0]);
  const recopa = createRecopa(s, { name: 'Recopa', sourceIds: [copa.id, liga.id], format: 'final' });
  const r = recopaEntrants(s, recopa);
  // La liga (Importante) pesa más que la copa (Común): entra el segundo de la liga, no el finalista de la copa.
  assert.deepEqual(r.ids, [table[0], table[1]]);
  assert.equal(r.origins[1].via, 'runnerUp');
});

test('triangular y mini liga son ligas; los formatos validan la cantidad', async () => {
  const { s, table, liga, copa, supercopa, play, force } = await world();
  force(play(copa, [table[2], table[3]]), table[2]);
  force(play(supercopa, [table[4], table[5]]), table[5]);
  assert.throws(() => createRecopa(s, { name: 'Mal', sourceIds: [liga.id, copa.id], format: 'triangular' }));
  const tri = createRecopa(s, { name: 'Triangular', sourceIds: [liga.id, copa.id, supercopa.id], format: 'triangular', legs: 1 });
  assert.equal(tri.kind, 'league');
  assert.deepEqual(new Set(suggestParticipants(s, tri.id).ids), new Set([table[0], table[2], table[5]]));
  const season = startSeason(s, createSeason(s, tri.id).id);
  while (season.status === 'active') simulateMatchday(s, season.id);
  assert.ok(season.championId);
  assert.throws(() => updateRecopa(s, tri.id, { name: 'Triangular', sourceIds: [liga.id, copa.id], format: 'final' }));
  updateRecopa(s, tri.id, { name: 'Mini liga', sourceIds: [liga.id, copa.id, supercopa.id], format: 'liga', legs: 2 });
  assert.equal(s.competitions.get(tri.id).config.legs, 2);
});
