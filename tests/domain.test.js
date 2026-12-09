import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createTeam, updateTeam, removeTeam } from '../src/core/teams.js';
import { adjustElo } from '../src/core/elo.js';
import { createPerson, createPlayersBulk, updatePerson, removePerson } from '../src/core/people.js';
import { movePerson, releasePerson } from '../src/core/transfers.js';
import {
  completeness, membersByGroup, tierOf, rankOf, freeAgents, headCoachOf, stintHistory,
  transfersOfPerson, activeTeams, incompleteAfterLeaving, membersOf,
} from '../src/core/selectors.js';
import { checkInvariants } from '../src/core/invariants.js';
import { ROLE_ORDER } from '../src/core/constants.js';

test('equipos: nombre obligatorio y único; el ELO arranca en 500 y no se puede editar', async () => {
  const { session } = await newSession();
  const s = session.state;
  throwsDomain(() => createTeam(s, { name: '   ' }), 'NAME_REQUIRED');
  createTeam(s, { name: 'Racing' });
  throwsDomain(() => createTeam(s, { name: 'racing' }), 'NAME_TAKEN');
  throwsDomain(() => createTeam(s, { name: 'Boca', elo: 900 }), 'ELO_LOCKED');
  throwsDomain(() => createTeam(s, { name: 'Boca', rating: 900 }), 'ELO_LOCKED');
  const racing = [...s.teams.values()][0];
  throwsDomain(() => updateTeam(s, racing.id, { elo: 900 }), 'ELO_LOCKED');
  assert.equal(activeTeams(s).length, 1);
  assert.equal(racing.elo, 500);
  assert.equal('rating' in racing, false);
});

test('plantillas flexibles: borrador hasta tener 1 arquero + 1 jugador de campo', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Mini' });
  assert.deepEqual(completeness(s, t.id).missing, ['un arquero', 'un jugador de campo']);
  createPerson(s, { name: 'Arq', role: 'arquero', teamId: t.id });
  assert.deepEqual(completeness(s, t.id).missing, ['un jugador de campo']);
  createPerson(s, { name: 'Del', role: 'delantero', teamId: t.id });
  assert.equal(completeness(s, t.id).complete, true); // 2 jugadores alcanzan
  for (let i = 0; i < 23; i++) createPerson(s, { name: `Defensor ${i}`, role: 'defensor', teamId: t.id });
  assert.equal(completeness(s, t.id).players, 25); // tope de 25 jugadores (cambio del 08/12/2026)
  throwsDomain(() => createPerson(s, { name: 'Uno más', role: 'defensor', teamId: t.id }), 'SQUAD_FULL');
  createPerson(s, { name: 'Utilero', role: 'aguatero', teamId: t.id }); // el personal no cuenta
  assert.deepEqual(checkInvariants(s), []);
});

test('solo un DT por club; reemplazo explícito deja al anterior como agente libre', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Club' });
  const dt1 = createPerson(s, { name: 'Bielsa', role: 'dt', teamId: t.id });
  const err = throwsDomain(() => createPerson(s, { name: 'Simeone', role: 'dt', teamId: t.id }), 'DT_EXISTS');
  assert.equal(err.details.currentId, dt1.id);
  assert.equal(membersOf(s, t.id).length, 1); // no se creó nada
  const dt2 = createPerson(s, { name: 'Simeone', role: 'dt', teamId: t.id, replaceDT: true });
  assert.equal(headCoachOf(s, t.id).id, dt2.id);
  assert.deepEqual(freeAgents(s).map((p) => p.id), [dt1.id]);
  assert.deepEqual(checkInvariants(s), []);
  // los demás roles no tienen límite
  for (let i = 0; i < 5; i++) createPerson(s, { name: `Pres ${i}`, role: 'presidente', teamId: t.id });
  createPerson(s, { name: 'Ayudante', role: 'ayudante_dt', teamId: t.id });
  createPerson(s, { name: 'Ayudante 2', role: 'ayudante_dt', teamId: t.id });
});

test('cambiar el rol a DT respeta la regla del DT único', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Club' });
  createPerson(s, { name: 'DT', role: 'dt', teamId: t.id });
  const aux = createPerson(s, { name: 'Aux', role: 'ayudante_dt', teamId: t.id });
  throwsDomain(() => updatePerson(s, aux.id, { role: 'dt' }), 'DT_EXISTS');
  assert.equal(s.persons.get(aux.id).role, 'ayudante_dt');
  updatePerson(s, aux.id, { role: 'dt', replaceDT: true });
  assert.equal(headCoachOf(s, t.id).id, aux.id);
  assert.deepEqual(checkInvariants(s), []);
});

