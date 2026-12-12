import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { packMatch, unpackMatch, packRow, unpackRow, PLAYER_KEYS } from '../src/storage/compact.js';

async function played() {
  const { session, library, backend } = await newSession();
  const s = session.state;
  s.meta.seed = 'compacto';
  const teams = Array.from({ length: 6 }, (_, i) => fullTeam(s, 'Club ' + i, 450 + i * 30, 10));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  while (season.status === 'active') simulateMatchday(s, season.id);
  await session.flush();
  return { session, library, backend, s };
}

test('Un partido comprimido vuelve idéntico (ida y vuelta, también pasando por JSON)', async () => {
  const { s } = await played();
  const matches = [...s.matches.values()].filter((m) => m.report);
  assert.ok(matches.length > 20);
  for (const m of matches) {
    assert.deepStrictEqual(unpackMatch(structuredClone(packMatch(m))), m);
    assert.deepStrictEqual(unpackMatch(JSON.parse(JSON.stringify(packMatch(m)))), JSON.parse(JSON.stringify(m)));
    assert.ok(JSON.stringify(packMatch(m)).length < JSON.stringify(m).length * 0.55, 'pesa bastante menos');
  }
  const fixture = [...s.matches.values()].find((m) => !m.report);
  if (fixture) assert.equal(packMatch(fixture), fixture, 'los partidos sin jugar no se tocan');
});

test('Nunca se pierde nada: campos desconocidos, ceros, nulos y textos raros', () => {
  const odd = { id: 'p1', name: 'Raro', role: 'libero', goals: 0, red: null, xg: -0, nuevo: 'campo' };
  assert.deepStrictEqual(unpackRow(packRow(odd, PLAYER_KEYS), PLAYER_KEYS), odd);
  const normal = { id: 'p2', name: 'Común', role: 'delantero', goals: 2, red: null, xg: 0.31, minutes: 90 };
  assert.deepStrictEqual(unpackRow(packRow(normal, PLAYER_KEYS), PLAYER_KEYS), normal);
  assert.deepStrictEqual(unpackRow(packRow({ id: 'p3', role: 3 }, PLAYER_KEYS), PLAYER_KEYS), { id: 'p3', role: 3 });
});

test('Se guarda comprimido y se carga completo; exportar e importar no pierde nada', async () => {
  const { session, library, backend, s } = await played();
  const stored = [...backend.universes.get(s.meta.id).stores.matches.values()].filter((m) => m.report);
  assert.ok(stored.every((m) => m.report.$pk), 'en disco quedan comprimidos');
  const loaded = await backend.loadUniverse(s.meta.id);
  assert.equal(loaded.legacyMatches, 0);
  // En memoria se compara con el original exacto (el JSON convierte -0 en 0; el guardado comprimido no).
  // Comparado como JSON: lo guardado pasa por JSON/gzip y un -0 (delta de ELO) vuelve como 0, que es el mismo dato.
  for (const m of loaded.matches) assert.deepStrictEqual(JSON.parse(JSON.stringify(m)), JSON.parse(JSON.stringify(s.matches.get(m.id))));
  const file = await library.exportGame(s.meta.id);
  assert.ok(file.data.matches.filter((m) => m.report).every((m) => m.report.$pk), 'el archivo exportado va comprimido');
  const copy = await library.importGame(JSON.parse(JSON.stringify(file)), 'Copia');
  const reopened = await library.open(copy.id);
  for (const m of s.matches.values()) if (m.report) assert.deepStrictEqual(reopened.state.matches.get(m.id).report, JSON.parse(JSON.stringify(m.report)));
  await reopened.close();
  // Un archivo viejo (sin comprimir) se sigue importando igual.
  const old = { format: 'TuLigaza', version: 1, data: JSON.parse(JSON.stringify({ ...file.data, matches: [...s.matches.values()] })) };
  const fromOld = await library.importGame(old, 'Viejo');
  const opened = await library.open(fromOld.id);
  assert.equal(opened.state.matches.size, s.matches.size);
  await opened.close();
  await session.close();
});

test('Un universo guardado en el formato viejo se convierte al abrirlo, con backup antes', async () => {
  const { session, library, backend, s } = await played();
  await session.close();
  const u = backend.universes.get(s.meta.id);
  for (const [id, m] of u.stores.matches) u.stores.matches.set(id, unpackMatch(m, u.names)); // como estaba antes de esta versión
  const reports = [...s.matches.values()].filter((m) => m.report).map((m) => JSON.parse(JSON.stringify(m.report)));
  const before = (await backend.listBackups()).length;
  const reopened = await library.open(s.meta.id);
  assert.equal((await backend.listBackups()).length, before + 1, 'se hizo un backup antes de convertir');
  assert.ok([...u.stores.matches.values()].filter((m) => m.report).every((m) => m.report.$pk), 'quedaron comprimidos');
  // Comparado como JSON: un -0 (por ejemplo, un delta de ELO) vuelve como 0 y es el mismo dato.
  assert.deepStrictEqual(JSON.parse(JSON.stringify([...reopened.state.matches.values()].filter((m) => m.report).map((m) => m.report))), JSON.parse(JSON.stringify(reports)));
  await reopened.close();
  const again = await library.open(s.meta.id);
  assert.equal((await backend.listBackups()).length, before + 1, 'la conversión se hace una sola vez');
  await again.close();
});

