import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { playFriendly, friendliesOf, deleteFriendly, randomFriendlyPair } from '../src/core/friendlies.js';
import { createCompetition } from '../src/core/competitions.js';
import { sortedCompetitions, setCompSort, moveCompetition } from '../src/core/compOrder.js';
import { setImportance } from '../src/core/importance.js';

test('los amistosos solo mueven el ELO de los clubes y respetan el desempate elegido', async () => {
  const { session } = await newSession(); const s = session.state;
  const [a, b] = [fullTeam(s, 'A', 500), fullTeam(s, 'B', 500)];
  const snap = () => JSON.stringify({ persons: [...s.persons.values()].map((p) => [p.id, p.elo]), matches: s.matches.size });
  const before = snap();
  const sum = () => s.teams.get(a.id).elo + s.teams.get(b.id).elo;
  const total = sum();
  let golden = 0, drawn = 0, pens = 0;
  for (let i = 0; i < 120; i++) {
    const f = playFriendly(s, { homeId: a.id, awayId: b.id, rule: ['draw', 'pens', 'extra_pens', 'golden'][i % 4] });
    const r = f.result;
    if (f.rule === 'draw' && r.home === r.away) drawn++;
    if (f.rule !== 'draw') assert.ok(r.home !== r.away || r.pens, 'con desempate siempre hay ganador');
    if (f.rule === 'golden' && r.golden) { golden++; assert.ok(r.golden >= 91 && r.golden <= 120); assert.equal(Math.abs(r.home - r.away), 1); }
    if (r.pens) pens++;
    assert.equal(f.goals.length, r.home + r.away);
    // ELO: suma cero, a mitad de peso, y el que gana en los 90/120 nunca pierde puntos.
    assert.ok(Math.abs(f.elo[0] + f.elo[1]) < 0.02);
    if (r.home > r.away) assert.ok(f.elo[0] > 0);
    assert.equal(f.match.report.sides[0].eloAfter, s.teams.get(a.id).elo);
    assert.equal(f.match.result.home, r.home);
  }
  assert.ok(pens > 0 && drawn > 0);
  assert.equal(snap(), before); // ni jugadores ni partidos oficiales
  assert.ok(Math.abs(sum() - total) < 1);
  assert.ok(!('match' in JSON.parse(JSON.stringify(friendliesOf(s)[0]))), 'el partido de la transmisión no se guarda');
  assert.equal(friendliesOf(s).length, 60); // se guardan los últimos 60
  deleteFriendly(s, friendliesOf(s)[0].id);
  assert.equal(friendliesOf(s).length, 59);
  assert.throws(() => playFriendly(s, { homeId: a.id, awayId: a.id }));
});

test('las competiciones se ordenan por importancia, recientes o a mano', async () => {
  const { session } = await newSession(); const s = session.state;
  const [x, y, z] = ['Copa chica', 'Liga', 'Libertadores'].map((name, i) => createCompetition(s, { name, kind: i === 1 ? 'league' : 'knockout' }));
  setImportance(s, z.id, 5); setImportance(s, x.id, 1);
  assert.deepEqual(sortedCompetitions(s).map((c) => c.name), ['Copa chica', 'Liga', 'Libertadores']);
  setCompSort(s, 'importance');
  assert.equal(sortedCompetitions(s)[0].name, 'Libertadores');
  setCompSort(s, 'recent');
  assert.equal(sortedCompetitions(s)[0].name, 'Libertadores');
  moveCompetition(s, x.id, -1);
  assert.equal(s.meta.compSort, 'custom');
  assert.deepEqual(sortedCompetitions(s).map((c) => c.name), ['Libertadores', 'Copa chica', 'Liga']);
});

test('amistoso aleatorio: dos clubes distintos que pueden jugar', async () => {
  const { session } = await newSession(); const s = session.state;
  const teams = ['A', 'B', 'C'].map((n) => fullTeam(s, n, 500));
  const seen = new Set();
  let k = 0;
  const rand = () => [0.1, 0.9, 0.5, 0.2, 0.7, 0.4][k++ % 6];
  for (let i = 0; i < 6; i++) {
    const { homeId, awayId } = randomFriendlyPair(s, rand);
    assert.notEqual(homeId, awayId);
    seen.add(homeId); seen.add(awayId);
  }
  assert.equal(seen.size, 3);
  teams[2].archived = true;
  for (let i = 0; i < 5; i++) assert.ok(!Object.values(randomFriendlyPair(s)).includes(teams[2].id));
  teams[1].archived = true;
  assert.throws(() => randomFriendlyPair(s), /al menos dos clubes/);
});
