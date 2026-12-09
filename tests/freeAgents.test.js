import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createTeam } from '../src/core/teams.js';
import { createPerson } from '../src/core/people.js';
import { adjustElo } from '../src/core/elo.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { membersOf, completeness, freeAgents, headCoachOf } from '../src/core/selectors.js';
import { lifeOf } from '../src/core/lives.js';
import { gloryRanks, fillVacancies, idleLimit } from '../src/core/coaches.js';
import { newsroom } from '../src/core/press.js';
import { releasePerson } from '../src/core/transfers.js';
import { reputationOf } from '../src/core/coachReputation.js';
import { marketCanComplete } from '../src/core/freeAgentMarket.js';

let n = 0;
const league = (s, teams) => createSeason(s, createCompetition(s, { name: 'Liga ' + ++n, kind: 'league' }).id, { participantIds: teams.map((t) => t.id) });
const players = (s, teamId) => membersOf(s, teamId).filter((p) => p.role !== 'dt');
const avg = (list) => list.reduce((sum, p) => sum + (p.elo ?? 500), 0) / list.length;

// Agentes libres variados: figuras veteranas y pibes nuevos de poca media.
function freePool(s, gks = 8, field = 40) {
  const out = [];
  for (let i = 0; i < gks + field; i++) {
    const p = createPerson(s, { name: `Libre ${i}`, role: i < gks ? 'arquero' : ['defensor', 'mediocampista', 'delantero'][i % 3] });
    const veteran = i % 2 === 0;
    adjustElo(s, 'player', p.id, veteran ? 100 + (i % 7) * 40 : -100 - (i % 5) * 20);
    const life = lifeOf(s, p);
    life.apps = veteran ? 150 : 0;
    life.age = veteran ? 29 : 19;
    s.put('persons', p);
    out.push(s.persons.get(p.id));
  }
  return out;
}

test('una historia que arranca con todos libres: los clubes se arman solos al empezar', async () => {
  const { session } = await newSession(); const s = session.state;
  const teams = [800, 600, 450, 300].map((elo, i) => { const t = createTeam(s, { name: 'Club ' + i }); adjustElo(s, 'team', t.id, elo - 500); return t; });
  freePool(s);
  assert.ok(teams.every((t) => !completeness(s, t.id).complete));
  assert.equal(marketCanComplete(s, teams.map((t) => t.id)), true);
  const season = league(s, teams);
  startSeason(s, season.id);
  for (const t of teams) {
    const c = completeness(s, t.id);
    assert.ok(c.complete && c.goalkeepers >= 1, `${t.name} quedó completo`);
    assert.ok(c.players <= 18);
  }
  const ranks = gloryRanks(s);
  const [big, small] = [...teams].sort((a, b) => ranks.get(a.id) - ranks.get(b.id)).filter((_, i, l) => i === 0 || i === l.length - 1);
  assert.ok(avg(players(s, big.id)) > avg(players(s, small.id)) + 50, 'el grande se quedó con los de mejor media');
  const newShare = (id) => players(s, id).filter((p) => p.life.apps < 15).length / players(s, id).length;
  assert.ok(newShare(small.id) > newShare(big.id), 'el chico apostó por los nuevos');
  assert.ok(s.transfers.size > 0);
  // Durante la temporada siguen jugando sin problemas.
  simulateMatchday(s, season.id);
});

test('si los libres no alcanzan para completar, no empieza y no se mueve nadie', async () => {
  const { session } = await newSession(); const s = session.state;
  const teams = [0, 1, 2].map((i) => createTeam(s, { name: 'Vacío ' + i }));
  freePool(s, 2, 10); // 2 arqueros para 3 clubes
  const before = freeAgents(s).length;
  throwsDomain(() => startSeason(s, league(s, teams).id), 'TEAM_INCOMPLETE');
  assert.equal(freeAgents(s).length, before);
});

test('con la opción apagada nadie ficha libres', async () => {
  const { session } = await newSession(); const s = session.state;
  s.meta.config.freeAgents = false;
  const teams = [fullTeam(s, 'A'), fullTeam(s, 'B'), createTeam(s, { name: 'Vacío' })];
  freePool(s);
  throwsDomain(() => startSeason(s, league(s, teams).id), 'TEAM_INCOMPLETE');
  const ok = league(s, teams.slice(0, 2));
  startSeason(s, ok.id);
  assert.equal(players(s, teams[0].id).length, 4);
});

