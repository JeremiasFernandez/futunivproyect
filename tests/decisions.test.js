import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { createPerson } from '../src/core/people.js';
import { membersOf, activeStintOf, completeness } from '../src/core/selectors.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { lifeOf } from '../src/core/lives.js';
import { pendingRequests, answerRequest, pickDestination, departureRate } from '../src/core/decisions.js';
import { createRng } from '../src/core/prng.js';
import { setPrincipal } from '../src/core/rivalries.js';

function league(state, teams, n = 1) {
  for (let i = 0; i < n; i++) {
    const comp = createCompetition(state, { name: 'Liga ' + i, kind: 'league', config: { legs: 2 } });
    const season = startSeason(state, createSeason(state, comp.id, { participantIds: teams.map((t) => t.id) }).id);
    while (season.status === 'active') simulateMatchday(state, season.id);
  }
}

// Plantel infeliz: todos bajoneados, en el banco y odiados por la hinchada.
function unhappy(state, teams) {
  for (const t of teams) for (const p of membersOf(state, t.id)) {
    const life = lifeOf(state, p);
    life.mood = 5;
    life.bonds[t.id] = -80;
    life.traits = life.traits.filter((k) => k !== 'leal');
  }
}

test('Los universos anteriores no tienen salidas y los nuevos sí', async () => {
  const { session } = await newSession();
  assert.equal(departureRate(session.state), 'normal');
  delete session.state.meta.config.departures;
  assert.equal(departureRate(session.state), 'off');
});

test('Desactivado: nadie pide irse aunque esté destruido', async () => {
  const { session } = await newSession();
  const s = session.state;
  s.meta.config.departures = 'off';
  const teams = ['A', 'B', 'C', 'D'].map((n) => fullTeam(s, 'Calma ' + n, 500, 10));
  unhappy(s, teams);
  league(s, teams);
  assert.equal(pendingRequests(s).length, 0);
  for (const t of teams) assert.equal(membersOf(s, t.id).filter((p) => p.role !== 'presidente').length, 11); // el presidente es miembro aparte
});

test('Te piden permiso: el pedido se acepta o se rechaza', async () => {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = 'pedidos';
  s.meta.config.departures = 'high';
  s.meta.config.departureMode = 'ask';
  const teams = ['A', 'B', 'C', 'D'].map((n) => fullTeam(s, 'Pedido ' + n, 500, 10));
  unhappy(s, teams);
  league(s, teams);
  const requests = pendingRequests(s);
  assert.ok(requests.length >= 2, 'aparecen pedidos');
  for (const t of teams) assert.ok(membersOf(s, t.id).length >= 11, 'nadie se va sin permiso (puede sumar un juvenil)');
  const [yes, no] = requests;
  const from = yes.life.request.fromTeamId, to = yes.life.request.toTeamId;
  answerRequest(s, yes.id, true);
  assert.equal(activeStintOf(s, yes.id)?.teamId ?? null, to);
  assert.notEqual(to, from);
  assert.equal(yes.life.request, null);
  const mood = no.life.mood;
  answerRequest(s, no.id, false);
  assert.ok(no.life.mood < mood || mood < 15, "le baja el ánimo (si ya estaba por el piso, el reposo lo empuja un poco)");
  assert.ok(no.life.cooldown > 0);
  assert.equal(no.life.milestones[0].kind, 'denied');
  throwsDomain(() => answerRequest(s, no.id, true), 'NO_REQUEST');
});

test('Se van solos: los planteles siguen completos y nadie va al clásico rival por gusto', async () => {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = 'automatico';
  s.meta.config.departures = 'high';
  s.meta.config.departureMode = 'auto';
  const teams = ['A', 'B', 'C', 'D'].map((n) => fullTeam(s, 'Auto ' + n, 500, 10));
  unhappy(s, teams);
  league(s, teams);
  const left = [...s.persons.values()].filter((p) => p.life?.milestones.some((m) => m.kind === 'left'));
  assert.ok(left.length > 0, 'alguien se fue');
  assert.equal(pendingRequests(s).length, 0);
  for (const t of teams) {
    const c = completeness(s, t.id);
    assert.ok(c.complete && c.players >= 6);
  }
});

test('El leal vuelve a casa y nadie vuelve adonde lo odian', async () => {
  const { session } = await newSession();
  const s = session.state;
  const [home, now, hated] = ['Casa', 'Actual', 'Odio'].map((n) => fullTeam(s, n, 500, 4));
  const p = createPerson(s, { name: 'Viajero', role: 'delantero', teamId: now.id });
  const life = lifeOf(s, p);
  life.traits = ['leal', 'cabulero'];
  life.bonds[home.id] = 120;
  life.bonds[hated.id] = -90;
  for (let i = 0; i < 20; i++) assert.equal(pickDestination(s, p, life, now, createRng('d' + i)).id, home.id);
});

