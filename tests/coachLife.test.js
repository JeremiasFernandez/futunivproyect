import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createPerson } from '../src/core/people.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason, recordMatchResult } from '../src/core/seasons.js';
import { seasonMatches } from '../src/core/compQueries.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { COACH_TRAITS, coachLifeOf, coachRivals, feticheOf, coachRetireChance } from '../src/core/coachLife.js';
import { lifeOf } from '../src/core/lives.js';

const edition = (s, c, teams) => startSeason(s, createSeason(s, c.id, { participantIds: teams.map((t) => t.id) }).id);

test('perfil del DT: rasgos de nacimiento reproducibles, edad y sin choques', async () => {
  const { session } = await newSession(); const s = session.state;
  for (let i = 0; i < 40; i++) {
    const p = createPerson(s, { name: 'DT ' + i, role: 'dt' });
    const life = coachLifeOf(s, p);
    assert.ok(life.traits.length >= 1 && life.traits.length <= 3); // 1 o 2 normales + el especial, si le tocó
    assert.ok(life.traits.every((k) => COACH_TRAITS[k]));
    assert.ok(!(life.traits.includes('leal') && life.traits.includes('mercenario')));
    assert.ok(life.age >= 36 && life.age <= 63);
    const again = structuredClone(p); delete again.coachLife;
    assert.deepEqual(coachLifeOf(s, again).traits, life.traits);
  }
});

test('la hinchada es mucho más exigente con el DT que con los jugadores', async () => {
  const { session } = await newSession(); const s = session.state;
  s.meta.config.coachStability = 'off';
  const [a, b] = [fullTeam(s, 'A'), fullTeam(s, 'B')];
  const coach = createPerson(s, { name: 'DT A', role: 'dt', teamId: a.id });
  createPerson(s, { name: 'DT B', role: 'dt', teamId: b.id });
  const season = edition(s, createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } }), [a, b]);
  const [m1, m2] = seasonMatches(s, season.id);
  const win = (m) => (m.homeId === a.id ? { home: 3, away: 0 } : { home: 0, away: 3 });
  recordMatchResult(s, m1.id, win(m1));
  const bond = coachLifeOf(s, coach).bonds[a.id];
  assert.ok(bond >= 6, 'una victoria mueve al DT al menos 6');
  // Sin Hijo del club: ese arranca con 50 de vínculo y no sirve para comparar lo que mueve un partido.
  const player = [...s.persons.values()].find((p) => p.life?.bonds?.[a.id] !== undefined && !p.life.traits.includes('hijoDelClub'));
  if (player) assert.ok(bond > lifeOf(s, player).bonds[a.id] + 3);
  const lose = (m) => (m.homeId === a.id ? { home: 0, away: 5 } : { home: 5, away: 0 }); // y B sale campeón
  recordMatchResult(s, m2.id, lose(m2));
  assert.ok(coachLifeOf(s, coach).bonds[a.id] < bond, 'la derrota lo baja');
  assert.equal(coachLifeOf(s, coach).played, 2);
  assert.ok(coachLifeOf(s, coach).milestones.some((m) => m.kind === 'debut'));
});

test('temporada completa: títulos, DT de la temporada, edad, fetiche y bestia negra', async () => {
  const { session } = await newSession(); const s = session.state;
  s.meta.config.coachStability = 'off';
  const teams = Array.from({ length: 6 }, (_, i) => fullTeam(s, 'Club ' + i, 400 + i * 40));
  const coaches = teams.map((t, i) => createPerson(s, { name: 'DT ' + i, role: 'dt', teamId: t.id }));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const ages = coaches.map((p) => coachLifeOf(s, p).age);
  for (let k = 0; k < 2; k++) {
    const season = edition(s, comp, teams);
    while (season.status === 'active') simulateMatchday(s, season.id);
    const champ = season.coachAwards[season.championId];
    assert.ok(coachLifeOf(s, s.persons.get(champ.id)).titles >= 1);
  }
  assert.deepEqual(coaches.map((p) => coachLifeOf(s, p).age), ages.map((a) => a + 2));
  assert.ok([...s.seasons.values()].some((x) => x.coachOfSeason));
  assert.ok(coaches.some((p) => feticheOf(s, p)));
  assert.ok(coaches.some((p) => coachRivals(s, p).nemesis));
});

