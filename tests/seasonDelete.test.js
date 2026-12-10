import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { createPerson } from '../src/core/people.js';
import { lifeOf } from '../src/core/lives.js';
import { titlesOf } from '../src/core/history.js';
import { newsroom } from '../src/core/press.js';
import { deleteFinishedSeason, finishedSeasonBlocker } from '../src/core/seasonDelete.js';

async function world() {
  const { session, library, entry } = await newSession();
  const s = session.state;
  s.meta.seed = 'borrar';
  Object.assign(s.meta.config, { departures: 'off', injuries: false, coachStability: 'off' });
  const teams = Array.from({ length: 4 }, (_, i) => fullTeam(s, 'Club ' + i, 450 + i * 40, 8));
  teams.forEach((t, i) => createPerson(s, { name: 'DT ' + i, role: 'dt', teamId: t.id }));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const start = () => startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  const play = () => { const season = start(); while (season.status === 'active') simulateMatchday(s, season.id); return season; };
  return { s, session, library, entry, teams, comp, start, play };
}

function snapshot(s) {
  const people = {};
  for (const p of s.persons.values()) {
    const l = p.life?.v === 1 ? lifeOf(s, p) : null;
    people[p.id] = { apps: l?.apps ?? 0, goals: l?.goals ?? 0, titles: l?.titles ?? 0, played: p.coachLife?.played ?? 0, won: p.coachLife?.won ?? 0, ctitles: p.coachLife?.titles ?? 0 };
  }
  const clubs = {};
  for (const t of s.teams.values()) clubs[t.id] = { titles: titlesOf(s, { teamId: t.id }).length, last: t.club?.lastTitles ?? 0 };
  return { people, clubs };
}

test('Borrar la última temporada finalizada saca el título, los partidos y lo que sumaron jugadores y DT', async () => {
  const { s, play } = await world();
  play();
  const before = snapshot(s);
  const elo = Object.fromEntries([...s.teams.values()].map((t) => [t.id, t.elo]));
  const season = play();
  const champ = season.championId;
  assert.equal(titlesOf(s, { teamId: champ }).length, before.clubs[champ].titles + 1);
  const matchIds = [...s.matches.values()].filter((m) => m.seasonId === season.id).map((m) => m.id);
  const out = deleteFinishedSeason(s, season.id);
  assert.equal(out.titles, 1);
  assert.ok(!s.seasons.has(season.id));
  assert.ok(matchIds.every((id) => !s.matches.has(id)));
  const after = snapshot(s);
  for (const [id, row] of Object.entries(after.people)) {
    if (before.people[id]) assert.deepEqual(row, before.people[id], id);
    else assert.deepEqual([row.apps, row.played, row.titles], [0, 0, 0], 'el que llegó en esa temporada queda sin partidos');
  }
  assert.deepEqual(after.clubs, before.clubs);
  // El ELO vuelve a lo de antes de los partidos (lo que cambió al cerrar la temporada, como la edad, se conserva).
  for (const [id, value] of Object.entries(elo)) assert.ok(Math.abs(s.teams.get(id).elo - value) < 1, `${id}: ${s.teams.get(id).elo} vs ${value}`);
  for (const p of s.persons.values()) {
    assert.ok(!(p.life?.milestones ?? []).some((x) => matchIds.includes(x.matchId) || x.seasonId === season.id));
    assert.ok(!(p.coachLife?.milestones ?? []).some((x) => matchIds.includes(x.matchId)));
  }
  assert.ok(!newsroom(s).articles.some((a) => matchIds.includes(a.matchId) || String(a.key).includes(season.id)));
});

test('Solo se puede borrar la última finalizada y si nada que dependa de ella arrancó', async () => {
  const { s, play, start } = await world();
  const first = play();
  const second = play();
  assert.match(finishedSeasonBlocker(s, first.id), /última/);
  throwsDomain(() => deleteFinishedSeason(s, first.id), 'SEASON_LOCKED');
  const third = start();
  assert.ok(finishedSeasonBlocker(s, second.id), 'la siguiente ya arrancó');
  assert.ok(finishedSeasonBlocker(s, third.id), 'en curso no es finalizada');
  while (third.status === 'active') simulateMatchday(s, third.id);
  assert.equal(finishedSeasonBlocker(s, third.id), null);
  deleteFinishedSeason(s, third.id);
  assert.equal(finishedSeasonBlocker(s, second.id), null, 'ahora la última es la segunda');
});

test('El borrado se guarda', async () => {
  const { s, session, library, entry, play } = await world();
  play();
  const season = play();
  deleteFinishedSeason(s, season.id);
  await session.close();
  const again = await library.open(entry.id);
  assert.ok(!again.state.seasons.has(season.id));
  assert.ok(![...again.state.matches.values()].some((m) => m.seasonId === season.id));
});

test('No se puede borrar si la copa ya arrancó con sus clasificados', async () => {
  const { s, teams } = await world();
  const cup = createCompetition(s, { name: 'Copa', kind: 'knockout', config: { groups: 0, format: 'single', finalFormat: 'single', tieRule: 'extra_pens', finalTieRule: 'extra_pens' } });
  const liga = createCompetition(s, { name: 'Liga 2', kind: 'league', config: { legs: 1, qualifyTargetId: cup.id, qualifyCount: 2 } });
  const season = startSeason(s, createSeason(s, liga.id, { participantIds: teams.map((t) => t.id) }).id);
  while (season.status === 'active') simulateMatchday(s, season.id);
  assert.equal(finishedSeasonBlocker(s, season.id), null);
  startSeason(s, createSeason(s, cup.id, { participantIds: teams.map((t) => t.id) }).id);
  assert.match(finishedSeasonBlocker(s, season.id), /Copa/);
});
