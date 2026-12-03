import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createTeam } from '../src/core/teams.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { createPerson } from '../src/core/people.js';
import { movePerson } from '../src/core/transfers.js';
import { setPrincipal } from '../src/core/rivalries.js';
import { adjustElo } from '../src/core/elo.js';
import { membersOf, freeAgents } from '../src/core/selectors.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { convertSolo } from '../src/core/soloTeams.js';
import { historyIndex } from '../src/core/statistics.js';
import { TRAITS, bondLevel, lifeOf, formFactor, toggleFavorite, isFavorite, favoritesFeed, ageCurve } from '../src/core/lives.js';

function playLeague(state, teams, label = 'Liga') {
  const comp = createCompetition(state, { name: label, kind: 'league', config: { legs: 2 } });
  const season = startSeason(state, createSeason(state, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  while (season.status === 'active') simulateMatchday(state, season.id);
  return season;
}

test('Los rasgos y la edad nacen con el jugador y son reproducibles', async () => {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = 'vidas';
  const team = fullTeam(s, 'Rasgos', 500, 8);
  for (const p of membersOf(s, team.id)) {
    const life = lifeOf(s, p);
    assert.ok(life.traits.length >= 2 && life.traits.length <= 3);
    assert.ok(life.traits.every((t) => TRAITS[t]));
    assert.ok(!(life.traits.includes('leal') && life.traits.includes('mercenario')));
    assert.ok(life.age >= 17 && life.age <= 32);
    const copy = structuredClone(p);
    delete copy.life;
    assert.deepEqual(lifeOf(s, copy).traits, life.traits);
  }
});

test('El vínculo inicial depende de si es mejor que el resto del plantel', async () => {
  const { session } = await newSession();
  const s = session.state;
  const team = fullTeam(s, 'Plantel', 500, 3);
  const free = createPerson(s, { name: 'Crack', role: 'delantero' });
  adjustElo(s, 'player', free.id, 200);
  movePerson(s, free.id, team.id);
  const crack = s.persons.get(free.id);
  const expected = crack.life.traits.includes('hijoDelClub') ? 'Querido' : 'Aceptado';
  assert.equal(bondLevel(crack.life.bonds[team.id]).label, expected);
  const regular = createPerson(s, { name: 'Normal', role: 'delantero', teamId: team.id });
  assert.equal(bondLevel(regular.life.bonds[team.id]).label, regular.life.traits.includes('hijoDelClub') ? 'Querido' : 'Indiferente');
});

test('Una temporada actualiza ánimo, vínculo, hitos y edad; la historia se puede reconstruir', async () => {
  const { session, library, entry } = await newSession();
  const s = session.state;
  s.meta.seed = 'temporada-viva';
  s.meta.config.departures = 'off';
  const teams = ['A', 'B', 'C', 'D'].map((n) => fullTeam(s, 'Club ' + n, 500, 12));
  const ages = new Map(teams.flatMap((t) => membersOf(s, t.id)).map((p) => [p.id, lifeOf(s, p).age]));
  playLeague(s, teams);
  let benchSeen = false;
  for (const t of teams) for (const p of membersOf(s, t.id)) {
    const life = p.life;
    const logs = historyIndex(s).byPlayer.get(p.id) ?? [];
    assert.equal(life.apps, logs.length);
    assert.equal(life.goals, logs.reduce((n, l) => n + l.player.goals, 0));
    assert.equal(life.age, ages.get(p.id) + 1, 'envejece una vez por liga terminada');
    assert.ok(life.mood >= 0 && life.mood <= 100);
    if (life.apps) assert.equal(life.milestones.at(-1).kind, 'debut');
    if (life.notes.some((n) => /afuera|sin jugar/.test(n.text))) benchSeen = true;
    const rebuilt = structuredClone(p);
    delete rebuilt.life;
    const again = lifeOf(s, rebuilt);
    assert.equal(again.apps, life.apps);
    assert.equal(again.goals, life.goals);
    assert.equal(again.age, life.age);
    const plain = (list) => list.filter((m) => !['move', 'bond', 'injury', 'recovered'].includes(m.kind)).map((m) => m.text);
    assert.deepEqual(plain(again.milestones), plain(life.milestones));
  }
  assert.ok(benchSeen, 'los suplentes pierden ánimo');
  const champions = teams.flatMap((t) => membersOf(s, t.id)).filter((p) => p.life.titles > 0);
  assert.ok(champions.length > 0);
  await session.flush();
  await session.close();
  const reopened = await library.open(entry.id);
  const any = membersOf(reopened.state, teams[0].id)[1];
  assert.equal(reopened.state.persons.get(any.id).life.apps, any.life.apps);
  await reopened.close();
});

test('Irse al clásico rival rompe el vínculo con la hinchada', async () => {
  const { session } = await newSession();
  const s = session.state;
  const a = fullTeam(s, 'Racing', 500, 3), b = fullTeam(s, 'Independiente', 500, 3);
  setPrincipal(s, a.id, b.id);
  const p = membersOf(s, a.id).find((x) => x.role === 'delantero');
  lifeOf(s, p).bonds[a.id] = 100;
  movePerson(s, p.id, b.id);
  assert.ok(['Odiado', 'Basura', 'Indiferente'].includes(bondLevel(p.life.bonds[a.id]).label));
  assert.ok(p.life.bonds[a.id] <= -20);
  assert.equal(p.life.milestones[0].kind === 'traitor' || p.life.milestones[1].kind === 'traitor', true);
});

test('El retiro es opcional y nunca alcanza a los jugadores eternos', async () => {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = 'retiro';
  s.meta.config.departures = 'off';
  const teams = ['A', 'B'].map((n) => fullTeam(s, 'Viejos ' + n, 500, 6));
  const solo = createTeam(s, { name: 'Solito' });
  convertSolo(s, solo.id);
  const eternal = s.persons.get(solo.soloPlayerId);
  for (const t of teams) for (const p of membersOf(s, t.id)) if (p.role !== 'arquero') lifeOf(s, p).age = 45;
  lifeOf(s, eternal).age = 45;
  assert.equal(formFactor(s, eternal, { big: true }), 0);
  playLeague(s, [...teams, solo], 'Sin retiro');
  assert.equal([...s.persons.values()].some((p) => p.retired), false);
  s.meta.config.retirement = true;
  playLeague(s, [...teams, solo], 'Con retiro');
  const retired = [...s.persons.values()].filter((p) => p.retired);
  assert.ok(retired.length > 0);
  assert.equal(eternal.retired, undefined);
  assert.equal(eternal.life.age, 45, 'el jugador único no envejece');
  assert.ok(retired.every((p) => !freeAgents(s).includes(p)));
  throwsDomain(() => movePerson(s, retired[0].id, teams[0].id), 'RETIRED');
  for (const t of teams) assert.ok(membersOf(s, t.id).some((p) => p.role === 'arquero'));
});

test('La edad y el ánimo tienen un efecto acotado', () => {
  assert.equal(ageCurve(27), 0);
  assert.ok(ageCurve(19) < 0 && ageCurve(38) < ageCurve(33));
});

test('Favoritos: se marcan, se desmarcan y alimentan las novedades', async () => {
  const { session } = await newSession();
  const s = session.state;
  const teams = ['A', 'B'].map((n) => fullTeam(s, 'Fav ' + n, 500, 4));
  const star = membersOf(s, teams[0].id)[1];
  assert.equal(toggleFavorite(s, star.id), true);
  assert.ok(isFavorite(s, star.id));
  playLeague(s, teams);
  const feed = favoritesFeed(s);
  assert.ok(feed.length > 0 && feed.every((item) => item.personId === star.id));
  assert.equal(toggleFavorite(s, star.id), false);
  assert.equal(favoritesFeed(s).length, 0);
});