test('filosofías y estilos: mezcla, piedra papel o tijera y pizarra en el informe', async () => {
  const S = await import('../src/core/coachStyle.js');
  const { session } = await newSession(); const s = session.state;
  s.meta.config.matchBalance = 'normal';
  assert.equal(S.styleDuel('def', 'off'), 1);
  assert.equal(S.styleDuel('bal', 'def'), 1);
  assert.equal(S.styleDuel('off', 'bal'), 1);
  assert.equal(S.styleDuel('off', 'def'), -1);
  assert.equal(S.styleDuel('bal', 'bal'), 0);
  const p = createPerson(s, { name: 'DT', role: 'dt' });
  const seen = new Set();
  for (const philo of ['cerrojo', 'tikitaka']) {
    coachLifeOf(s, p).philosophy = philo;
    for (let i = 0; i < 60; i++) seen.add(philo + ':' + S.chooseStyle(s, { id: 'm' + i }, p, 500, 500, 0));
  }
  assert.ok(!seen.has('cerrojo:off') && !seen.has('tikitaka:def'));
  assert.ok(seen.has('cerrojo:def') && seen.has('tikitaka:off'));
  const t = S.styleTune('off', 'bonito', 'def', 1);
  assert.ok(t.att > 1.2 && t.conc > 1.1);
  const zero = S.styleTune('off', 'presion', 'def', 0);
  assert.deepEqual(zero, { att: 1, conc: 1, fouls: 1, cards: 1, injury: 1, poss: 0 });
  const [a, b] = [fullTeam(s, 'A'), fullTeam(s, 'B')];
  createPerson(s, { name: 'DT A', role: 'dt', teamId: a.id }); createPerson(s, { name: 'DT B', role: 'dt', teamId: b.id });
  const season = edition(s, createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 1 } }), [a, b]);
  simulateMatchday(s, season.id);
  const m = seasonMatches(s, season.id)[0];
  assert.ok(m.report.sides.every((side) => S.STYLES[side.style] && S.PHILOSOPHIES[side.philo] && side.tune === undefined));
});

test('interinos y ex jugadores que pasan a DT', async () => {
  const O = await import('../src/core/coachOrigins.js');
  const { activeStintOf } = await import('../src/core/selectors.js');
  const { closeStint } = await import('../src/core/stints.js');
  const { session } = await newSession(); const s = session.state;
  const team = fullTeam(s, 'Club');
  // Un ex jugador retirado se vuelve DT y conserva su historia.
  const player = [...s.persons.values()].find((p) => p.role === 'delantero');
  const life = lifeOf(s, player); life.apps = 300; life.age = 37;
  closeStint(s, activeStintOf(s, player.id), 'retired'); player.retired = true;
  O.becomeCoach(s, player);
  assert.equal(player.role, 'dt'); assert.equal(player.retired, false); assert.equal(player.playerRole, 'delantero');
  assert.ok(player.coachRep >= 650 && coachLifeOf(s, player).age >= 37);
  assert.ok(coachLifeOf(s, player).milestones.some((m) => /Colgó los botines/.test(m.text)));
  // El ayudante solo aparece si no queda ningún DT libre: el ex jugador consigue club antes.
  assert.equal(O.appointInterim(s, team.id, s.meta.seq), null);
  const { openStint } = await import('../src/core/stints.js');
  openStint(s, player, fullTeam(s, 'Banco').id, 'signing');
  // Interino: el ayudante agarra el equipo; con buenos resultados lo confirman.
  const interim = O.appointInterim(s, team.id, s.meta.seq);
  const stint = activeStintOf(s, interim.id);
  assert.ok(stint.contract.interim);
  for (let i = 0; i < 4; i++) assert.equal(O.interimMatch(s, stint, 1, s.meta.seq + i), null);
  assert.equal(O.interimMatch(s, stint, 0, s.meta.seq + 5), 'confirmed');
  assert.equal(stint.contract.interim, null);
  // Otro club: si le va mal, el ayudante vuelve a su puesto.
  const other = fullTeam(s, 'Otro');
  const bad = O.appointInterim(s, other.id, s.meta.seq);
  const st2 = activeStintOf(s, bad.id);
  let r = null; for (let i = 0; i < 5; i++) r = O.interimMatch(s, st2, -1, s.meta.seq + i);
  assert.equal(r, 'out'); assert.equal(activeStintOf(s, bad.id), null); assert.equal(bad.retired, true);
});

