import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { scopedHistory } from '../src/core/statistics.js';
import { matchQuality, qualityText, rankMatches, qualityLevel } from '../src/core/matchQuality.js';

let n = 0;
function fake(home, away, goals, extra = {}) {
  const events = goals.map(([minute, teamId]) => ({ minute, type: 'goal', teamId, playerId: 'x' }));
  const result = { home: goals.filter(([, t]) => t === home).length, away: goals.filter(([, t]) => t === away).length, extraTime: false, pens: null, ...extra.result };
  const sides = [home, away].map((teamId) => ({ teamId, stats: { onTarget: extra.onTarget ?? 4 }, players: [] }));
  return { id: 'm' + n++, homeId: home, awayId: away, stage: 'league', result, report: { events: [...events, ...(extra.events ?? [])], sides, minutes: 90 } };
}

test('La calificación premia goles, paridad y remontadas, y castiga los partidos chatos', async () => {
  const { session } = await newSession();
  const s = session.state;
  const [a, b] = ['A', 'B'].map((x) => fullTeam(s, 'Equipo ' + x).id);
  const dull = matchQuality(s, fake(a, b, [], { onTarget: 1 }));
  const thrashing = matchQuality(s, fake(a, b, [[10, a], [20, a], [30, a], [40, a], [50, a], [60, a]]));
  const epic = matchQuality(s, fake(a, b, [[5, b], [20, b], [30, b], [50, a], [60, a], [70, a], [80, b], [89, a], [90, a]], { onTarget: 9 }));
  const normal = matchQuality(s, fake(a, b, [[30, a], [70, b], [80, a]]));
  assert.ok(dull.score < 5, `0-0 chato: ${dull.score}`);
  assert.ok(epic.score > 9, `remontada épica: ${epic.score}`);
  assert.ok(epic.reasons.some((r) => /Remontada/.test(r)));
  assert.ok(normal.score >= 5.5 && normal.score <= 8, `partido normal: ${normal.score}`);
  assert.ok(thrashing.score < epic.score && thrashing.reasons.includes('Goleada'));
  for (const q of [dull, thrashing, epic, normal]) {
    assert.ok(q.score >= 0 && q.score <= 10);
    assert.equal(Math.round(q.score * 10) / 10, q.score);
    assert.equal(q.level, qualityLevel(q.score));
  }
  assert.equal(qualityText(7.4), '7,4');
  assert.equal(qualityText(10), '10,0');
  const noReport = { ...fake(a, b, [[10, a]]), report: null };
  assert.ok(matchQuality(s, noReport).score > 0, 'los resultados cargados sin informe también se califican');
  assert.equal(matchQuality(s, { ...noReport, result: null }), null);
});

test('Una temporada simulada queda mayormente entre 5 y 8 y se puede rankear', async () => {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = 'calidad';
  s.meta.config.departures = 'off';
  const teams = Array.from({ length: 8 }, (_, i) => fullTeam(s, 'Club ' + i, 500 + i * 40, 10));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  while (season.status === 'active') simulateMatchday(s, season.id);
  const entries = scopedHistory(s, { seasonId: season.id });
  const scores = entries.map((e) => matchQuality(s, e.match).score);
  const middle = scores.filter((x) => x >= 5 && x <= 8).length / scores.length;
  assert.ok(middle >= 0.65, `entre 5 y 8: ${Math.round(middle * 100)} %`);
  const best = rankMatches(s, entries, { limit: 5 });
  assert.equal(best.length, 5);
  assert.ok(best.every((row, i) => !i || best[i - 1].quality.score >= row.quality.score));
  const worst = rankMatches(s, entries, { limit: 3, worst: true });
  assert.ok(worst[0].quality.score <= best.at(-1).quality.score);
});