test('Relaciones: duplas, víctimas y némesis salen del historial', async () => {
  const { relationsOf } = await import('../src/core/lives.js');
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = 'relaciones';
  s.meta.config.departures = 'off';
  const teams = ['A', 'B', 'C'].map((n) => fullTeam(s, 'Rel ' + n, 500, 4));
  league(s, teams, 3);
  const all = teams.flatMap((t) => membersOf(s, t.id)).map((p) => relationsOf(s, p.id));
  assert.ok(all.some((r) => r.duo && r.duo.n >= 3));
  assert.ok(all.some((r) => r.victim));
  const ids = teams.flatMap((t) => membersOf(s, t.id));
  ids.forEach((p, i) => {
    const n = all[i].nemesis;
    if (n) assert.equal(s.persons.get(n.id).role, p.role, 'la némesis juega en su mismo puesto');
  });
});

test('Némesis: un jugador del mismo puesto en el clásico rival, o en un clásico secundario si no hay', async () => {
  const { nemesisOf } = await import('../src/core/lives.js');
  const { createTeam } = await import('../src/core/teams.js');
  const { session } = await newSession();
  const s = session.state;
  s.meta.config.departures = 'off';
  const [home, rival, other] = ['Racing', 'Independiente', 'Huracán'].map((n) => fullTeam(s, n, 500, 3));
  setPrincipal(s, home.id, rival.id);
  const striker = membersOf(s, home.id).find((p) => p.role === 'delantero');
  const n = nemesisOf(s, striker.id);
  assert.equal(n.teamId, rival.id);
  assert.equal(n.kind, 'principal');
  assert.equal(s.persons.get(n.id).role, 'delantero');
  assert.equal(nemesisOf(s, n.id).teamId, home.id, 'es recíproco entre clásicos');
  // El clásico rival no tiene arquero: el del arquero sale del clásico secundario.
  const keeperless = createTeam(s, { name: 'Sin arquero' });
  createPerson(s, { name: 'Solo delantero', role: 'delantero', teamId: keeperless.id });
  const keeper = membersOf(s, other.id).find((p) => p.role === 'arquero');
  setPrincipal(s, other.id, keeperless.id);
  s.teams.get(other.id).historicRivalIds = [home.id];
  s.put('teams', s.teams.get(other.id));
  const fallback = nemesisOf(s, keeper.id);
  assert.equal(fallback.teamId, home.id);
  assert.equal(fallback.kind, 'secundario');
  assert.equal(s.persons.get(fallback.id).role, 'arquero');
});

test('Juveniles: aparecen solo con las salidas activadas, con 17 o 18 años', async () => {
  const { youthAfterMatch } = await import('../src/core/decisions.js');
  const { createTeam } = await import('../src/core/teams.js');
  const { convertSolo } = await import('../src/core/soloTeams.js');
  const run = async (departures) => {
    const { session } = await newSession();
    const s = session.state;
    s.meta.seed = 'juveniles';
    s.meta.config.departures = departures;
    s.meta.config.departureMode = 'ask';
    const teams = Array.from({ length: 10 }, (_, i) => fullTeam(s, 'Cantera ' + i, 500, 10));
    const solo = createTeam(s, { name: 'Solito' });
    convertSolo(s, solo.id);
    const before = new Set(s.persons.keys());
    league(s, [...teams, solo], 2);
    const youth = [...s.persons.values()].filter((p) => !before.has(p.id) && p.life?.youth);
    return { s, youth, solo };
  };
  const off = await run('off');
  assert.equal(off.youth.length, 0);
  const on = await run('normal');
  assert.ok(on.youth.length >= 2 && on.youth.length <= 18, `cerca de uno por club cada dos ligas (${on.youth.length})`);
  for (const p of on.youth) {
    assert.ok(p.life.age >= 17 && p.life.age <= 19, 'arranca con 17 o 18 (y puede cumplir uno al cerrar la liga siguiente)');
    if (!p.life.apps) assert.equal(p.elo, 500, 'arranca con el ELO inicial');
    assert.ok(p.life.milestones.some((m) => m.kind === 'youth'));
    if (!p.life.apps) assert.ok(p.life.bonds[p.life.youth] >= 10, 'en su club lo aceptan desde el primer día');
  }
  assert.ok(on.youth.every((p) => p.life.youth !== on.solo.id));
  assert.equal(youthAfterMatch(on.s, [...on.s.matches.values()][0], [...on.s.seasons.values()][0]).length, 0, 'un partido que no cierra la liga no sube juveniles');
});
