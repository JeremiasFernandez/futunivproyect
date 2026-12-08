import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSession, throwsDomain } from './helpers.js';
import { createFriendClubs, ensureDefaultCompetitions, markIntroDone, needsIntro, readFriendNames } from '../src/core/universeStart.js';
import { startSeason } from '../src/core/seasons.js';

test('un universo nuevo arranca con Liga y Copa genéricas, una sola vez', async () => {
  const { session } = await newSession();
  const s = session.state;
  ensureDefaultCompetitions(s);
  ensureDefaultCompetitions(s);
  const comps = [...s.competitions.values()];
  assert.equal(comps.length, 2);
  assert.deepEqual(comps.map((c) => `${c.name}:${c.kind}`).sort(), ['Copa:knockout', 'Liga:league']);
});

test('se puede elegir solo Liga o solo Copa', async () => {
  for (const [format, kind] of [['league', 'league'], ['cup', 'knockout']]) {
    const { session } = await newSession();
    ensureDefaultCompetitions(session.state, format);
    assert.deepEqual([...session.state.competitions.values()].map((c) => c.kind), [kind]);
  }
  const { session } = await newSession();
  throwsDomain(() => ensureDefaultCompetitions(session.state, 'otra'), 'BAD_FORMAT');
});

test('amigos: cada nombre es un club de un solo jugador, con la temporada armada', async () => {
  const { session } = await newSession();
  const s = session.state;
  const { count, seasonIds } = createFriendClubs(s, ['Carlos', '  ', 'Juan', 'Mariana']);
  assert.equal(count, 3);
  const teams = [...s.teams.values()];
  assert.deepEqual(teams.map((t) => t.name).sort(), ['Carlos', 'Juan', 'Mariana']);
  assert.ok(teams.every((t) => t.soloPlayerId), 'cada amigo es un club de un jugador');
  assert.equal(s.competitions.size, 2);
  assert.equal(seasonIds.length, 2);
  for (const id of seasonIds) {
    assert.deepEqual([...s.seasons.get(id).participantIds].sort(), teams.map((t) => t.id).sort());
    startSeason(s, id); // se puede jugar sin tocar nada más
    assert.notEqual(s.seasons.get(id).status, 'setup');
  }
});

test('amigos: solo Copa crea una sola competición', async () => {
  const { session } = await newSession();
  const { seasonIds } = createFriendClubs(session.state, ['Ana', 'Beto'], 'cup');
  assert.equal(seasonIds.length, 1);
  assert.deepEqual([...session.state.competitions.values()].map((c) => c.kind), ['knockout']);
});

test('amigos: hacen falta al menos 2 nombres distintos', async () => {
  const { session } = await newSession();
  throwsDomain(() => createFriendClubs(session.state, ['  ', '']), 'NAME_REQUIRED');
  throwsDomain(() => createFriendClubs(session.state, ['Solo']), 'BAD_FRIENDS');
  throwsDomain(() => createFriendClubs(session.state, ['Juan', 'juan ', 'Ana']), 'BAD_FRIENDS');
  assert.equal(session.state.teams.size, 0);
  assert.equal(session.state.competitions.size, 0);
});

test('readFriendNames avisa los repetidos sin importar mayúsculas ni tildes', () => {
  const r = readFriendNames(['Martín', 'martin', '  Ana  ', 'Ana']);
  assert.deepEqual(r.names, ['Martín', 'Ana']);
  assert.deepEqual(r.repeated, ['Martín', 'Ana']);
  assert.match(r.error, /repetidos/);
  assert.equal(readFriendNames(['A', 'B']).error, null);
});

test('la introducción se muestra hasta que se responde', async () => {
  const { session } = await newSession();
  assert.equal(needsIntro(session.state), true);
  markIntroDone(session.state);
  assert.equal(session.state.meta.introDone, true);
  assert.equal(needsIntro(session.state), false);
});
