import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createTeam } from '../src/core/teams.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday, simulateMatch } from '../src/core/simulation.js';
import { seasonMatches, currentMatchday } from '../src/core/compQueries.js';
import { convertSolo } from '../src/core/soloTeams.js';
import { membersOf } from '../src/core/selectors.js';
import { lifeOf, isInjured } from '../src/core/lives.js';

async function league(injuries = true, field = 12, extra = []) {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = 'enfermeria';
  s.meta.config.departures = 'off';
  s.meta.config.injuries = injuries;
  const teams = Array.from({ length: 6 }, (_, i) => fullTeam(s, 'Club ' + i, 500, field));
  for (const make of extra) teams.push(make(s));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  return { s, season, teams };
}

test('Los lesionados se pierden partidos de su club y vuelven sin ritmo', async () => {
  const { s, season } = await league();
  let checked = 0;
  while (season.status === 'active') {
    const day = currentMatchday(s, season);
    // Los arqueros quedan afuera de la comprobación: cada club tiene uno solo y juega infiltrado.
    const injuredBefore = [...s.persons.values()].filter((p) => isInjured(p) && p.role !== 'arquero').map((p) => p.id);
    simulateMatchday(s, season.id);
    const played = new Set(seasonMatches(s, season.id).filter((m) => m.matchday === day)
      .flatMap((m) => m.report.sides.flatMap((side) => side.players.map((p) => p.id))));
    for (const id of injuredBefore) { assert.ok(!played.has(id), 'un lesionado no juega'); checked++; }
  }
  assert.ok(checked > 0, 'hubo lesionados');
  const injuries = seasonMatches(s, season.id).flatMap((m) => m.report.injuries);
  assert.ok(injuries.length > 0);
  for (const i of injuries) assert.ok(i.matches >= 1 && i.minute >= 1 && ['leve', 'media', 'grave'].includes(i.severity));
  const recovered = [...s.persons.values()].filter((p) => p.life?.notes.some((n) => /Recuperado/.test(n.text)) || p.life?.milestones.some((m) => m.kind === 'recovered'));
  assert.ok(recovered.length > 0, 'alguien se recuperó');
});

test('Sin la opción no hay lesiones, y los jugadores únicos nunca se lesionan', async () => {
  const off = await league(false);
  while (off.season.status === 'active') simulateMatchday(off.s, off.season.id);
  assert.equal(seasonMatches(off.s, off.season.id).flatMap((m) => m.report.injuries).length, 0);
  const on = await league(true, 12, [(s) => { const t = createTeam(s, { name: 'Solito' }); convertSolo(s, t.id); return t; }]);
  const solo = on.teams.at(-1);
  lifeOf(on.s, on.s.persons.get(solo.soloPlayerId)).age = 40;
  while (on.season.status === 'active') simulateMatchday(on.s, on.season.id);
  assert.ok(seasonMatches(on.s, on.season.id).flatMap((m) => m.report.injuries).every((i) => i.playerId !== solo.soloPlayerId));
});

test('Si se lesiona el único arquero, juega igual: el equipo nunca queda sin poder jugar', async () => {
  const { s, season, teams } = await league(true, 3);
  const keeper = membersOf(s, teams[0].id).find((p) => p.role === 'arquero');
  lifeOf(s, keeper).injury = { name: 'Esguince de tobillo', severity: 'media', remaining: 5, total: 5, seq: 0 };
  const m = seasonMatches(s, season.id).find((x) => x.matchday === 1 && (x.homeId === teams[0].id || x.awayId === teams[0].id));
  simulateMatch(s, m.id);
  assert.ok(m.report.sides.find((side) => side.teamId === teams[0].id).players.some((p) => p.id === keeper.id));
});