test('en las copas el objetivo del DT es una ronda, no un puesto', async () => {
  const G = await import('../src/core/coachGoals.js');
  const { activeStintOf } = await import('../src/core/selectors.js');
  const { session } = await newSession(); const s = session.state;
  s.meta.config.coachStability = 'off';
  const teams = Array.from({ length: 8 }, (_, i) => fullTeam(s, 'Club ' + i, 350 + i * 50));
  const coaches = teams.map((t, i) => createPerson(s, { name: 'DT ' + i, role: 'dt', teamId: t.id }));
  const season = edition(s, createCompetition(s, { name: 'Copa', kind: 'knockout' }), teams);
  while (season.status === 'active') simulateMatchday(s, season.id);
  for (const p of coaches) {
    const c = activeStintOf(s, p.id).contract;
    assert.equal(c.goals[season.id], undefined, 'nada de "Top N" en una copa');
    const k = c.cupGoals[season.id];
    assert.ok(k >= 1 && k <= 3);
    assert.match(G.cupGoalText(season, k), /^(Llegar a|Salir campeón)/);
  }
  const strong = activeStintOf(s, coaches[7].id).contract.cupGoals[season.id], weak = activeStintOf(s, coaches[0].id).contract.cupGoals[season.id];
  assert.ok(strong >= weak);
  const champ = G.cupReached(s, season, season.championId);
  assert.ok(champ.champion); assert.equal(G.cupReachedText(season, champ), 'Campeón');
});

// ---------- Retiro de los DT (cambio del 08/12/2026) ----------
test('La chance de retiro de un DT sube cada año y llega a 100 % a los 72', () => {
  assert.equal(coachRetireChance(63), 0);
  let prev = 0;
  for (let age = 64; age <= 72; age++) { assert.ok(coachRetireChance(age) > prev, `a los ${age} sube`); prev = coachRetireChance(age); }
  assert.equal(coachRetireChance(72), 1);
  assert.equal(coachRetireChance(80), 1);
});

test('Un DT de 71 se retira aunque no queden DT libres: llega uno nuevo al mercado', async () => {
  const { session } = await newSession();
  const s = session.state;
  s.meta.config.departures = 'off';
  s.meta.config.retirement = true;
  const teams = ['A', 'B'].map((n) => fullTeam(s, 'Club ' + n, 500, 5));
  const old = teams.map((t) => createPerson(s, { name: `DT ${t.name}`, role: 'dt', teamId: t.id }));
  for (const c of old) coachLifeOf(s, c).age = 71;
  const isFreeCoach = (p) => p.role === 'dt' && !p.retired && !p.archived && ![...s.stints.values()].some((st) => st.personId === p.id && st.toSeq == null);
  assert.equal([...s.persons.values()].filter(isFreeCoach).length, 0, 'no hay DT libres');
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 1 } });
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  while (season.status === 'active') simulateMatchday(s, season.id);
  for (const c of old) {
    assert.equal(coachLifeOf(s, c).age, 72);
    assert.equal(c.retired, true, `${c.name} se retiró a los 72`);
  }
  assert.ok([...s.persons.values()].filter((p) => p.role === 'dt' && !p.retired).length >= 2, 'llegaron DT nuevos');
});

test('Retiro separado: con el de técnicos apagado los DT no se retiran, aunque los jugadores sí', async () => {
  const { session } = await newSession();
  const s = session.state;
  s.meta.config.departures = 'off';
  s.meta.config.retirement = true;
  s.meta.config.coachRetirement = false;
  const teams = ['A', 'B'].map((n) => fullTeam(s, 'Club ' + n, 500, 5));
  const old = teams.map((t) => createPerson(s, { name: `DT ${t.name}`, role: 'dt', teamId: t.id }));
  for (const c of old) coachLifeOf(s, c).age = 71;
  const vet = s.persons.get([...s.stints.values()].find((st) => st.teamId === teams[0].id && st.personId !== old[0].id).personId);
  lifeOf(s, vet).age = 45;
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 1 } });
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  while (season.status === 'active') simulateMatchday(s, season.id);
  for (const c of old) {
    assert.equal(coachLifeOf(s, c).age, 72, 'igual cumplen años');
    assert.notEqual(c.retired, true, `${c.name} sigue dirigiendo`);
  }
  assert.ok(vet.retired || lifeOf(s, vet).retirePending, 'el jugador de 46 sí se retira');
});