async function seasons(n) {
  const { session, library, backend } = await newSession();
  const s = session.state;
  s.meta.seed = 'archivo';
  const teams = Array.from({ length: 4 }, (_, i) => fullTeam(s, 'Club ' + i, 450 + i * 30, 10));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const list = [];
  for (let k = 0; k < n; k++) {
    const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
    while (season.status === 'active') simulateMatchday(s, season.id);
    await session.flush();
    list.push(season);
  }
  return { session, library, backend, s, list };
}

test('Las temporadas viejas se archivan comprimidas y al cargar están todos los partidos, idénticos', async () => {
  const { session, library, backend, s, list } = await seasons(4);
  const archived = await backend.listArchives(s.meta.id);
  assert.deepEqual(archived.sort(), [list[0].id, list[1].id, list[2].id].sort(), 'se archivan todas menos la última');
  const loose = [...backend.universes.get(s.meta.id).stores.matches.values()];
  assert.ok(loose.every((m) => m.seasonId === list[3].id), 'los partidos archivados ya no están sueltos');
  const loaded = await backend.loadUniverse(s.meta.id);
  assert.equal(loaded.matches.length, s.matches.size);
  // Comparado como JSON: lo guardado pasa por JSON/gzip y un -0 (delta de ELO) vuelve como 0, que es el mismo dato.
  for (const m of loaded.matches) assert.deepStrictEqual(JSON.parse(JSON.stringify(m)), JSON.parse(JSON.stringify(s.matches.get(m.id))));
  await session.close();
  const reopened = await library.open(s.meta.id);
  assert.equal(reopened.state.matches.size, s.matches.size, 'al reabrir están todos');
  const file = await library.exportGame(s.meta.id);
  assert.equal(file.data.matches.length, s.matches.size, 'exportar incluye los archivados');
  await reopened.close();
});

test('Cambiar o borrar un partido archivado no pierde nada', async () => {
  const { session, backend, s, list } = await seasons(3);
  const old = [...s.matches.values()].find((m) => m.seasonId === list[0].id && m.report);
  old.report.attendance = 12345;
  s.put('matches', old);
  const gone = [...s.matches.values()].find((m) => m.seasonId === list[0].id && m.id !== old.id);
  s.remove('matches', gone.id);
  await session.flush();
  const loaded = await backend.loadUniverse(s.meta.id);
  assert.equal(loaded.matches.find((m) => m.id === old.id).report.attendance, 12345, 'gana la versión nueva');
  assert.ok(!loaded.matches.some((m) => m.id === gone.id), 'el borrado no reaparece');
  assert.equal(loaded.matches.length, s.matches.size);
  await session.close();
});

test('Si quedan copias sueltas de una temporada archivada, se vuelven a compactar', async () => {
  const { session, library, backend, s, list } = await seasons(3);
  const old = [...s.matches.values()].find((m) => m.seasonId === list[0].id && m.report);
  old.report.attendance = 777;
  s.put('matches', old);
  await session.flush();
  assert.ok(backend.universes.get(s.meta.id).stores.matches.has(old.id), 'el cambio queda suelto');
  await library.archiveOld(s.meta.id, s);
  assert.ok(!backend.universes.get(s.meta.id).stores.matches.has(old.id), 'y se vuelve a archivar');
  const loaded = await backend.loadUniverse(s.meta.id);
  assert.equal(loaded.matches.find((m) => m.id === old.id).report.attendance, 777);
  await session.close();
});

test('Nombres en diccionario: se cargan iguales aunque después se renombre o se borre a alguien', async () => {
  const { session, backend, s } = await played();
  const u = backend.universes.get(s.meta.id);
  const stored = [...u.stores.matches.values()].filter((m) => m.report);
  assert.ok(stored.every((m) => m.report.$pk === 3), 'los partidos sueltos usan el diccionario');
  assert.ok(JSON.stringify(stored).length < JSON.stringify([...s.matches.values()].filter((m) => m.report).map((m) => packMatch(m))).length, 'pesa menos que sin diccionario');
  const m = [...s.matches.values()].find((x) => x.report);
  const player = m.report.sides[0].players[0];
  const original = structuredClone(m);
  // Alguien renombra al jugador y se vuelve a guardar el partido: el partido conserva el nombre de ese momento.
  s.persons.get(player.id).name = 'Otro Nombre';
  s.put('persons', s.persons.get(player.id));
  const renamed = structuredClone(m);
  renamed.report.sides[0].players[0].name = 'Nombre Nuevo En El Partido';
  s.put('matches', renamed);
  await session.flush();
  const loaded = await backend.loadUniverse(s.meta.id);
  const back = loaded.matches.find((x) => x.id === m.id);
  assert.equal(back.report.sides[0].players[0].name, 'Nombre Nuevo En El Partido');
  for (const x of loaded.matches) if (x.id !== m.id) assert.deepStrictEqual(x, structuredClone(s.matches.get(x.id)));
  // Ida y vuelta con un diccionario propio, y un nombre raro (igual a la referencia) se guarda sin diccionario.
  const dict = {};
  assert.deepStrictEqual(unpackMatch(JSON.parse(JSON.stringify(packMatch(original, dict))), dict), JSON.parse(JSON.stringify(original)));
  const odd = structuredClone(original); odd.report.sides[0].players[0].name = 1;
  assert.deepStrictEqual(unpackMatch(packMatch(odd, {}), {}), odd);
  await session.close();
});
