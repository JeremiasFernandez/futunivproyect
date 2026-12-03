import test from 'node:test';
import assert from 'node:assert/strict';
import { tierSizes, computeTiers, computeRanks } from '../src/core/tiers.js';

test('tierSizes: total/6 y el resto reparte de a uno desde S', () => {
  assert.deepEqual(tierSizes(12), [2, 2, 2, 2, 2, 2]);
  assert.deepEqual(tierSizes(14), [3, 3, 2, 2, 2, 2]);
  assert.deepEqual(tierSizes(7), [2, 1, 1, 1, 1, 1]);
  assert.deepEqual(tierSizes(3), [1, 1, 1, 0, 0, 0]);
  assert.deepEqual(tierSizes(0), [0, 0, 0, 0, 0, 0]);
});

test('tierSizes: siempre suman el total y difieren como máximo en 1', () => {
  for (let n = 0; n <= 200; n++) {
    const s = tierSizes(n);
    assert.equal(s.reduce((a, b) => a + b, 0), n);
    assert.ok(Math.max(...s) - Math.min(...s) <= 1);
  }
});

test('computeTiers: el mejor ELO es S y el peor es E; empates estables', () => {
  const teams = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, name: `Eq ${i}`, elo: 700 - i * 10 }));
  const tiers = computeTiers(teams);
  assert.equal(tiers.get('t0'), 'S');
  assert.equal(tiers.get('t1'), 'S');
  assert.equal(tiers.get('t2'), 'A');
  assert.equal(tiers.get('t11'), 'E');
  const tied = [
    { id: 'b', name: 'B', elo: 500 },
    { id: 'a', name: 'A', elo: 500 },
    { id: 'c', name: 'C', elo: 600 },
  ];
  assert.equal(computeTiers(tied).get('c'), 'S');
  assert.equal(computeTiers(tied).get('a'), 'A');
  assert.equal(computeTiers(tied).get('b'), 'B');
});

test('computeTiers: sin diferencias de ELO no hay tiers (nada arbitrario)', () => {
  const teams = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, name: `Eq ${i}`, elo: 500 }));
  assert.equal(computeTiers(teams).size, 0);
  assert.equal(computeTiers([{ id: 'solo', name: 'Solo', elo: 520 }]).size, 0);
  teams[3].elo = 501;
  assert.equal(computeTiers(teams).size, 8);
  assert.equal(computeTiers(teams).get('t3'), 'S');
});

test('computeRanks: ELO igual comparte puesto', () => {
  const ranks = computeRanks([
    { id: 'a', name: 'A', elo: 520 },
    { id: 'b', name: 'B', elo: 500 },
    { id: 'c', name: 'C', elo: 500 },
    { id: 'd', name: 'D', elo: 480 },
  ]);
  assert.deepEqual([...ranks.values()], [1, 2, 2, 4]);
});
