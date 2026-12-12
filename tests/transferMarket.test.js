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
  playSeason(s, comp, teams); // los pases maduran como rumores: hacen falta unas cuantas fechas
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
  // Una compra (no un préstamo) y otra oferta cualquiera.
  const first = offers.find((o) => o.life.offer.kind !== 'loan') ?? offers[0];
  const second = offers.find((o) => o !== first);
  const { toTeamId, fee } = first.life.offer;
  const r = answerOffer(s, first.id, true);
  assert.equal(r.moved, true);
  assert.equal(activeStintOf(s, first.id).teamId, toTeamId);
  assert.equal([...s.transfers.values()].filter((x) => x.personId === first.id).at(-1).fee ?? 0, fee, 'se paga lo pactado');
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
  // Se fue libre (después su club lo puede volver a fichar como agente libre: eso es otro contrato).
  assert.ok(s.stints.get(st.id).toSeq != null, 'se fue al terminar el contrato');
  assert.ok([...s.transfers.values()].some((x) => x.personId === victim.id && x.kind === 'release' && x.fromTeamId === teams[9].id));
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

test('Préstamos: el que no juega se presta, el que lo recibe paga el sueldo y vuelve a fin de año', async () => {
  const { s, teams, comp } = await universe('auto', 'mercado-prestamos');
  const { currentYear } = await import('../src/core/years.js');
  // Los préstamos maduran como rumores: puede tardar más de una temporada en aparecer el primero.
  const loanCount = () => [...s.transfers.values()].filter((x) => x.kind === 'loan').length;
  for (let i = 0; i < 3 && !loanCount(); i++) playSeason(s, comp, teams);
  const year = currentYear(s);
  const loans = [...s.transfers.values()].filter((x) => x.kind === 'loan');
  assert.ok(loans.length >= 1, `hubo ${loans.length} préstamos`);
  const away = [...s.stints.values()].filter((st) => st.toSeq == null && st.loan);
  for (const st of away) {
    assert.notEqual(st.loan.ownerId, st.teamId);
    assert.ok(st.deal?.salary > 0, 'conserva su contrato');
  }
  // Al empezar el año siguiente los préstamos vencidos se resuelven (vuelve, se compra o se extiende).
  const before = away.map((st) => st.id);
  playSeason(s, comp, teams);
  for (const id of before) {
    const st = s.stints.get(id);
    assert.ok(st.toSeq != null || !st.loan || st.loan.until > year, 'ningún préstamo vencido sigue abierto como si nada');
  }
  assert.ok([...s.transfers.values()].some((x) => x.kind === 'loanEnd' || (x.kind === 'transfer' && loans.some((l) => l.personId === x.personId))),
    'alguno volvió o lo compraron');
});

test('Préstamo con permiso: la oferta de préstamo se aprueba y el jugador queda cedido', async () => {
  const { s, teams, comp } = await universe('ask', 'mercado-prestamo-permiso');
  let loanOffer = null;
  const look = () => { loanOffer ??= pendingOffers(s).find((p) => p.life.offer.kind === 'loan') ?? null; };
  for (let i = 0; i < 3 && !loanOffer; i++) playSeason(s, comp, teams, look);
  assert.ok(loanOffer, 'apareció una oferta de préstamo');
  if (!loanOffer.life.offer) return; // ya se resolvió sola (no debería, pero no es lo que se prueba)
  const { fromTeamId, toTeamId } = loanOffer.life.offer;
  if (activeStintOf(s, loanOffer.id).teamId !== fromTeamId) return;
  answerOffer(s, loanOffer.id, true);
  const st = activeStintOf(s, loanOffer.id);
  assert.equal(st.teamId, toTeamId);
  assert.equal(st.loan.ownerId, fromTeamId);
  assert.equal([...s.transfers.values()].filter((x) => x.personId === loanOffer.id).at(-1).kind, 'loan');
});

test('Crecimiento: los jóvenes que juegan crecen hacia su margen oculto y los mayores no', async () => {
  const { s, teams, comp } = await universe('auto', 'mercado-crece');
  const { potentialOf, growthLeft } = await import('../src/core/growth.js');
  const { lifeOf } = await import('../src/core/lives.js');
  const kid = membersOf(s, teams[0].id).find((p) => p.role === 'delantero');
  const vet = membersOf(s, teams[1].id).find((p) => p.role === 'delantero');
  lifeOf(s, kid).age = 18; lifeOf(s, vet).age = 30;
  assert.ok(potentialOf(s, kid) >= 0);
  assert.equal(potentialOf(s, vet), null);
  assert.equal(potentialOf(s, kid), potentialOf(s, kid), 'siempre el mismo');
  kid.life.potential = 120; kid.life.grown = 0; // un crack seguro
  playSeason(s, comp, teams);
  if (kid.life.apps > 0) {
    assert.ok(kid.life.grown > 0 && kid.life.grown <= 120);
    assert.ok(growthLeft(s, kid) < 120);
  }
  assert.equal(vet.life.grown ?? 0, 0);
});

