import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { MemoryBackend } from '../src/storage/memory.js';
import { Library } from '../src/storage/library.js';
import { createTeam, updateTeam } from '../src/core/teams.js';
import { createPerson, updatePerson } from '../src/core/people.js';
import { adjustElo, applyEloChanges, teamEloDelta, playerEloDelta, expectedScore, eloLevel } from '../src/core/elo.js';
import { checkInvariants } from '../src/core/invariants.js';
import { DEFAULT_ELO } from '../src/core/constants.js';

test('equipos y jugadores nuevos arrancan en 500', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Nuevo' });
  const p = createPerson(s, { name: 'Jugador', role: 'delantero', teamId: t.id });
  const dt = createPerson(s, { name: 'DT', role: 'dt', teamId: t.id });
  assert.equal(DEFAULT_ELO, 500);
  assert.equal(t.elo, 500);
  assert.equal(p.elo, 500);
  assert.equal(dt.elo, null); // el cuerpo técnico y la directiva no tienen ELO
});

test('el ELO no se puede editar a mano por ninguna vía', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Club' });
  const p = createPerson(s, { name: 'Jugador', role: 'defensor', teamId: t.id });
  throwsDomain(() => createTeam(s, { name: 'X', elo: 700 }), 'ELO_LOCKED');
  throwsDomain(() => updateTeam(s, t.id, { elo: 700 }), 'ELO_LOCKED');
  throwsDomain(() => updateTeam(s, t.id, { rating: 700 }), 'ELO_LOCKED');
  throwsDomain(() => createPerson(s, { name: 'Y', role: 'defensor', elo: 700 }), 'ELO_LOCKED');
  throwsDomain(() => createPerson(s, { name: 'Y', role: 'defensor', overall: 99 }), 'ELO_LOCKED');
  throwsDomain(() => updatePerson(s, p.id, { elo: 700 }), 'ELO_LOCKED');
  assert.equal(s.teams.get(t.id).elo, 500);
  assert.equal(s.persons.get(p.id).elo, 500);
});

test('equipo: cambios chicos, de suma cero, y mayores ante sorpresas', () => {
  const draw = teamEloDelta({ eloHome: 500, eloAway: 500, goalsHome: 1, goalsAway: 1, neutral: true });
  assert.deepEqual(draw, { home: 0, away: 0 });
  const win = teamEloDelta({ eloHome: 500, eloAway: 500, goalsHome: 1, goalsAway: 0, neutral: true });
  assert.equal(win.home, 4);
  assert.equal(win.home + win.away, 0);
  const upset = teamEloDelta({ eloHome: 400, eloAway: 700, goalsHome: 1, goalsAway: 0 });
  const expected = teamEloDelta({ eloHome: 700, eloAway: 400, goalsHome: 1, goalsAway: 0 });
  assert.ok(upset.home > expected.home * 3, 'ganar siendo muy inferior suma bastante más');
  const rout = teamEloDelta({ eloHome: 500, eloAway: 500, goalsHome: 6, goalsAway: 0, neutral: true });
  assert.ok(rout.home > win.home && rout.home < win.home * 1.6, 'la goleada suma algo más, no desmedido');
  // ni siquiera la peor sorpresa produce saltos dramáticos
  for (const [a, b] of [[0, 2000], [2000, 0], [500, 500]]) {
    for (const [gh, ga] of [[0, 9], [9, 0], [3, 3]]) {
      const d = teamEloDelta({ eloHome: a, eloAway: b, goalsHome: gh, goalsAway: ga });
      assert.ok(Math.abs(d.home) <= 12);
    }
  }
});

test('equipo: la localía pesa (ganar de local es menos sorpresivo)', () => {
  const home = teamEloDelta({ eloHome: 500, eloAway: 500, goalsHome: 1, goalsAway: 0 });
  const neutral = teamEloDelta({ eloHome: 500, eloAway: 500, goalsHome: 1, goalsAway: 0, neutral: true });
  assert.ok(home.home < neutral.home);
});

test('equipo: tras una racha de resultados normales el ELO se mueve de a poco', () => {
  let elo = 500;
  let rival = 500;
  for (let i = 0; i < 10; i++) {
    const d = teamEloDelta({ eloHome: elo, eloAway: rival, goalsHome: 2, goalsAway: 1 });
    elo += d.home;
    rival += d.away;
  }
  assert.ok(elo > 500 && elo < 540, `10 victorias seguidas ≈ +${(elo - 500).toFixed(1)}`);
});

