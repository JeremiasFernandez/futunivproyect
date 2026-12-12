import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession } from './helpers.js';
import { createTeam } from '../src/core/teams.js';
import { createPerson } from '../src/core/people.js';
import { adjustElo } from '../src/core/elo.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { activeStintOf, membersOf } from '../src/core/selectors.js';
import { isPlayerRole } from '../src/core/constants.js';
import { economyLevelIndex, economyOf, squadValue } from '../src/core/economy.js';
import { contractOf, ensureContract } from '../src/core/playerContracts.js';
import { movePerson } from '../src/core/transfers.js';
import { pendingOffers, answerOffer, answerAllOffers, contractsYearTick, pendingPlayerRenewals, answerPlayerRenewal } from '../src/core/transferMarket.js';

// Clubes realistas: 2 arqueros, 5 defensores, 4 volantes y 3 delanteros, con niveles distintos.
function club(state, name, elo) {
  const team = createTeam(state, { name });
  adjustElo(state, 'team', team.id, elo - 500);
  const roles = [['arquero', 2], ['defensor', 5], ['mediocampista', 4], ['delantero', 3]];
  let n = 0;
  for (const [role, count] of roles) for (let i = 0; i < count; i++) {
    const p = createPerson(state, { name: `${name} ${role} ${++n}`, role, teamId: team.id });
    adjustElo(state, 'person', p.id, elo - 500 + (i - 1) * 20);
  }
  return team;
}

async function universe(mode, seed) {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = seed;
  s.meta.config.market = 'high';
  s.meta.config.departures = 'off'; // solo el mercado mueve gente
  s.meta.config.departureMode = mode;
  const teams = Array.from({ length: 10 }, (_, i) => club(s, `Club ${i}`, 380 + i * 30));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  return { s, teams, comp };
}

function playSeason(s, comp, teams, onDate = () => {}) {
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  while (season.status === 'active') { simulateMatchday(s, season.id); onDate(); }
  return season;
}

test('Mercado: los clubes compran y venden solos, sin dejar a nadie incompleto ni fundido', async () => {
  const { s, teams, comp } = await universe('auto', 'mercado-solo');
  playSeason(s, comp, teams);
  const deals = [...s.transfers.values()].filter((x) => x.kind === 'transfer');
  assert.ok(deals.length >= 5, `hubo ${deals.length} pases`);
  assert.ok(deals.every((x) => x.fee > 0), 'todo pase entre clubes tiene precio');
  for (const t of teams) {
    const squad = membersOf(s, t.id).filter((p) => isPlayerRole(p.role));
    assert.ok(squad.length >= 11 && squad.some((p) => p.role === 'arquero'), `${t.name} quedó completo`);
  }
  // Quien llega firma contrato con sueldo.
  for (const x of deals) {
    const deal = activeStintOf(s, x.personId)?.deal;
    if (activeStintOf(s, x.personId)?.teamId === x.toTeamId) assert.ok(deal?.salary > 0 && deal.until >= 1);
  }
  const broke = teams.filter((t) => economyLevelIndex(economyOf(s, t).money, squadValue(s, t.id)) === 0);
  assert.ok(broke.length <= 1, `${broke.length} clubes inhibidos`);
});

test('Mercado con permiso: las ofertas esperan en Pedidos y se aprueban o rechazan', async () => {
  const { s, teams, comp } = await universe('ask', 'mercado-permiso');
  let seen = 0;
  playSeason(s, comp, teams, () => { seen = Math.max(seen, pendingOffers(s).length); });
  assert.equal([...s.transfers.values()].filter((x) => x.kind === 'transfer').length, 0, 'nadie se mueve sin permiso');
  const offers = pendingOffers(s);
  assert.ok(offers.length >= 2, `quedaron ${offers.length} ofertas`);
  const [first, second] = offers;
  const { toTeamId, fee } = first.life.offer;
  const r = answerOffer(s, first.id, true);
  assert.equal(r.moved, true);
  assert.equal(activeStintOf(s, first.id).teamId, toTeamId);
  assert.equal([...s.transfers.values()].at(-1).fee, fee, 'se paga lo pactado');
  const stay = activeStintOf(s, second.id).teamId;
  answerOffer(s, second.id, false);
  assert.equal(activeStintOf(s, second.id).teamId, stay);
  assert.equal(second.life.offer, null);
  const rest = pendingOffers(s).length;
  const all = answerAllOffers(s, true);
  assert.equal(all.moved + all.dropped, rest);
  assert.equal(pendingOffers(s).length, 0);
});

test('Contratos: todos tienen uno, vencen al cambiar de año y las figuras se consultan', async () => {
  const { s, teams, comp } = await universe('ask', 'mercado-contratos');
  s.meta.config.market = 'low';
  const players = [...s.persons.values()].filter((p) => isPlayerRole(p.role));
  assert.ok(players.every((p) => contractOf(s, p)), 'todos tienen contrato (provisorio)');
  const before = contractOf(s, players[0]).contract;
  assert.deepEqual(contractOf(s, players[0]).contract, before, 'el provisorio es siempre el mismo');
  contractsYearTick(s);
  assert.ok(players.every((p) => activeStintOf(s, p.id).deal), 'quedaron guardados');
  assert.equal(contractsYearTick(s), null, 'una sola vez por año');
  // Un jugador con contrato vencido queda libre al empezar el año siguiente.
  const victim = membersOf(s, teams[9].id).find((p) => p.role === 'delantero');
  for (const p of membersOf(s, teams[9].id)) { const own = activeStintOf(s, p.id); if (own.deal) own.deal = { ...own.deal, until: 10 }; }
  const st = activeStintOf(s, victim.id);
  st.deal = { ...st.deal, until: 0, leaving: true };
  playSeason(s, comp, teams);
  playSeason(s, comp, teams);
  assert.equal(activeStintOf(s, victim.id)?.teamId === teams[9].id, false, 'se fue al terminar el contrato');
  // Renovación de una figura: se puede aceptar.
  const pending = pendingPlayerRenewals(s);
  if (pending.length) {
    const stint = pending[0];
    const { years } = stint.deal.renewal;
    answerPlayerRenewal(s, stint.id, true);
    assert.equal(s.stints.get(stint.id).deal.renewal, null);
    assert.ok(s.stints.get(stint.id).deal.until >= years);
  }
});

test('Un pase hecho a mano también firma contrato', async () => {
  const { s, teams } = await universe('auto', 'mercado-mano');
  const p = membersOf(s, teams[0].id).find((x) => x.role === 'delantero');
  ensureContract(s, p);
  movePerson(s, p.id, teams[1].id);
  const deal = activeStintOf(s, p.id).deal;
  assert.ok(deal && deal.salary > 0 && deal.until >= deal.signedYear);
});
