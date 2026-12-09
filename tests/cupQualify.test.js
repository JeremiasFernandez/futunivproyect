import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition, updateCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason, suggestParticipants, cupRunnerUp } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { seasonStandings, seasonTies } from '../src/core/compQueries.js';

async function world(slotRule) {
  const { session } = await newSession(); const s = session.state;
  const teams = Array.from({ length: 6 }, (_, i) => fullTeam(s, 'Club ' + i, 400 + i * 30));
  const libertadores = createCompetition(s, { name: 'Libertadores', kind: 'knockout' });
  const liga = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 1, qualifyCount: 2, qualifyTargetId: libertadores.id } });
  const copa = createCompetition(s, { name: 'Copa', kind: 'knockout', config: { cupTargetId: libertadores.id, cupSlotRule: slotRule } });
  const play = (comp, ids) => { const season = startSeason(s, createSeason(s, comp.id, { participantIds: ids }).id); while (season.status === 'active') simulateMatchday(s, season.id); return season; };
  const ls = play(liga, teams.map((t) => t.id));
  const table = seasonStandings(s, ls).map((r) => r.teamId);
  // Final de copa entre el campeón de la liga y el último: se fuerza que gane el de la liga (ya clasificado).
  const cs = play(copa, [table[0], table[5]]);
  const final = seasonTies(s, cs.id).at(-1);
  final.winnerId = table[0]; cs.championId = table[0];
  return { s, table, cs, libertadores, copa };
}

test('el campeón de copa ya clasificado: el cupo pasa al subcampeón', async () => {
  const { s, table, cs, libertadores } = await world('runnerUp');
  assert.equal(cupRunnerUp(s, cs), table[5]);
  const p = suggestParticipants(s, libertadores.id);
  assert.deepEqual(new Set(p.ids), new Set([table[0], table[1], table[5]]));
  assert.equal(p.origins.find((o) => o.teamId === table[5]).via, 'runnerUp');
});

test('el campeón de copa ya clasificado: el cupo pasa al siguiente de la liga', async () => {
  const { s, table, libertadores } = await world('league');
  const p = suggestParticipants(s, libertadores.id);
  assert.deepEqual(new Set(p.ids), new Set([table[0], table[1], table[2]]));
  const o = p.origins.find((x) => x.teamId === table[2]);
  assert.equal(o.via, 'league'); assert.equal(o.leaguePosition, 3);
});

test('si el campeón de copa no estaba clasificado, entra él', async () => {
  const { s, table, cs, libertadores } = await world('runnerUp');
  const final = seasonTies(s, cs.id).at(-1);
  final.winnerId = table[5]; cs.championId = table[5];
  const p = suggestParticipants(s, libertadores.id);
  assert.deepEqual(new Set(p.ids), new Set([table[0], table[1], table[5]]));
  assert.equal(p.origins.find((o) => o.teamId === table[5]).via, 'champion');
});

test('la copa no puede clasificar a sí misma y la regla se puede sacar', async () => {
  const { s, copa } = await world('runnerUp');
  assert.throws(() => updateCompetition(s, copa.id, { config: { cupTargetId: copa.id } }));
  updateCompetition(s, copa.id, { config: { cupTargetId: null } });
  assert.equal(s.competitions.get(copa.id).config.cupTargetId, undefined);
});

test('copa cada varios años: con "Clasificación del último año" solo cuenta la última temporada', async () => {
  const { session } = await newSession(); const s = session.state;
  const teams = Array.from({ length: 9 }, (_, i) => fullTeam(s, 'Club ' + i, 400 + i * 30));
  const gloria = createCompetition(s, { name: 'Gloria', kind: 'knockout' });
  const liga = createCompetition(s, { name: 'Liga', kind: 'league', config: { splitSeason: true, phaseRoutes: [{ scope: 'annual', first: 1, count: 2, targetId: gloria.id }] } });
  const tops = [];
  for (let year = 0; year < 3; year++) {
    const season = startSeason(s, createSeason(s, liga.id, { participantIds: teams.slice(year * 3, year * 3 + 3).map((t) => t.id) }).id);
    while (season.status === 'active') simulateMatchday(s, season.id);
    tops.push(seasonStandings(s, season).slice(0, 2).map((r) => r.teamId));
  }
  const all = suggestParticipants(s, gloria.id).ids;
  assert.deepEqual(new Set(all), new Set(tops.flat()), 'sin la opción se suman los tres años');
  assert.equal(all.length, 6);
  updateCompetition(s, gloria.id, { config: { lastYearOnly: true } });
  assert.equal(s.competitions.get(gloria.id).config.lastYearOnly, true);
  assert.deepEqual(new Set(suggestParticipants(s, gloria.id).ids), new Set(tops.at(-1)));
  updateCompetition(s, gloria.id, { config: { lastYearOnly: false } });
  assert.equal(s.competitions.get(gloria.id).config.lastYearOnly, undefined);
});