test('pestaña MIEMBROS: grupos en el orden estricto pedido', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Club' });
  for (const role of [...ROLE_ORDER].reverse()) createPerson(s, { name: `M ${role}`, role, teamId: t.id });
  const groups = membersByGroup(s, t.id);
  assert.deepEqual(groups.map((g) => g.role), ROLE_ORDER);
  assert.equal(groups[0].title, 'Presidente');
  assert.equal(groups[2].title, 'Delanteros');
  assert.equal(groups[11].title, 'Otros integrantes');
  assert.ok(groups.every((g) => g.members.length === 1));
});

test('alta múltiple: es todo o nada', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Club' });
  const made = createPlayersBulk(s, { teamId: t.id, names: ['A', 'B', '', 'C'], role: 'defensor' });
  assert.equal(made.length, 3);
  assert.ok(made.every((p) => p.elo === 500));
  throwsDomain(() => createPlayersBulk(s, { teamId: t.id, names: ['X'], role: 'dt' }), 'BAD_ROLE');
  throwsDomain(() => createPlayersBulk(s, { teamId: t.id, names: ['A', 'x'.repeat(200)], role: 'defensor' }), 'NAME_TOO_LONG');
  assert.equal(membersOf(s, t.id).length, 3);
});

test('transferencia: misma persona, sin copias, historial intacto', async () => {
  const { session } = await newSession();
  const s = session.state;
  const a = fullTeam(s, 'Equipo A', 600);
  const b = fullTeam(s, 'Equipo B', 400);
  const crack = createPerson(s, { name: 'Crack', role: 'delantero', teamId: a.id });
  adjustElo(s, 'player', crack.id, 120);
  const personsBefore = s.persons.size;
  movePerson(s, crack.id, b.id);
  assert.equal(s.persons.size, personsBefore); // no se creó ni se borró ninguna persona
  assert.equal(s.persons.get(crack.id).elo, 620); // la identidad y el ELO viajan con la persona
  assert.ok(!membersOf(s, a.id).some((p) => p.id === crack.id));
  assert.ok(membersOf(s, b.id).some((p) => p.id === crack.id));
  movePerson(s, crack.id, a.id); // vuelve
  const hist = stintHistory(s, crack.id);
  assert.deepEqual(hist.map((h) => h.teamId), [a.id, b.id, a.id]);
  assert.equal(hist.filter((h) => h.toSeq == null).length, 1);
  const xs = transfersOfPerson(s, crack.id);
  assert.deepEqual(xs.map((x) => x.kind), ['transfer', 'transfer']);
  throwsDomain(() => movePerson(s, crack.id, a.id), 'SAME_TEAM');
  assert.deepEqual(checkInvariants(s), []);
});

test('liberar y fichar agentes libres', async () => {
  const { session } = await newSession();
  const s = session.state;
  const a = fullTeam(s, 'A');
  const b = fullTeam(s, 'B');
  const p = createPerson(s, { name: 'Jugador', role: 'mediocampista', teamId: a.id });
  releasePerson(s, p.id);
  assert.deepEqual(freeAgents(s).map((x) => x.id), [p.id]);
  throwsDomain(() => releasePerson(s, p.id), 'SAME_TEAM');
  const x = movePerson(s, p.id, b.id);
  assert.equal(x.kind, 'signing');
  assert.deepEqual(transfersOfPerson(s, p.id).map((t) => t.kind), ['signing', 'release']);
  assert.deepEqual(freeAgents(s), []);
});

test('fichar a un DT en un club que ya tiene uno exige reemplazo explícito', async () => {
  const { session } = await newSession();
  const s = session.state;
  const a = createTeam(s, { name: 'A' });
  const b = createTeam(s, { name: 'B' });
  const dtA = createPerson(s, { name: 'DT A', role: 'dt', teamId: a.id });
  const dtB = createPerson(s, { name: 'DT B', role: 'dt', teamId: b.id });
  throwsDomain(() => movePerson(s, dtA.id, b.id), 'DT_EXISTS');
  movePerson(s, dtA.id, b.id, { replaceDT: true });
  assert.equal(headCoachOf(s, b.id).id, dtA.id);
  assert.equal(headCoachOf(s, a.id), null);
  assert.deepEqual(freeAgents(s).map((p) => p.id), [dtB.id]);
  assert.deepEqual(checkInvariants(s), []);
});

