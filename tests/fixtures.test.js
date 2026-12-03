import test from 'node:test';
import assert from 'node:assert/strict';
import { roundRobin, seedOrder, nextPow2, roundName, legsFor, isNeutral, potsByTier } from '../src/core/fixtures.js';
import { createRng } from '../src/core/prng.js';
import { computeStandings, computeVenueStandings } from '../src/core/standings.js';

const ids = (n) => Array.from({ length: n }, (_, i) => `t${i + 1}`);

test('PRNG: misma semilla, misma secuencia; semillas distintas, secuencias distintas', () => {
  const a = createRng('semilla'), b = createRng('semilla'), c = createRng('otra');
  const seqA = Array.from({ length: 20 }, () => a.next());
  assert.deepEqual(seqA, Array.from({ length: 20 }, () => b.next()));
  assert.notDeepEqual(seqA, Array.from({ length: 20 }, () => c.next()));
  assert.ok(seqA.every((x) => x >= 0 && x < 1));
  const sh = createRng('x').shuffle(ids(10));
  assert.deepEqual([...sh].sort(), ids(10).sort()); // es una permutación
});

test('PRNG: el barajado es razonablemente uniforme', () => {
  const counts = Array(4).fill(0);
  for (let i = 0; i < 4000; i++) counts[createRng(`s${i}`).shuffle([0, 1, 2, 3])[0]]++;
  for (const c of counts) assert.ok(c > 850 && c < 1150, `conteos ${counts}`);
});

test('todos contra todos: para 2 a 24 equipos, ida y ida-y-vuelta correctas', () => {
  for (let n = 2; n <= 24; n++) {
    for (const legs of [1, 2]) {
      const rounds = roundRobin(ids(n), { legs });
      const perLeg = n % 2 ? n : n - 1;
      assert.equal(rounds.length, perLeg * legs, `n=${n} legs=${legs}`);
      const seen = new Map();
      rounds.forEach((round) => {
        const inRound = new Set();
        for (const [h, a] of round) {
          assert.notEqual(h, a);
          assert.ok(!inRound.has(h) && !inRound.has(a), `n=${n}: un equipo juega dos veces en la misma fecha`);
          inRound.add(h); inRound.add(a);
          const key = `${h}>${a}`;
          seen.set(key, (seen.get(key) || 0) + 1);
        }
        assert.equal(round.length, Math.floor(n / 2)); // con impares, uno descansa
      });
      // cada par se enfrenta exactamente `legs` veces (una de local por cada vuelta)
      for (const x of ids(n)) for (const y of ids(n)) {
        if (x >= y && x.length === y.length && x === y) continue;
        if (x === y) continue;
        const total = (seen.get(`${x}>${y}`) || 0) + (seen.get(`${y}>${x}`) || 0);
        assert.equal(total, legs, `n=${n} ${x}-${y}`);
        if (legs === 2) assert.equal(seen.get(`${x}>${y}`), 1);
      }
    }
  }
});

test('todos contra todos: la localía queda balanceada', () => {
  for (let n = 4; n <= 20; n++) {
    const rounds = roundRobin(ids(n), { legs: 1 });
    const home = new Map(ids(n).map((t) => [t, 0]));
    const away = new Map(ids(n).map((t) => [t, 0]));
    rounds.flat().forEach(([h, a]) => { home.set(h, home.get(h) + 1); away.set(a, away.get(a) + 1); });
    for (const t of ids(n)) assert.ok(Math.abs(home.get(t) - away.get(t)) <= 3, `n=${n} ${t}: ${home.get(t)}L/${away.get(t)}V`);
    // ningún equipo juega más de 2 veces seguidas de local o de visitante
    for (const t of ids(n)) {
      let streak = 0, last = null, worst = 0;
      for (const round of rounds) {
        const m = round.find(([h, a]) => h === t || a === t);
        if (!m) { streak = 0; last = null; continue; }
        const side = m[0] === t ? 'H' : 'A';
        streak = side === last ? streak + 1 : 1;
        last = side;
        worst = Math.max(worst, streak);
      }
      assert.ok(worst <= 2, `n=${n} ${t} racha ${worst}`);
    }
  }
});