test('jugador: depende de su desempeño individual y de los minutos', () => {
  const base = { elo: 500, opponentAvgElo: 500, minutes: 90 };
  assert.equal(playerEloDelta({ ...base, matchRating: 6 }), 0); // rendimiento normal
  assert.ok(playerEloDelta({ ...base, matchRating: 9 }) > 0);
  assert.ok(playerEloDelta({ ...base, matchRating: 3 }) < 0);
  assert.equal(playerEloDelta({ ...base, matchRating: 10 }), 20);
  assert.equal(playerEloDelta({ ...base, matchRating: 0 }), -20);
  const half = playerEloDelta({ ...base, matchRating: 9, minutes: 45 });
  assert.ok(Math.abs(half - playerEloDelta({ ...base, matchRating: 9 }) / 2) < 0.011);
  assert.equal(playerEloDelta({ ...base, matchRating: 10, minutes: 0 }), 0);
  // el mismo rendimiento vale más contra un rival más fuerte
  const vsStrong = playerEloDelta({ ...base, opponentAvgElo: 700, matchRating: 7 });
  const vsWeak = playerEloDelta({ ...base, opponentAvgElo: 300, matchRating: 7 });
  assert.ok(vsStrong > vsWeak);
});

test('adjustElo es la única vía: persiste, redondea y no baja de cero', async () => {
  const { session } = await newSession();
  const { id: teamId } = await session.run((s) => fullTeam(s, 'Club'));
  const player = [...session.state.persons.values()][1];
  await session.run((s) => applyEloChanges(s, [{ kind: 'team', id: teamId, delta: 3.456 }, { kind: 'player', id: player.id, delta: -1.2 }]));
  assert.equal(session.state.teams.get(teamId).elo, 503.46);
  assert.equal(session.state.persons.get(player.id).elo, 498.8);
  await session.run((s) => adjustElo(s, 'team', teamId, -9999));
  assert.equal(session.state.teams.get(teamId).elo, 0);
  throwsDomain(() => adjustElo(session.state, 'team', teamId, NaN), 'BAD_ELO');
  const coach = await session.run((s) => createPerson(s, { name: 'DT', role: 'dt', teamId }));
  throwsDomain(() => adjustElo(session.state, 'player', coach.id, 1), 'BAD_ELO_TARGET');
  assert.deepEqual(checkInvariants(session.state), []);
});

test('un jugador conserva su ELO aunque cambie de club o de rol', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Club' });
  const p = createPerson(s, { name: 'Veterano', role: 'defensor', teamId: t.id });
  adjustElo(s, 'player', p.id, 87.5);
  updatePerson(s, p.id, { role: 'ayudante_dt' });
  assert.equal(s.persons.get(p.id).elo, 587.5);
  updatePerson(s, p.id, { role: 'mediocampista' });
  assert.equal(s.persons.get(p.id).elo, 587.5);
  const aux = createPerson(s, { name: 'Ayudante', role: 'ayudante_dt', teamId: t.id });
  assert.equal(aux.elo, null);
  updatePerson(s, aux.id, { role: 'delantero' });
  assert.equal(s.persons.get(aux.id).elo, 500); // primera vez como jugador
});

test('eloLevel: nivel cada 100 y progreso hacia el siguiente', () => {
  assert.deepEqual(eloLevel(500), { level: 5, into: 0, size: 100, pct: 0 });
  assert.equal(eloLevel(587.5).level, 5);
  assert.equal(eloLevel(587.5).pct, 88);
  assert.equal(eloLevel(600).level, 6);
  assert.ok(expectedScore(600, 500) > 0.5);
});

test('migración v1 -> v3: ELO en 500, sin rating ni overall, colecciones nuevas, y se guarda', async () => {
  const backend = new MemoryBackend();
  const library = new Library(backend);
  const meta = { id: 'u_old', name: 'Viejo', seed: 'AAAA-BBBB-CCCC', schemaVersion: 1, seq: 4, createdAt: 1, config: { initialRating: 1500 } };
  await backend.saveUniverse('u_old', {
    meta,
    put: {
      teams: [{ id: 't1', name: 'Racing', imageId: null, rating: 1734, archived: false, createdSeq: 1 }],
      persons: [
        { id: 'p1', name: 'Arq', role: 'arquero', roleLabel: null, overall: 88, description: '', imageId: null, archived: false, createdSeq: 2 },
        { id: 'p2', name: 'DT', role: 'dt', roleLabel: null, overall: null, description: '', imageId: null, archived: false, createdSeq: 3 },
      ],
      stints: [], transfers: [], assets: [],
    },
    del: {},
  });
  await backend.putLibraryEntry({ id: 'u_old', name: 'Viejo', createdAt: 1, updatedAt: 1, summary: { teams: 1, players: 1, members: 2 } });
  const session = await library.open('u_old');
  assert.equal(session.state.meta.schemaVersion, 3);
  assert.equal(session.state.competitions.size, 0);
  assert.equal(session.state.teams.get('t1').elo, 500);
  assert.equal('rating' in session.state.teams.get('t1'), false);
  assert.equal(session.state.persons.get('p1').elo, 500);
  assert.equal('overall' in session.state.persons.get('p1'), false);
  assert.equal(session.state.persons.get('p2').elo, null);
  const saved = await backend.loadUniverse('u_old');
  assert.equal(saved.meta.schemaVersion, 3);
  assert.equal(saved.teams[0].elo, 500);
  assert.equal('initialRating' in saved.meta.config, false);
});
