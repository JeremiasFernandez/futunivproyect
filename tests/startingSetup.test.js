import test from 'node:test';
import assert from 'node:assert/strict';
import { startingSetup } from '../src/core/startingSetup.js';
import { importanceText } from '../src/core/importance.js';

test('una plantilla arranca sin los partidos ni goles de la partida original', () => {
  const life = { v: 1, traits: ['leal'], age: 24, mood: 60, bonds: { t1: 30 }, apps: 62, goals: 27, assists: 4, titles: 2, derbyGoals: 1,
    bench: 3, notes: [{ text: 'x' }], milestones: [{ text: 'Debutó' }], aged: ['s1'], agedYear: 3, lastSeq: 900, injury: { remaining: 2 } };
  const raw = { meta: { name: 'U', config: {} }, teams: [{ id: 't1', name: 'Club' }], persons: [{ id: 'p1', name: 'Jugador', role: 'delantero', life }],
    stints: [{ id: 'st1', personId: 'p1', teamId: 't1', toSeq: null }], competitions: [], seasons: [], matches: [], ties: [], transfers: [], assets: [] };
  const out = startingSetup(raw).persons[0].life;
  assert.deepEqual([out.apps, out.goals, out.assists, out.titles, out.milestones.length, out.notes.length], [0, 0, 0, 0, 0, 0]);
  assert.equal(out.injury, undefined); assert.equal(out.agedYear, undefined);
  assert.deepEqual(out.traits, ['leal']); assert.equal(out.age, 24); assert.equal(out.bonds.t1, 30);
  assert.equal(raw.persons[0].life.apps, 62); // no toca el original
});

test('la importancia se describe distinto en ligas y copas', () => {
  assert.doesNotMatch(importanceText(4, 'league'), /copa/i);
  assert.match(importanceText(4, 'cup'), /copa/i);
  assert.doesNotMatch(importanceText(3, 'cup'), /liga/i);
});