test('siembra del cuadro: los cabezas de serie solo se cruzan al final', () => {
  assert.deepEqual(seedOrder(2), [1, 2]);
  assert.deepEqual(seedOrder(4), [1, 4, 2, 3]);
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  for (const P of [2, 4, 8, 16, 32, 64]) {
    const o = seedOrder(P);
    assert.deepEqual([...o].sort((a, b) => a - b), Array.from({ length: P }, (_, i) => i + 1));
    for (let i = 0; i < P; i += 2) assert.equal(o[i] + o[i + 1], P + 1);
  }
  assert.equal(nextPow2(5), 8); assert.equal(nextPow2(8), 8); assert.equal(nextPow2(9), 16);
});

test('nombres de rondas, cantidad de partidos y cancha neutral según el formato', () => {
  assert.deepEqual([0, 1, 2, 3].map((r) => roundName(r, 4)), ['Octavos de final', 'Cuartos de final', 'Semifinales', 'Final']);
  assert.equal(roundName(0, 6), 'Ronda de 64');
  assert.equal(legsFor('single', 0, 3), 1);
  assert.equal(legsFor('two_legs', 2, 3), 2);
  assert.equal(legsFor('two_legs_single_final', 1, 3), 2);
  assert.equal(legsFor('two_legs_single_final', 2, 3), 1);
  assert.equal(isNeutral('single_neutral', 1, 1), true);
  assert.equal(isNeutral('two_legs_neutral_second', 1, 2), false);
  assert.equal(isNeutral('two_legs_neutral_second', 2, 2), true);
  assert.equal(isNeutral('two_legs', 2, 2), false);
});

test('bombos por tier: orden S a E, mezclados dentro de cada tier, y bombo único sin tiers', () => {
  const tiers = { a: 'S', b: 'S', c: 'A', d: 'B', e: 'B' };
  const pots = potsByTier(Object.keys(tiers), (id) => tiers[id], createRng('p'));
  assert.deepEqual(pots.map((p) => p.tier), ['S', 'A', 'B']);
  assert.deepEqual(pots[0].teamIds.slice().sort(), ['a', 'b']);
  const none = potsByTier(['x', 'y', 'z'], () => null, createRng('p'));
  assert.equal(none.length, 1);
  assert.equal(none[0].tier, null);
});

test('tabla de posiciones: puntos configurables (incluso negativos) y desempates', () => {
  const m = (h, a, hg, ag) => ({ homeId: h, awayId: a, result: { home: hg, away: ag } });
  const matches = [m('a', 'b', 2, 0), m('b', 'c', 1, 1), m('c', 'a', 0, 0), m('a', 'd', 1, 3), m('d', 'b', 0, 0), m('c', 'd', 2, 1)];
  const std = computeStandings(['a', 'b', 'c', 'd'], matches, { win: 3, draw: 1, loss: 0 });
  assert.deepEqual(std.map((r) => r.teamId), ['c', 'd', 'a', 'b']);
  assert.equal(std[0].points, 5);
  assert.deepEqual(std.map((r) => r.position), [1, 2, 3, 4]);
  const odd = computeStandings(['a', 'b', 'c', 'd'], matches, { win: 5, draw: 0, loss: -2 });
  const a = odd.find((r) => r.teamId === 'a');
  assert.equal(a.points, 5 + 0 + 0 - 2); // 1 victoria, 2 empates (0 pts) y 1 derrota (-2)
  assert.equal(a.gd, 3 - 3);
  // pendientes no cuentan
  assert.equal(computeStandings(['a', 'b'], [{ homeId: 'a', awayId: 'b', result: null }])[0].played, 0);
  // empate total: orden alfabético por nombre
  const tie = computeStandings(['x', 'y'], [], undefined, new Map([['x', 'Zeta'], ['y', 'Alfa']]));
  assert.deepEqual(tie.map((r) => r.teamId), ['y', 'x']);
});

test('tablas local y visitante cuentan solo los resultados de esa condición',()=>{
  const matches=[
    {homeId:'a',awayId:'b',result:{home:2,away:0}},
    {homeId:'b',awayId:'a',result:{home:3,away:1}},
    {homeId:'a',awayId:'c',result:null},
  ];
  const home=computeVenueStandings(['a','b','c'],matches,'home');
  const away=computeVenueStandings(['a','b','c'],matches,'away');
  assert.deepEqual(home.map(r=>[r.teamId,r.played,r.points]),[['b',1,3],['a',1,3],['c',0,0]]);
  assert.deepEqual(away.map(r=>[r.teamId,r.played,r.points]),[['c',0,0],['a',1,0],['b',1,0]]);
  assert.equal(computeStandings(['a','b','c'],matches).find(r=>r.teamId==='a').played,2);
});
