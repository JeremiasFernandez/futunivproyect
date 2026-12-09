import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { createPerson } from '../src/core/people.js';
import { lifeOf } from '../src/core/lives.js';
import { createRng } from '../src/core/prng.js';
import { winlessLimit } from '../src/core/coaches.js';
import { pickFanClub, settleFan, settleFans, chooseFanClub, isDevoted, FAN_LEVEL_ODDS, LONG_STAY, FAN_PATIENCE } from '../src/core/fanClubs.js';
import { coachDuels, coachHeadToHead, coachSecondaries, setCoachRival, seasonCoaches } from '../src/core/coachRivals.js';

async function world(n = 4) {
  const { session, library, entry } = await newSession();
  const s = session.state;
  s.meta.seed = 'hinchas';
  Object.assign(s.meta.config, { departures: 'off', injuries: false, coachStability: 'off' });
  const teams = Array.from({ length: n }, (_, i) => fullTeam(s, 'Club ' + i, 450 + i * 40, 8));
  const coaches = teams.map((t, i) => createPerson(s, { name: 'DT ' + i, role: 'dt', teamId: t.id }));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const play = () => {
    const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
    while (season.status === 'active') simulateMatchday(s, season.id);
    return season;
  };
  return { s, session, library, entry, teams, coaches, play };
}

test('Al azar: el nivel del club pesa según las probabilidades pedidas', () => {
  const pool = [5, 4, 3, 2, 1].flatMap((level) => [0, 1, 2].map((i) => ({ id: `n${level}-${i}`, level })));
  const count = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const N = 20000;
  for (let i = 0; i < N; i++) count[pickFanClub(pool, createRng('x' + i)).slice(1, 2)]++;
  for (const [level, odds] of Object.entries(FAN_LEVEL_ODDS)) assert.ok(Math.abs(count[level] / N - odds) < 0.015, `nivel ${level}: ${count[level] / N}`);
  // Si no hay clubes de algún nivel, se reparte entre los que hay.
  const only = pool.filter((c) => c.level <= 2);
  for (let i = 0; i < 200; i++) assert.ok(['n2', 'n1'].includes(pickFanClub(only, createRng('y' + i)).slice(0, 2)));
});

test('Todos eligen club; el de inferiores es hincha de su club y el del azar no cambia solo', async () => {
  const { s, teams, play } = await world();
  const pibe = createPerson(s, { name: 'Pibe', role: 'delantero', teamId: teams[2].id });
  lifeOf(s, pibe).youth = teams[2].id;
  play();
  for (const p of s.persons.values()) if (p.role !== 'presidente') assert.ok(p.fan?.teamId, `${p.name} eligió`);
  assert.deepEqual([pibe.fan.teamId, pibe.fan.why], [teams[2].id, 'inferiores']);
  const someone = [...s.persons.values()].find((p) => p.fan?.why === 'azar');
  const before = { ...someone.fan };
  play();
  assert.equal(someone.fan.teamId, before.teamId);
  assert.equal(someone.fan.why, 'azar');
});

test('Leyenda o 6 temporadas en un club lo hacen hincha de ese club, y ya no cambia', async () => {
  const { s, teams, play } = await world();
  play();
  const p = [...s.persons.values()].find((x) => x.role === 'delantero' && x.fan?.why === 'azar');
  const legendOf = teams.find((t) => t.id !== p.fan.teamId);
  p.life.bonds[legendOf.id] = 300;
  settleFans(s);
  assert.deepEqual([p.fan.teamId, p.fan.why], [legendOf.id, 'leyenda']);
  const other = teams.find((t) => t.id !== legendOf.id);
  p.life.bonds[other.id] = 400;
  settleFans(s);
  assert.equal(p.fan.teamId, legendOf.id, 'ya no cambia');
  // Tiempo: los que siguen en la misma etapa del club después de LONG_STAY ligas.
  const stint = (x) => s.index().stintsByPerson.get(x.id)?.find((st) => st.toSeq == null);
  const start = new Map([...s.persons.values()].filter((x) => x.role === 'delantero' && x !== p && stint(x)).map((x) => [x.id, stint(x).id]));
  for (let i = 1; i < LONG_STAY; i++) play();
  const stayed = [...start].map(([id, sid]) => s.persons.get(id)).filter((x) => stint(x)?.id === start.get(x.id));
  assert.ok(stayed.length > 0);
  for (const x of stayed) {
    assert.ok(['tiempo', 'leyenda'].includes(x.fan.why), `${x.name}: ${x.fan.why}`);
    if (x.fan.why === 'tiempo') assert.equal(x.fan.teamId, stint(x).teamId);
  }
});

