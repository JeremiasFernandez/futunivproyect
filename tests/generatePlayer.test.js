import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createTeam } from '../src/core/teams.js';
import { createPerson } from '../src/core/people.js';
import { movePerson } from '../src/core/transfers.js';
import { convertSolo } from '../src/core/soloTeams.js';
import { openStint } from '../src/core/stints.js';
import { membersOf, squadSize, squadFull, SQUAD_LIMIT } from '../src/core/selectors.js';
import { lifeOf } from '../src/core/lives.js';
import { generatePlayerForTeam, canGeneratePlayer, nextGeneratedRole } from '../src/core/decisions.js';
import { DEFAULT_ELO } from '../src/core/constants.js';

const roles = (s, teamId) => membersOf(s, teamId).filter((p) => p.life).map((p) => p.role);

test('el primer jugador de un club sin arqueros es arquero', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Vacío' });
  const first = generatePlayerForTeam(s, t.id);
  assert.equal(first.role, 'arquero');
  // Aunque ya tenga jugadores de campo.
  const u = createTeam(s, { name: 'Sin arquero' });
  for (let i = 0; i < 6; i++) createPerson(s, { name: `Del ${i}`, role: 'delantero', teamId: u.id });
  assert.equal(generatePlayerForTeam(s, u.id).role, 'arquero');
});

test('el puesto siguiente sigue lo que falta (2-5-5-4) y, cubierto, va al de menos jugadores', async () => {
  assert.equal(nextGeneratedRole([{ role: 'arquero' }]), 'defensor'); // faltan 5 defensores y 5 medios: gana el orden
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Club' });
  const made = Array.from({ length: 16 }, () => generatePlayerForTeam(s, t.id).role);
  const count = (r) => made.filter((x) => x === r).length;
  assert.deepEqual([count('arquero'), count('defensor'), count('mediocampista'), count('delantero')], [2, 5, 5, 4], 'llega al ideal');
  assert.equal(made[0], 'arquero');
  // Con el ideal cubierto: el puesto con menos jugadores (arquero, con 2).
  assert.equal(generatePlayerForTeam(s, t.id).role, 'arquero');
});

test('tope de 25: el generador, las altas y los fichajes se frenan; el botón queda deshabilitado', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Lleno' });
  while (squadSize(s, t.id) < SQUAD_LIMIT) generatePlayerForTeam(s, t.id);
  assert.equal(squadSize(s, t.id), 25);
  assert.equal(squadFull(s, t.id), true);
  assert.equal(canGeneratePlayer(s, t), false);
  throwsDomain(() => generatePlayerForTeam(s, t.id), 'SQUAD_FULL');
  throwsDomain(() => createPerson(s, { name: 'Otro', role: 'delantero', teamId: t.id }), 'SQUAD_FULL');
  const free = createPerson(s, { name: 'Libre', role: 'delantero' });
  throwsDomain(() => movePerson(s, free.id, t.id), 'SQUAD_FULL');
  createPerson(s, { name: 'Profe', role: 'dt', teamId: t.id }); // el DT no cuenta
  // El botón usa la misma regla y lo dice claro.
  const ui = readFileSync(new URL('../src/ui/views/teamProfile.js', import.meta.url), 'utf8');
  assert.match(ui, /Plantel completo: \$\{SQUAD_LIMIT\} jugadores/);
  assert.match(ui, /disabled: full \? true : null/);
});

test('universo viejo con más de 25: nadie se va, solo se bloquean las altas', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = fullTeam(s, 'Viejo', 500, 20);
  for (let i = 0; i < 6; i++) openStint(s, createPerson(s, { name: `Viejo ${i}`, role: 'defensor' }), t.id, 'created');
  assert.equal(squadSize(s, t.id), 27);
  assert.equal(canGeneratePlayer(s, t), false);
  throwsDomain(() => generatePlayerForTeam(s, t.id), 'SQUAD_FULL');
  assert.equal(squadSize(s, t.id), 27);
});

test('los nombres no se repiten y el jugador queda igual que uno creado a mano', async () => {
  const { session } = await newSession();
  const s = session.state;
  const teams = ['A', 'B', 'C'].map((n) => createTeam(s, { name: 'Club ' + n }));
  const made = teams.flatMap((t) => Array.from({ length: 25 }, () => generatePlayerForTeam(s, t.id)));
  const names = [...s.persons.values()].map((p) => p.name);
  assert.equal(new Set(names).size, names.length, 'sin nombres repetidos en el universo');
  for (const p of made.slice(0, 10)) {
    assert.equal(p.elo, DEFAULT_ELO);
    const life = lifeOf(s, p);
    assert.ok(life.traits.length >= 2, 'rasgos de nacimiento');
    assert.ok(life.age >= 17 && life.age <= 32);
    assert.ok(Number.isFinite(life.mood));
    assert.ok(Object.keys(life.bonds).length === 1, 'vínculo con su club');
  }
});

test('reproducible: misma semilla, mismos jugadores', async () => {
  const run = async () => {
    const { session } = await newSession();
    const s = session.state;
    s.meta.seed = 'generar-fijo';
    const t = createTeam(s, { name: 'Club' });
    t.id = 't_fijo'; // los ids son al azar; para comparar se fija el del club
    s.teams.set('t_fijo', t);
    return Array.from({ length: 8 }, () => generatePlayerForTeam(s, 't_fijo')).map((p) => `${p.name}|${p.role}`);
  };
  assert.deepEqual(await run(), await run());
});

test('clubes de jugador único: no se genera', async () => {
  const { session } = await newSession();
  const s = session.state;
  const solo = createTeam(s, { name: 'Solito' });
  convertSolo(s, solo.id);
  assert.equal(canGeneratePlayer(s, s.teams.get(solo.id)), false);
  throwsDomain(() => generatePlayerForTeam(s, solo.id), 'SOLO_TEAM');
});

test('persistencia: los generados sobreviven a guardar, exportar e importar; un universo viejo genera sin problema', async () => {
  const { session, library, entry } = await newSession();
  const t = await session.run((s) => createTeam(s, { name: 'Guardado' }));
  const made = [];
  for (let i = 0; i < 3; i++) made.push(await session.run((s) => generatePlayerForTeam(s, t.id)));
  await session.close();
  const again = await library.open(entry.id);
  assert.deepEqual(roles(again.state, t.id).length, 3);
  assert.equal(again.state.teams.get(t.id).generated, 3);
  const file = await library.exportGame(entry.id);
  // Universo viejo: el club no tiene contador.
  for (const team of file.data.teams) delete team.generated;
  const copy = await library.open((await library.importGame(file, 'Copia')).id);
  for (const p of made) assert.equal(copy.state.persons.get(p.id)?.name, p.name);
  const extra = await copy.run((s) => generatePlayerForTeam(s, t.id));
  assert.ok(!made.some((p) => p.name === extra.name), 'el nombre nuevo no choca con los existentes');
  assert.equal(copy.state.teams.get(t.id).generated, 1);
});
