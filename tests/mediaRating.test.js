import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { seasonMatches } from '../src/core/compQueries.js';
import { membersOf } from '../src/core/selectors.js';
import { adjustElo } from '../src/core/elo.js';

test('a más media, mejores notas en promedio (con azar de por medio)', async () => {
  const { session } = await newSession();
  const s = session.state;
  const teams = ['Uno', 'Dos', 'Tres', 'Cuatro'].map((name) => fullTeam(s, name, 500, 6));
  // En cada equipo, un crack y un jugador flojo; el resto queda con el ELO inicial.
  const stars = new Set(), weak = new Set();
  for (const t of teams) {
    const field = membersOf(s, t.id).filter((p) => p.role !== 'arquero');
    adjustElo(s, 'player', field[0].id, 450); stars.add(field[0].id);
    adjustElo(s, 'player', field[1].id, -300); weak.add(field[1].id);
  }
  const comp = createCompetition(s, { kind: 'league', name: 'Liga', config: { legs: 2 } });
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  for (let i = 0; i < 6; i++) simulateMatchday(s, season.id);
  const ratings = { star: [], weak: [], rest: [] };
  for (const m of seasonMatches(s, season.id)) for (const side of m.report.sides) for (const p of side.players) {
    if (p.role === 'arquero') continue;
    ratings[stars.has(p.id) ? 'star' : weak.has(p.id) ? 'weak' : 'rest'].push(p.rating);
  }
  const avg = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  assert.ok(ratings.star.length && ratings.weak.length);
  assert.ok(avg(ratings.star) > avg(ratings.rest) + 0.5, `crack ${avg(ratings.star)} vs resto ${avg(ratings.rest)}`);
  assert.ok(avg(ratings.weak) < avg(ratings.rest) - 0.15, `flojo ${avg(ratings.weak)} vs resto ${avg(ratings.rest)}`);
  // Sigue habiendo azar: el crack no saca siempre la misma nota.
  assert.ok(new Set(ratings.star).size > 3);
});