test('aviso al dejar un equipo incompleto', async () => {
  const { session } = await newSession();
  const s = session.state;
  const t = createTeam(s, { name: 'Club' });
  const gk = createPerson(s, { name: 'Arq', role: 'arquero', teamId: t.id });
  const del = createPerson(s, { name: 'Del', role: 'delantero', teamId: t.id });
  const dt = createPerson(s, { name: 'DT', role: 'dt', teamId: t.id });
  assert.deepEqual(incompleteAfterLeaving(s, gk.id).missing, ['un arquero']);
  assert.deepEqual(incompleteAfterLeaving(s, del.id).missing, ['un jugador de campo']);
  assert.equal(incompleteAfterLeaving(s, dt.id), null);
});

test('tiers: se recalculan solos cuando cambia el ELO', async () => {
  const { session } = await newSession();
  const s = session.state;
  const teams = Array.from({ length: 6 }, (_, i) => createTeam(s, { name: `E${i}` }));
  assert.equal(tierOf(s, teams[0].id), null); // todos en 500: todavía no hay tiers
  teams.forEach((t, i) => adjustElo(s, 'team', t.id, i * 10));
  assert.equal(tierOf(s, teams[5].id), 'S');
  assert.equal(tierOf(s, teams[0].id), 'E');
  adjustElo(s, 'team', teams[0].id, 100);
  assert.equal(tierOf(s, teams[0].id), 'S');
  assert.equal(tierOf(s, teams[5].id), 'A');
  assert.equal(rankOf(s, teams[0].id).rank, 1);
});

test('borrar un equipo sin historia lo elimina y libera a sus miembros', async () => {
  const { session } = await newSession();
  const s = session.state;
  const a = fullTeam(s, 'A');
  const people = membersOf(s, a.id).map((p) => p.id);
  const res = removeTeam(s, a.id);
  assert.equal(res.archived, false);
  assert.equal(s.teams.has(a.id), false);
  assert.equal(freeAgents(s).length, people.length);
  assert.deepEqual(checkInvariants(s), []);
});

test('borrar un equipo con transferencias lo archiva y conserva la historia', async () => {
  const { session } = await newSession();
  const s = session.state;
  const a = fullTeam(s, 'A');
  const b = fullTeam(s, 'B');
  const p = createPerson(s, { name: 'Viajero', role: 'defensor', teamId: a.id });
  movePerson(s, p.id, b.id);
  const res = removeTeam(s, a.id);
  assert.equal(res.archived, true);
  assert.equal(s.teams.get(a.id).archived, true);
  assert.ok(!activeTeams(s).some((t) => t.id === a.id));
  assert.equal(stintHistory(s, p.id)[0].teamId, a.id); // el pasado sigue apuntando al club archivado
  createTeam(s, { name: 'A' }); // el nombre queda libre
  assert.deepEqual(checkInvariants(s), []);
});

test('borrar personas: sin historia se elimina, con transferencias se archiva', async () => {
  const { session } = await newSession();
  const s = session.state;
  const a = fullTeam(s, 'A');
  const b = fullTeam(s, 'B');
  const limpio = createPerson(s, { name: 'Limpio', role: 'defensor', teamId: a.id });
  assert.equal(removePerson(s, limpio.id).archived, false);
  assert.equal(s.persons.has(limpio.id), false);
  assert.ok(![...s.stints.values()].some((x) => x.personId === limpio.id));
  const viajero = createPerson(s, { name: 'Viajero', role: 'defensor', teamId: a.id });
  movePerson(s, viajero.id, b.id);
  assert.equal(removePerson(s, viajero.id).archived, true);
  assert.ok(!membersOf(s, b.id).some((p) => p.id === viajero.id));
  assert.equal(freeAgents(s).some((p) => p.id === viajero.id), false);
  assert.deepEqual(checkInvariants(s), []);
});

test('imágenes: se guardan como asset y se eliminan con la entidad', async () => {
  const { session } = await newSession();
  const s = session.state;
  const png = 'data:image/png;base64,AAAA';
  const t = createTeam(s, { name: 'Con escudo', image: png });
  assert.equal(s.assets.size, 1);
  updateTeam(s, t.id, { image: 'data:image/png;base64,BBBB' });
  assert.equal(s.assets.size, 1);
  assert.equal(s.assets.get(s.teams.get(t.id).imageId).dataUrl, 'data:image/png;base64,BBBB');
  updateTeam(s, t.id, { image: null });
  assert.equal(s.assets.size, 0);
  throwsDomain(() => createTeam(s, { name: 'X', image: 'javascript:alert(1)' }), 'BAD_IMAGE');
  const t2 = createTeam(s, { name: 'Otro', image: png });
  removeTeam(s, t2.id);
  assert.equal(s.assets.size, 0);
});
