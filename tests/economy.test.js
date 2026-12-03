import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { membersOf } from '../src/core/selectors.js';
import { isPlayerRole } from '../src/core/constants.js';
import { movePerson } from '../src/core/transfers.js';
import { playerValue, squadValue, economyOf, economyLevel, money, canAfford, marketRankings } from '../src/core/economy.js';

async function league(n = 6, config = {}) {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = 'plata';
  s.meta.config.departures = 'off';
  s.meta.config.injuries = false;
  Object.assign(s.meta.config, config);
  const teams = Array.from({ length: n }, (_, i) => fullTeam(s, 'Club ' + i, 400 + i * 60, 8));
  teams.forEach((t, i) => membersOf(s, t.id).forEach((p) => { p.elo = 400 + i * 60; s.put('persons', p); }));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  return { s, teams, season };
}

test('Los jugadores valen más cuanto mejores son y los DT no tienen precio', async () => {
  const { s, teams } = await league();
  const players = membersOf(s, teams[0].id).filter((p) => isPlayerRole(p.role));
  const p = players[0];
  const base = playerValue(s, p);
  assert.ok(base > 0);
  p.elo += 200;
  assert.ok(playerValue(s, p) > base * 2, 'más ELO, mucho más caro');
  const coach = membersOf(s, teams[0].id).find((x) => !isPlayerRole(x.role));
  if (coach) assert.equal(playerValue(s, coach), 0);
  assert.ok(squadValue(s, teams[5].id) > squadValue(s, teams[0].id), 'el plantel del más fuerte vale más');
});

test('Una temporada mueve la caja: entradas, socios, sponsors, sueldos y premio al campeón', async () => {
  const { s, season } = await league();
  while (season.status === 'active') simulateMatchday(s, season.id);
  for (const t of s.teams.values()) {
    const eco = t.economy;
    assert.ok(eco, 'todos tienen caja');
    assert.ok(eco.totals.fans > 0 && eco.totals.sponsors > 0 && eco.totals.wages > 0);
    assert.ok(eco.last, 'queda el balance de la temporada');
    assert.ok(Number.isFinite(eco.money));
  }
  const champion = s.teams.get(season.championId);
  assert.ok(champion.economy.totals.prizes > 0);
  assert.ok(champion.economy.notes.some((n) => /Premio/.test(n.text)));
});

test('Los pases tienen precio: el que compra paga y el que vende cobra', async () => {
  const { s, teams } = await league();
  const [a, b] = teams;
  const p = membersOf(s, a.id).find((x) => x.role === 'delantero');
  const fee = playerValue(s, p);
  const before = [economyOf(s, a).money, economyOf(s, b).money];
  const x = movePerson(s, p.id, b.id);
  assert.equal(x.fee, fee);
  assert.equal(s.teams.get(a.id).economy.money, before[0] + fee);
  assert.equal(s.teams.get(b.id).economy.money, before[1] - fee);
  assert.equal(marketRankings(s).sales[0].fee, fee);
  // Liberar no cobra nada
  assert.equal(movePerson(s, p.id, null).fee, undefined);
});

test('Un club fundido queda inhibido y no puede fichar', async () => {
  const { s, teams } = await league();
  const t = teams[2];
  t.economy = { ...economyOf(s, t), money: -squadValue(s, t.id) };
  assert.equal(economyLevel(s, t).id, 'inhibido');
  assert.equal(canAfford(s, t, 1000), false);
  s.meta.config.economy = false;
  assert.equal(canAfford(s, t, 1000), true, 'sin economía no hay límites');
});

test('Sin economía no se mueve la plata ni se cobran pases', async () => {
  const { s, teams, season } = await league(4, { economy: false });
  simulateMatchday(s, season.id);
  assert.ok([...s.teams.values()].every((t) => !t.economy));
  const p = membersOf(s, teams[0].id).find((x) => x.role === 'delantero');
  assert.equal(movePerson(s, p.id, teams[1].id).fee, undefined);
});

test('La plata se escribe a la argentina', () => {
  assert.equal(money(2_500_000), '$ 2,5 M');
  assert.equal(money(850_000), '$ 850 mil');
  assert.equal(money(-1_200_000), '−$ 1,2 M');
  assert.equal(money(950), '$ 950');
});