test('un grande con historia no le da el banco a un DT debutante', async () => {
  const { session } = await newSession(); const s = session.state;
  s.meta.config.coachStability = 'off';
  const teams = [700, 560, 450, 330, 250, 200].map((elo, i) => fullTeam(s, 'Club ' + i, elo));
  const coaches = teams.map((t, i) => { const p = createPerson(s, { name: 'DT ' + i, role: 'dt', teamId: t.id }); return p; });
  const season = league(s, teams);
  startSeason(s, season.id);
  while (s.seasons.get(season.id).status === 'active') simulateMatchday(s, season.id);
  const ranks = gloryRanks(s);
  const giant = teams.find((t) => ranks.get(t.id) === 0);
  releasePerson(s, headCoachOf(s, giant.id).id);
  // Un debutante inventado por el juego: el grande no lo quiere.
  const rookie = createPerson(s, { name: 'Novato', role: 'dt' });
  rookie.coachRep = 2400; rookie.generatedCoach = true; s.put('persons', rookie);
  fillVacancies(s);
  const now = headCoachOf(s, giant.id);
  assert.ok(now, 'el grande tiene DT (interino o robado)');
  assert.notEqual(now.id, rookie.id);
  assert.ok(coaches.length);
});

test('los DT que carga el usuario no cuentan como debutantes y van antes que los inventados', async () => {
  const { session } = await newSession(); const s = session.state;
  s.meta.config.coachStability = 'off';
  s.meta.config.economy = false;
  const teams = [700, 560, 450, 330, 250, 200].map((elo, i) => fullTeam(s, 'Club ' + i, elo));
  teams.forEach((t, i) => createPerson(s, { name: 'DT ' + i, role: 'dt', teamId: t.id }));
  const season = league(s, teams);
  startSeason(s, season.id);
  while (s.seasons.get(season.id).status === 'active') simulateMatchday(s, season.id);
  const ranks = gloryRanks(s);
  const giant = teams.find((t) => ranks.get(t.id) === 0);
  releasePerson(s, headCoachOf(s, giant.id).id);
  const invented = createPerson(s, { name: 'Inventado', role: 'dt' });
  invented.generatedCoach = true; invented.coachRep = 2400; s.put('persons', invented);
  const friend = createPerson(s, { name: 'Mi amigo', role: 'dt' });
  friend.coachRep = 2400; s.put('persons', friend);
  const before = s.persons.size;
  fillVacancies(s);
  assert.equal(headCoachOf(s, giant.id)?.id, friend.id);
  assert.equal(s.persons.size, before, 'no se inventó ningún DT');
});

test('DTs nuevos en "Nunca": no aparece nadie inventado, ni ayudantes ni mercado', async () => {
  const O = await import('../src/core/coachOrigins.js');
  const { session } = await newSession(); const s = session.state;
  s.meta.config.coachCreation = 'never';
  const team = fullTeam(s, 'Club');
  const before = s.persons.size;
  assert.equal(O.appointInterim(s, team.id, s.meta.seq), null);
  assert.deepEqual(O.refillCoachMarket(s, 5, 0), []);
  assert.equal(s.persons.size, before);
  s.meta.config.coachCreation = 'needed';
  assert.equal(O.refillCoachMarket(s, 2, 0).length, 2);
});

test('un DT creado sin carrera no arranca como Prestigioso', async () => {
  const { session } = await newSession(); const s = session.state;
  for (let i = 0; i < 40; i++) {
    const p = createPerson(s, { name: 'DT ' + i, role: 'dt' });
    const rep = reputationOf(s, p);
    assert.ok(rep >= 500 && rep <= 1100, `reputación ${rep}`);
  }
});

test('los DT sin club se retiran según su reputación y los años sin trabajo', async () => {
  const { session } = await newSession(); const s = session.state;
  s.meta.config.coachStability = 'off';
  assert.deepEqual([300, 450, 900, 1500, 2000].map(idleLimit), [2, 4, 5, 8, Infinity]);
  const teams = [fullTeam(s, 'A'), fullTeam(s, 'B')];
  teams.forEach((t, i) => createPerson(s, { name: 'DT fijo ' + i, role: 'dt', teamId: t.id }));
  const mk = (name, rep, fav = false) => { const p = createPerson(s, { name, role: 'dt' }); p.coachRep = rep; s.put('persons', p); if (fav) (s.meta.favorites ??= []).push(p.id); return p; };
  const weak = mk('Flojo', 300), weakFav = mk('Flojo favorito', 300, true), mid = mk('Medio', 900), star = mk('Figura', 2600);
  const news = () => newsroom(s).articles.map((a) => a.title);
  for (let year = 1; year <= 6; year++) {
    const season = league(s, teams);
    startSeason(s, season.id);
    while (s.seasons.get(season.id).status === 'active') simulateMatchday(s, season.id);
    const retired = (p) => s.persons.get(p.id).retired === true;
    if (year === 1) assert.ok(!retired(weak), 'al primer año sigue');
    if (year === 2) { assert.ok(retired(weak) && retired(weakFav)); assert.ok(!retired(mid)); }
    if (year === 5) assert.ok(retired(mid), 'con 900 aguanta 5 años');
  }
  assert.ok(!s.persons.get(star.id).retired, 'las figuras nunca se retiran por falta de club');
  assert.ok(news().includes('Flojo favorito se retira'), 'el favorito sale en las noticias');
  assert.ok(!news().includes('Flojo se retira') && !news().includes('Medio se retira'));
});
