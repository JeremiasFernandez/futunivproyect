import test from 'node:test';
import assert from 'node:assert/strict';
import { roundRobin, legsLabel, MAX_LEAGUE_LEGS } from '../src/core/fixtures.js';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { seasonMatches } from '../src/core/compQueries.js';

const ids = (n) => Array.from({ length: n }, (_, i) => `t${i}`);

test('liga a N vueltas: cada par se cruza N veces y la localía queda pareja', () => {
  for (const n of [4, 5, 6]) for (const legs of [3, 4, 5, 7]) {
    const rounds = roundRobin(ids(n), { legs });
    const per = rounds.length / legs;
    assert.equal(per, n % 2 ? n : n - 1);
    const pairs = new Map(), home = new Map();
    for (const rd of rounds) for (const [h, a] of rd) {
      const k = [h, a].sort().join('-');
      pairs.set(k, (pairs.get(k) || 0) + 1);
      home.set(h, (home.get(h) || 0) + 1);
    }
    assert.equal(pairs.size, n * (n - 1) / 2);
    for (const c of pairs.values()) assert.equal(c, legs);
    // Con vueltas pares, mismas veces de local en cada par; con impares, como mucho uno de diferencia.
    for (const [k] of pairs) {
      const [x, y] = k.split('-');
      const hx = rounds.flat().filter(([h, a]) => h === x && a === y).length;
      const hy = rounds.flat().filter(([h, a]) => h === y && a === x).length;
      assert.ok(Math.abs(hx - hy) <= legs % 2);
    }
    const counts = [...home.values()];
    assert.ok(Math.max(...counts) - Math.min(...counts) <= Math.ceil(legs / 2) + 1);
  }
});

test('nombres y límites de vueltas', () => {
  assert.equal(legsLabel(1), 'Solo ida');
  assert.equal(legsLabel(2), 'Ida y vuelta');
  assert.equal(legsLabel(7), '7 vueltas');
  assert.equal(MAX_LEAGUE_LEGS, 50);
});

test('una liga de 6 vueltas arma todas sus fechas y rechaza más del máximo', async () => {
  const { session } = await newSession();
  const s = session.state;
  const teams = Array.from({ length: 4 }, (_, i) => fullTeam(s, `Club ${i}`));
  const comp = createCompetition(s, { name: 'Liga larga', kind: 'league', config: { legs: 6 } });
  assert.equal(comp.config.legs, 6);
  const season = createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) });
  startSeason(s, season.id);
  assert.equal(s.seasons.get(season.id).structure.matchdays, 18);
  assert.equal(seasonMatches(s, season.id).length, 36);
  assert.throws(() => createCompetition(s, { name: 'Demasiado', kind: 'league', config: { legs: 51 } }));
});

test('la fase de grupos también acepta muchas vueltas', async () => {
  const { session } = await newSession();
  const s = session.state;
  const teams = Array.from({ length: 8 }, (_, i) => fullTeam(s, `Club ${i}`));
  const comp = createCompetition(s, { name: 'Copa con grupos', kind: 'knockout', config: { groups: 2, groupLegs: 7, groupAdvance: 2 } });
  assert.equal(comp.config.groupLegs, 7);
  const season = createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) });
  startSeason(s, season.id);
  const st = s.seasons.get(season.id).structure;
  assert.equal(st.groupMatchdays, 21); // 4 equipos por grupo: 3 fechas por vuelta
  assert.equal(seasonMatches(s, season.id).filter((m) => m.stage === 'group').length, 2 * 6 * 7);
  assert.throws(() => createCompetition(s, { name: 'Demasiado', kind: 'knockout', config: { groups: 2, groupLegs: 51 } }));
});