test('Elegido a mano no cambia nunca; "que lo elija solo" vuelve a las reglas', async () => {
  const { s, teams, play } = await world();
  play();
  const p = [...s.persons.values()].find((x) => x.role === 'delantero');
  chooseFanClub(s, p.id, teams[3].id);
  p.life.bonds[teams[0].id] = 300;
  settleFans(s);
  assert.deepEqual([p.fan.teamId, p.fan.why], [teams[3].id, 'manual']);
  chooseFanClub(s, p.id, null);
  assert.deepEqual([p.fan.teamId, p.fan.why], [teams[0].id, 'leyenda']);
  throwsDomain(() => chooseFanClub(s, p.id, 'nope'), 'BAD_TEAM');
});

test('El DT hincha (o leyenda) del club que dirige tiene más paciencia', async () => {
  const { s, teams, coaches, play } = await world();
  play();
  const dt = coaches[1], team = teams[1];
  dt.fan = { teamId: teams[0].id, why: 'manual', seq: 0 };
  const base = winlessLimit(s, team.id, 'normal', dt);
  assert.equal(isDevoted(dt, team.id), false);
  dt.fan.teamId = team.id;
  assert.equal(winlessLimit(s, team.id, 'normal', dt), base + FAN_PATIENCE);
  dt.fan.teamId = teams[0].id;
  dt.coachLife.bonds[team.id] = 300; // leyenda como DT
  assert.equal(winlessLimit(s, team.id, 'normal', dt), base + FAN_PATIENCE);
});

test('Clásicos de DT: historial contra cada DT, clásico principal de a dos y DT en la tabla', async () => {
  const { s, teams, coaches, play } = await world();
  const season = play();
  const rows = coachHeadToHead(s, coaches[0].id);
  assert.equal(rows.length, 3);
  for (const r of rows) {
    assert.equal(r.played, 2, 'ida y vuelta');
    const back = coachHeadToHead(s, r.id).find((x) => x.id === coaches[0].id);
    assert.deepEqual([back.wins, back.draws, back.losses], [r.losses, r.draws, r.wins]);
    assert.equal(r.diff, r.wins - r.losses);
  }
  assert.deepEqual(coachSecondaries(s, coaches[0].id), [], 'desde 3 cruces');
  play();
  assert.equal(coachSecondaries(s, coaches[0].id).length, 2);
  assert.equal(coachDuels(s).get(coaches[0].id).get(coaches[1].id).logs.length, 4);
  setCoachRival(s, coaches[0].id, coaches[1].id);
  assert.equal(coaches[1].coachRivalId, coaches[0].id);
  assert.ok(!coachSecondaries(s, coaches[0].id).includes(coaches[1].id));
  setCoachRival(s, coaches[2].id, coaches[1].id);
  assert.equal(coaches[0].coachRivalId, undefined, 'se desarma la pareja vieja');
  throwsDomain(() => setCoachRival(s, coaches[0].id, coaches[0].id), 'BAD_RIVAL');
  const at = seasonCoaches(s, season);
  teams.forEach((t, i) => assert.equal(at.get(t.id), coaches[i].id));
});

test('Club del corazón y clásico de DT sobreviven a guardar, exportar e importar', async () => {
  const { s, session, library, entry, coaches, play } = await world();
  play();
  setCoachRival(s, coaches[0].id, coaches[1].id);
  const fans = Object.fromEntries([...s.persons.values()].map((p) => [p.id, p.fan ?? null]));
  await session.close();
  const file = await library.exportGame(entry.id);
  const copy = await library.open((await library.importGame(JSON.parse(JSON.stringify(file)), 'Copia')).id);
  for (const [id, fan] of Object.entries(fans)) assert.deepEqual(copy.state.persons.get(id).fan ?? null, fan);
  assert.equal(copy.state.persons.get(coaches[0].id).coachRivalId, coaches[1].id);
});
