import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryBackend } from '../src/storage/memory.js';
import { Library } from '../src/storage/library.js';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createTeam } from '../src/core/teams.js';
import { adjustElo } from '../src/core/elo.js';
import { createPerson } from '../src/core/people.js';
import { movePerson } from '../src/core/transfers.js';
import { checkInvariants } from '../src/core/invariants.js';
import { activeTeams, membersOf, stintHistory, tierOf } from '../src/core/selectors.js';

test('persistencia: todo lo hecho se recupera al volver a abrir el universo', async () => {
  const { library, entry, session } = await newSession('Mi liga');
  const a = await session.run((s) => fullTeam(s, 'Racing', 560));
  const b = await session.run((s) => fullTeam(s, 'Boca', 640));
  const p = await session.run((s) => createPerson(s, { name: 'Maxi', role: 'delantero', teamId: a.id, description: 'Capitán' }));
  await session.run((s) => movePerson(s, p.id, b.id));
  await session.run((s) => adjustElo(s, 'team', a.id, -12.5));
  await session.close();

  const again = await library.open(entry.id);
  const s = again.state;
  assert.equal(s.meta.name, 'Mi liga');
  assert.equal(activeTeams(s).length, 2);
  assert.equal(s.teams.get(a.id).elo, 547.5);
  assert.equal(s.persons.get(p.id).description, 'Capitán');
  assert.deepEqual(stintHistory(s, p.id).map((x) => x.teamId), [a.id, b.id]);
  assert.ok(membersOf(s, b.id).some((m) => m.id === p.id));
  assert.equal(tierOf(s, b.id), 'S');
  assert.equal(s.meta.seq > 0, true);
  assert.deepEqual(checkInvariants(s), []);
});

test('universos totalmente independientes entre sí', async () => {
  const backend = new MemoryBackend();
  const library = new Library(backend);
  const u1 = await library.open((await library.create('Argentina')).id);
  const u2 = await library.open((await library.create('Mundial')).id);
  await u1.run((s) => fullTeam(s, 'River'));
  await u2.run((s) => createTeam(s, { name: 'River' })); // el mismo nombre en otro universo es válido
  await u2.run((s) => createTeam(s, { name: 'Otro' }));
  assert.equal(activeTeams(u1.state).length, 1);
  assert.equal(activeTeams(u2.state).length, 2);
  assert.notEqual(u1.state.meta.seed, u2.state.meta.seed);
  const list = await library.list();
  assert.equal(list.length, 2);
  assert.equal(list.find((e) => e.name === 'Argentina').summary.teams, 1);
  assert.equal(list.find((e) => e.name === 'Mundial').summary.teams, 2);
});

test('duplicar: copia exacta e independiente (la misma seed de simulación)', async () => {
  const { library, entry, session } = await newSession('Original');
  await session.run((s) => fullTeam(s, 'Equipo'));
  const copy = await library.duplicate(entry.id);
  assert.equal(copy.name, 'Original (copia)');
  const copySession = await library.open(copy.id);
  assert.equal(activeTeams(copySession.state).length, 1);
  assert.equal(copySession.state.meta.seed, session.state.meta.seed);
  await copySession.run((s) => createTeam(s, { name: 'Solo en la copia' }));
  assert.equal(activeTeams(session.state).length, 1);
  const reopened = await library.open(entry.id).catch((e) => e); // memoria: el bloqueo siempre está libre
  assert.equal(activeTeams(reopened.state).length, 1);
});

test('eliminar universo borra todos sus datos', async () => {
  const { backend, library, entry, session } = await newSession();
  await session.run((s) => fullTeam(s, 'A'));
  await session.close();
  await library.remove(entry.id);
  assert.equal((await library.list()).length, 0);
  assert.equal(await backend.loadUniverse(entry.id), null);
});

test('eliminar respeta el bloqueo del universo y lo libera aun si falla el borrado', async () => {
  const { backend, library, entry } = await newSession();
  backend.acquireLock = async () => null;
  await assert.rejects(() => library.remove(entry.id), { code: 'LOCKED' });
  assert.ok(await backend.loadUniverse(entry.id));
  let released = 0;
  backend.acquireLock = async () => () => { released++; };
  backend.deleteUniverse = async () => { throw new Error('Error de almacenamiento'); };
  await assert.rejects(() => library.remove(entry.id), /Error de almacenamiento/);
  assert.equal(released, 1);
  assert.equal((await library.list())[0].id, entry.id);
});

test('renombrar universo y validar nombres', async () => {
  const { library, entry } = await newSession('Viejo');
  await library.rename(entry.id, '  Nuevo   nombre ');
  assert.equal((await library.list())[0].name, 'Nuevo nombre');
  await assert.rejects(() => library.create('  '), { code: 'NAME_REQUIRED' });
});

test('una operación inválida no deja cambios a medias ni guarda nada', async () => {
  const { backend, entry, session } = await newSession();
  const t = await session.run((s) => createTeam(s, { name: 'Club' }));
  await session.run((s) => createPerson(s, { name: 'DT', role: 'dt', teamId: t.id }));
  await session.flush();
  const before = JSON.stringify(await backend.loadUniverse(entry.id));
  await assert.rejects(() => session.run((s) => createPerson(s, { name: 'DT2', role: 'dt', teamId: t.id })), { code: 'DT_EXISTS' });
  await session.flush();
  assert.equal(JSON.stringify(await backend.loadUniverse(entry.id)), before);
});

test('si el guardado falla, los cambios quedan pendientes y se reintentan', async () => {
  const { backend, entry, session } = await newSession();
  const original = backend.saveUniverse.bind(backend);
  backend.saveUniverse = async () => { throw new Error('disco lleno'); };
  // La operación vale igual: el guardado va en segundo plano y queda en error.
  await session.run((s) => createTeam(s, { name: 'Pendiente' }));
  await assert.rejects(() => session.flush(), /disco lleno/);
  assert.equal(session.status, 'error');
  backend.saveUniverse = original;
  await session.flush();
  assert.equal(session.status, 'saved');
  const saved = await backend.loadUniverse(entry.id);
  assert.equal(saved.teams.length, 1);
});

test('noticias: solo quedan las últimas 200 (también al abrir un universo viejo)', async () => {
  const { publish, newsroom, MAX_ARTICLES } = await import('../src/core/press.js');
  const { library, entry, session } = await newSession();
  await session.run((s) => { for (let i = 0; i < 250; i++) publish(s, 'n' + i, 'Figuras', 'Noticia ' + i, 'Cuerpo', null); });
  const desk = newsroom(session.state);
  assert.equal(MAX_ARTICLES, 200);
  assert.equal(desk.articles.length, 200);
  assert.equal(desk.articles[0].key, 'n50', 'se borraron las 50 más viejas');
  assert.equal(desk.articles.at(-1).key, 'n249');
  // Un universo guardado antes del tope, con 300 noticias: al abrirlo quedan 200.
  await session.run((s) => { for (let i = 0; i < 100; i++) newsroom(s).articles.push({ key: 'viejo' + i, title: 'x', body: 'x' }); s.touchMeta(); });
  await session.close();
  const reopened = await library.open(entry.id);
  assert.equal(newsroom(reopened.state).articles.length, 200);
  assert.equal(newsroom(reopened.state).articles.at(-1).key, 'viejo99');
  await reopened.close();
});
