import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday, matchBalance, BALANCE_WEIGHTS } from '../src/core/simulation.js';
import { adjustElo } from '../src/core/elo.js';
import { UniverseState, STORES } from '../src/core/state.js';

async function duel(level, seed, diff = 300) {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = seed;
  s.meta.config.departures = 'off';
  s.meta.config.injuries = false;
  if (level) s.meta.config.matchBalance = level; else delete s.meta.config.matchBalance;
  const [a, b] = ['A', 'B'].map((n) => fullTeam(s, n, 500, 10));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 1 } });
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: [a.id, b.id] }).id);
  const m = [...s.matches.values()][0];
  if (diff) adjustElo(s, 'team', m.homeId, diff);
  return { s, season, m };
}

test('Universos nuevos en Normal; los anteriores, sin la opción, quedan en Poco', async () => {
  const { session } = await newSession();
  assert.equal(matchBalance(session.state), 'normal');
  delete session.state.meta.config.matchBalance;
  assert.equal(matchBalance(session.state), 'poco');
  session.state.meta.config.matchBalance = 'cualquiera';
  assert.equal(matchBalance(session.state), 'poco');
  assert.equal(BALANCE_WEIGHTS.aleatorio.elo, 0);
  assert.equal(BALANCE_WEIGHTS.aleatorio.home, false);
});

test('Cuanto más pesa el nivel, más gana el favorito', async () => {
  const wins = {};
  for (const level of ['aleatorio', 'normal', 'demasiado']) {
    let won = 0;
    for (let i = 0; i < 300; i++) {
      const { s, season, m } = await duel(level, 'balance-' + i);
      simulateMatchday(s, season.id);
      if (m.result.home > m.result.away) won++;
    }
    wins[level] = won / 300;
  }
  assert.ok(wins.demasiado > wins.aleatorio + 0.08, JSON.stringify(wins));
  assert.ok(wins.normal > wins.aleatorio && wins.demasiado > wins.normal - 0.03, JSON.stringify(wins));
  assert.ok(wins.aleatorio < 0.45 && wins.demasiado < 0.65, JSON.stringify(wins));
});

test('Con la misma semilla y el mismo nivel, el mismo resultado', async () => {
  const { s, season, m } = await duel('mucho', 'repetible');
  const data = Object.fromEntries(STORES.map((store) => [store, [...s[store].values()]]));
  const copy = new UniverseState(structuredClone(s.meta), structuredClone(data));
  simulateMatchday(s, season.id);
  simulateMatchday(copy, season.id);
  assert.deepEqual(copy.matches.get(m.id).result, m.result);
});