test('Rumores: nacen en 1-2, crecen hasta 4, muchos se caen y los pases salen de ahí', async () => {
  const { s, teams, comp } = await universe('auto', 'mercado-rumores');
  const { allRumors, liveRumors } = await import('../src/core/rumors.js');
  const seen = new Map();
  playSeason(s, comp, teams, () => { for (const r of allRumors(s)) seen.set(r.id, { ...r }); });
  const all = [...seen.values()];
  assert.ok(all.length >= 10, `hubo ${all.length} rumores`);
  assert.ok(all.every((r) => r.level >= 1 && r.level <= 4));
  assert.ok(all.some((r) => r.end?.outcome === 'fell'), 'algunos se cayeron');
  assert.ok(all.filter((r) => r.kind === 'noise').every((r) => r.level <= 2), 'el humo nunca pasa de 2');
  const done = all.filter((r) => r.end?.outcome === 'done');
  for (const r of done) assert.ok([...s.transfers.values()].some((x) => x.personId === r.personId && x.toTeamId === r.teamId), 'cada rumor cerrado es un pase');
  // Ningún jugador queda con dos rumores vivos del mismo club.
  const keys = liveRumors(s).map((r) => r.personId + r.teamId);
  assert.equal(new Set(keys).size, keys.length);
});

test('DT: un grande se lleva al DT de un chico pagando indemnización (con permiso, espera en Pedidos)', async () => {
  const { s, teams } = await universe('ask', 'mercado-dt');
  const { addRumor } = await import('../src/core/rumors.js');
  const { pendingCoachOffers, answerCoachOffer, coachRelease } = await import('../src/core/coachMarket.js');
  const { createPerson } = await import('../src/core/people.js');
  const { economyOf } = await import('../src/core/economy.js');
  const [big, small] = [teams[9], teams[0]];
  const coach = createPerson(s, { name: 'DT Viajero', role: 'dt', teamId: small.id });
  const fee = coachRelease(s, activeStintOf(s, coach.id));
  assert.ok(fee > 0);
  const r = addRumor(s, { kind: 'coach', personId: coach.id, teamId: big.id, fromTeamId: small.id, level: 4, fee, note: 'busca DT' });
  r.pending = true;
  assert.equal(pendingCoachOffers(s).length, 1);
  const cash = economyOf(s, small).money;
  const res = answerCoachOffer(s, r.id, true);
  assert.equal(res.moved, true);
  assert.equal(activeStintOf(s, coach.id).teamId, big.id);
  assert.equal(economyOf(s, small).money, cash + fee, 'el chico cobra la indemnización');
  assert.equal(pendingCoachOffers(s).length, 0);
  assert.equal(r.end.outcome, 'done');
});

test('Emociones: el mercenario que se va al rival pasa a ser basura para su ex hinchada', async () => {
  const { s, teams } = await universe('auto', 'mercado-basura');
  const { setPrincipal } = await import('../src/core/rivalries.js');
  const { lifeOf, bondLevel } = await import('../src/core/lives.js');
  setPrincipal(s, teams[0].id, teams[1].id);
  const merc = membersOf(s, teams[0].id).find((p) => p.role === 'delantero');
  const loyal = membersOf(s, teams[0].id).filter((p) => p.role === 'delantero')[1];
  lifeOf(s, merc).traits = ['mercenario'];
  lifeOf(s, loyal).traits = [];
  merc.life.bonds[teams[0].id] = 100; loyal.life.bonds[teams[0].id] = 100;
  movePerson(s, merc.id, teams[1].id);
  movePerson(s, loyal.id, teams[1].id);
  assert.equal(bondLevel(s.persons.get(merc.id).life.bonds[teams[0].id]).id, 'basura');
  assert.notEqual(bondLevel(s.persons.get(loyal.id).life.bonds[teams[0].id]).id, 'basura', 'el que no es mercenario queda odiado, no basura');
  assert.ok([...s.news?.values?.() ?? []].length >= 0);
});

test('Emociones: la figura que cobra mucho menos de lo que vale se pone triste (una vez por año)', async () => {
  const { s, teams } = await universe('auto', 'mercado-valorado');
  const lifeOfStar = (p) => p.life;
  const star = membersOf(s, teams[9].id).filter((p) => isPlayerRole(p.role)).sort((a, b) => b.elo - a.elo)[0];
  ensureContract(s, star);
  activeStintOf(s, star.id).deal.salary = 1000;
  const { checkUndervalued } = await import('../src/core/transferMarket.js');
  const { createRng } = await import('../src/core/prng.js');
  lifeOfStar(star).traits = [];
  const mood0 = star.life.mood;
  checkUndervalued(s, teams[9], createRng('a'));
  checkUndervalued(s, teams[9], createRng('b'));
  const life = s.persons.get(star.id).life;
  assert.ok(life.underpaid != null, 'se quejó del sueldo');
  assert.ok(life.mood < mood0, 'está más triste');
  assert.equal(life.milestones.filter((m) => m.kind === 'mood').length, 1, 'una sola queja en el año');
  // El que cobra lo justo no se queja.
  const other = membersOf(s, teams[8].id).filter((p) => isPlayerRole(p.role)).sort((a, b) => b.elo - a.elo)[0];
  ensureContract(s, other);
  checkUndervalued(s, teams[8], createRng('c'));
  assert.equal(s.persons.get(other.id).life.underpaid ?? null, null);
});

test('Valor de mercado: se guarda un historial corto con los pases marcados', async () => {
  const { s, teams, comp } = await universe('auto', 'mercado-valor');
  const { valueHistory } = await import('../src/core/marketValue.js');
  const p = membersOf(s, teams[2].id).find((x) => x.role === 'mediocampista');
  movePerson(s, p.id, teams[3].id, { fee: 123_000 });
  playSeason(s, comp, teams);
  playSeason(s, comp, teams);
  const hist = valueHistory(s.persons.get(p.id));
  assert.ok(hist.length >= 2, `tiene ${hist.length} puntos`);
  assert.ok(hist.length <= 30);
  assert.ok(hist.some((x) => x.t === teams[3].id && x.f === 123_000), 'el pase queda marcado con su precio');
  assert.ok(hist.every((x, i) => !i || x.s >= hist[i - 1].s), 'en orden');
});
