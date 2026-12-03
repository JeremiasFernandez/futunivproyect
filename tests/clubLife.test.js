import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { setPrincipal } from '../src/core/rivalries.js';
import { createPerson } from '../src/core/people.js';
import { lifeOf } from '../src/core/lives.js';
import { clubSummary, nextDerby } from '../src/core/clubLife.js';
import { stadiumCapacity, PRESIDENT_STYLES } from '../src/core/clubTraits.js';

async function world(n = 4, config = {}) {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = 'clubes';
  Object.assign(s.meta.config, { departures: 'off', injuries: false }, config);
  const teams = Array.from({ length: n }, (_, i) => fullTeam(s, 'Club ' + i, 450 + i * 40, 8));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const play = () => {
    const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
    while (season.status === 'active') simulateMatchday(s, season.id);
    return season;
  };
  return { s, teams, comp, play };
}

test('Al cerrar la liga cada club tiene estadio, presidente con estilo y época', async () => {
  const { s, teams, play } = await world();
  play();
  for (const t of teams) {
    const { club, president, style, nextElection } = clubSummary(s, s.teams.get(t.id));
    assert.equal(club.leagues, 1);
    assert.ok(club.stadium.capacity >= 500);
    assert.ok(president?.name && style && PRESIDENT_STYLES[club.president.style]);
    assert.equal(nextElection, 3, 'el primer mandato ya lleva una temporada');
    assert.ok(club.era);
  }
});

test('El estadio pone techo al público', async () => {
  const { s, teams, play } = await world();
  play();
  const t = s.teams.get(teams[0].id);
  t.club.stadium.capacity = 500;
  s.put('teams', t);
  const season = startSeason(s, createSeason(s, [...s.competitions.values()][0].id, { participantIds: teams.map((x) => x.id) }).id);
  while (season.status === 'active') simulateMatchday(s, season.id);
  const homeGames = [...s.matches.values()].filter((m) => m.seasonId === season.id && m.homeId === t.id);
  assert.ok(homeGames.every((m) => m.report.attendance <= stadiumCapacity(s, s.teams.get(t.id)) || m.report.attendance <= 500 * 1.3));
  assert.ok(homeGames.some((m) => m.report.attendance <= 500));
});

test('Cada cuatro temporadas hay elecciones', async () => {
  const { s, teams, play } = await world();
  for (let i = 0; i < 4; i++) play();
  for (const t of teams) assert.ok(s.teams.get(t.id).club.log.some((l) => l.kind === 'election'), 'votaron todos');
  assert.ok(s.meta.newsroom.articles.some((a) => a.category === 'Club'));
});

test('El ADN se gana con la historia: cantera y maldito', async () => {
  const { s, teams, play } = await world();
  const t = teams[1];
  for (let i = 0; i < 3; i++) {
    const p = createPerson(s, { name: 'Pibe ' + i, role: 'delantero', teamId: t.id });
    lifeOf(s, p).youth = t.id;
    s.put('persons', p);
  }
  play();
  const club = s.teams.get(t.id).club;
  assert.ok(club.dna.includes('cantera'));
  const loser = [...teams].find((x) => !s.teams.get(x.id).club.recent.at(-1));
  const lc = s.teams.get(loser.id).club;
  lc.sinceTitle = 9;
  play();
  const after = s.teams.get(loser.id).club;
  if (!after.recent.at(-1)) assert.ok(after.dna.includes('maldito'));
});

test('Semana de clásico: se anuncia antes del clásico principal', async () => {
  const { s, teams, comp } = await world();
  setPrincipal(s, teams[0].id, teams[1].id);
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  let seen = false;
  while (season.status === 'active') {
    if (nextDerby(s, teams[0].id)) seen = true;
    simulateMatchday(s, season.id);
  }
  assert.ok(seen);
  assert.ok(s.meta.newsroom.articles.some((a) => a.title.startsWith('Semana de clásico')));
});

test('Apagada, no hay vida de clubes ni techo de estadio', async () => {
  const { s, teams, play } = await world(4, { clubLife: false });
  play();
  assert.ok(teams.every((t) => !s.teams.get(t.id).club));
  assert.equal(stadiumCapacity(s, s.teams.get(teams[0].id)), null);
});
