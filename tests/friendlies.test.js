import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { playFriendly, friendliesOf, deleteFriendly } from '../src/core/friendlies.js';
import { createCompetition } from '../src/core/competitions.js';
import { sortedCompetitions, setCompSort, moveCompetition } from '../src/core/compOrder.js';
import { setImportance } from '../src/core/importance.js';

test('los amistosos no cuentan para nada y respetan el desempate elegido', async () => {
  const { session } = await newSession(); const s = session.state;
  const [a, b] = [fullTeam(s, 'A', 500), fullTeam(s, 'B', 500)];
  const before = JSON.stringify({ teams: [...s.teams.values()], persons: [...s.persons.values()].map((p) => [p.id, p.elo]), matches: s.matches.size });
  let golden = 0, drawn = 0, pens = 0;
  for (let i = 0; i < 120; i++) {
    const f = playFriendly(s, { homeId: a.id, awayId: b.id, rule: ['draw', 'pens', 'extra_pens', 'golden'][i % 4] });
    const r = f.result;
    if (f.rule === 'draw' && r.home === r.away) drawn++;
    if (f.rule !== 'draw') assert.ok(r.home !== r.away || r.pens, 'con desempate siempre hay ganador');
    if (f.rule === 'golden' && r.golden) { golden++; assert.ok(r.golden >= 91 && r.golden <= 120); assert.equal(Math.abs(r.home - r.away), 1); }
    if (r.pens) pens++;
    assert.equal(f.goals.length, r.home + r.away);
  }
  assert.ok(pens > 0 && drawn > 0);
  assert.equal(JSON.stringify({ teams: [...s.teams.values()], persons: [...s.persons.values()].map((p) => [p.id, p.elo]), matches: s.matches.size }), before);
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
