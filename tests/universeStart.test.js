import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSession } from './helpers.js';
import { createFriendClubs, ensureDefaultCompetitions, markIntroDone } from '../src/core/universeStart.js';
import { throwsDomain } from './helpers.js';

test('un universo nuevo arranca con Liga y Copa genéricas, una sola vez', async () => {
  const { session } = await newSession();
  const s = session.state;
  ensureDefaultCompetitions(s);
  ensureDefaultCompetitions(s);
  const comps = [...s.competitions.values()];
  assert.equal(comps.length, 2);
  assert.deepEqual(comps.map((c) => `${c.name}:${c.kind}`).sort(), ['Copa:knockout', 'Liga:league']);
});

test('amigos: cada nombre es un club de un solo jugador y hay Liga y Copa', async () => {
  const { session } = await newSession();
  const s = session.state;
  const n = createFriendClubs(s, ['Carlos', '  ', 'Juan', 'Mariana']);
  assert.equal(n, 3);
  const teams = [...s.teams.values()];
  assert.deepEqual(teams.map((t) => t.name).sort(), ['Carlos', 'Juan', 'Mariana']);
  assert.ok(teams.every((t) => t.soloPlayerId), 'cada amigo es un club de un jugador');
  assert.equal([...s.competitions.values()].length, 2);
});

test('amigos: sin nombres no crea nada', async () => {
  const { session } = await newSession();
  throwsDomain(() => createFriendClubs(session.state, ['  ', '']), 'NAME_REQUIRED');
  assert.equal(session.state.teams.size, 0);
});

test('markIntroDone deja la marca en el universo', async () => {
  const { session } = await newSession();
  markIntroDone(session.state);
  assert.equal(session.state.meta.introDone, true);
});
