import { GOALKEEPER, isPlayerRole } from './constants.js';
import { createRng } from './prng.js';
import { DomainError } from './errors.js';
import { membersOf, activeStintOf, completeness, squadFull } from './selectors.js';
import { playerValue, canAfford, economyOf, economyLevelIndex, squadValue, money, wageBill, economyEnabled } from './economy.js';
import { movePerson } from './transfers.js';
import { lifeOf, shiftMood, addMilestone, bondIndex, isEternal } from './lives.js';
import { rivalryType } from './rivalries.js';
import { publish } from './press.js';
import { supporters } from './prestige.js';
import { shiftFans } from './fans.js';
import { hasDna, presidentStyle } from './clubTraits.js';
import { currentYear } from './years.js';
import { contractOf, ensureContract, fairSalary, contractYears } from './playerContracts.js';
import { departureMode } from './decisions.js';

// ---------- Mercado de pases entre clubes (V0.25, etapa 1) ----------
// Los clubes compran y venden solos, todo el año. Después de cada partido, cada uno de los dos clubes tiene una
// chance de salir a buscar un refuerzo:
// - Busca lo que le falta (un puesto con pocos jugadores) o, si tiene todo cubierto, alguien mejor que sus titulares.
// - Cuánto puede gastar depende de su caja: el rico va por los mejores; el que está en deuda no compra.
// - El club vendedor pide un precio y decide si vende: a sus figuras no las larga salvo que necesite la plata o le
//   paguen de más; si le sobran jugadores en ese puesto o al jugador le queda poco contrato, vende más fácil.
// - Otros clubes pueden meterse en la pulseada. El jugador elige según su personalidad (el ambicioso va al más
//   grande; el mercenario, al que paga más; el leal prefiere quedarse) y puede rechazar a todos.
// Con "Te piden permiso" (la misma opción que las salidas) la oferta queda en Pedidos hasta que la respondas.
// Al empezar cada año se repasan los contratos: los que entran en su último año negocian la renovación y los
// vencidos quedan libres. La renovación de las figuras te la consultan.

export const MARKET_LEVELS = { off: 'Desactivado', low: 'Poco', normal: 'Bastante', high: 'Mucho' };
// Los universos creados antes del mercado no tienen la opción: queda desactivado hasta que lo prendas.
export const marketLevel = (state) => state.meta.config.market ?? 'off';
export const marketOn = (state) => marketLevel(state) !== 'off';
const CHANCE = { low: 0.03, normal: 0.07, high: 0.14 };
const askMode = (state) => departureMode(state) === 'ask';

// Plantel ideal por puesto y cuántos juegan de titulares.
const IDEAL = { arquero: 2, defensor: 6, mediocampista: 6, delantero: 4 };
const STARTERS = { arquero: 1, defensor: 4, mediocampista: 3, delantero: 3 };
const ROLE_NAME = { arquero: 'un arquero', defensor: 'un defensor', mediocampista: 'un mediocampista', delantero: 'un delantero' };
const LINE_NAME = { arquero: 'el arco', defensor: 'la defensa', mediocampista: 'el mediocampo', delantero: 'la delantera' };
const COOLDOWN = 8; // partidos de calma después de un pase o de un rechazo

// Precios redondos: dos cifras significativas ($ 1,3 M, $ 850 mil).
const roundFee = (n) => { const m = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1); return Math.round(n / m) * m; };
const has = (person, k) => !!person.life?.traits?.includes(k);
const players = (state, teamId) => membersOf(state, teamId).filter((p) => isPlayerRole(p.role) && !p.retired);
const eloOf = (p) => p.elo ?? 500;
// Tamaño del club: nivel y cantidad de hinchas.
const sizeOf = (state, team) => (eloOf(team) - 500) / 100 + Math.log10(1 + supporters(state, team)) / 2;

// Nivel de un puesto: promedio del ELO de los que serían titulares.
function lineLevel(squad, role) {
  const top = squad.filter((p) => p.role === role).map(eloOf).sort((a, b) => b - a).slice(0, STARTERS[role] ?? 2);
  return top.length ? top.reduce((s, x) => s + x, 0) / top.length : 0;
}

// Puesto en el plantel por ELO (0 = el mejor).
const squadRank = (squad, person) => squad.filter((p) => eloOf(p) > eloOf(person)).length;

function canSell(state, person, teamId) {
  if (isEternal(state, person) || person.retired) return false;
  const after = completeness(state, teamId, person.id);
  return after.complete && after.players >= 11; // le tiene que quedar un equipo entero
}

// El mercado no funde a nadie: compra con lo que le sobra, guardando medio año de sueldos (si le falta gente para
// armar el equipo, puede usar todo lo que canAfford le permite).
function canSpend(state, team, price, urgent) {
  if (!canAfford(state, team, price)) return false;
  if (urgent || !economyEnabled(state)) return true;
  const squad = squadValue(state, team.id);
  return economyOf(state, team, squad).money - price >= wageBill(squad) * 0.5;
}

const moneyTrouble = (state, team) => economyLevelIndex(economyOf(state, team).money, squadValue(state, team.id)) <= 1;

// ---------- Precio y voluntad del club vendedor ----------
function sellerView(state, person, seller, sellerSquad, contract, Y) {
  const rank = squadRank(sellerSquad, person);
  const surplus = sellerSquad.filter((p) => p.role === person.role).length > (IDEAL[person.role] ?? 4);
  const broke = moneyTrouble(state, seller);
  const lastYear = contract && contract.until <= Y;
  let price = playerValue(state, person, { team: seller }) * (hasDna(seller, 'exportador') ? 1.1 : 1) * presidentStyle(seller).sale;
  let accept = 0.6;
  if (rank === 0) { price *= 2.1; accept = broke ? 0.35 : 0.08; }
  else if (rank <= 2) { price *= 1.5; accept = broke ? 0.45 : 0.25; }
  if (surplus) { price *= 0.85; accept += 0.25; }
  if (broke) { price *= 0.85; accept += 0.25; }
  if (contract?.leaving) { price *= 0.35; accept += 0.45; }
  else if (lastYear) { price *= 0.7; accept += 0.2; }
  if (person.life?.youth === seller.id && bondIndex(person.life?.bonds?.[seller.id] ?? 0) >= 4) accept -= 0.2;
  const why = contract?.leaving ? 'se le termina el contrato y se iba a ir gratis'
    : lastYear ? 'le queda un solo año de contrato'
    : broke ? `${seller.name} necesita la plata`
    : surplus ? `a ${seller.name} le sobran jugadores en ese puesto` : null;
  return { price: Math.max(10_000, price), accept: Math.min(0.95, Math.max(0.02, accept)), why, key: rank <= 2 };
}

// ---------- Qué busca el comprador ----------
function buyerPlan(state, team, squad, rng) {
  const gaps = Object.entries(IDEAL).map(([role, ideal]) => [role, ideal - squad.filter((p) => p.role === role).length]);
  const urgent = gaps.filter(([, g]) => g > 0).sort((a, b) => b[1] - a[1]);
  if (urgent.length) return { role: urgent[0][0], min: 0, need: true };
  const roll = rng.next();
  const role = roll < 0.1 ? GOALKEEPER : roll < 0.4 ? 'defensor' : roll < 0.7 ? 'mediocampista' : 'delantero';
  return { role, min: lineLevel(squad, role) + 15, need: false };
}

// Cuánto ofrece de sueldo un club (los ricos pagan más).
function salaryOffer(state, person, buyer, current, rng) {
  const base = Math.max(current?.salary ?? 0, fairSalary(state, person, buyer));
  const lvl = economyLevelIndex(economyOf(state, buyer).money, squadValue(state, buyer.id));
  const offer = base * (1.1 + 0.1 * Math.max(0, lvl - 2) + rng.next() * 0.3);
  // Nadie le duplica más que el doble de lo que cobra (salvo que cobre menos de lo que vale).
  const cap = Math.max((current?.salary ?? offer) * 2, fairSalary(state, person, buyer) * 1.2);
  return Math.round(Math.min(offer, cap) / 1000) * 1000;
}

// ---------- Qué elige el jugador ----------
// Puntaje de irse a un club comparado con quedarse (> 0 = le gusta más que quedarse).
function moveScore(state, person, from, to, offerSalary, current, rng) {
  const life = person.life ?? {};
  const ambitious = has(person, 'ambicioso'), merc = has(person, 'mercenario'), loyal = has(person, 'leal');
  // Algunos prefieren hacer crecer a un club chico antes que ser uno más en un grande.
  const project = !ambitious && !merc && rng.next() < 0.15;
  let score = (sizeOf(state, to) - sizeOf(state, from)) * (ambitious ? 1.6 : project ? -0.6 : 0.8);
  score += ((offerSalary / Math.max(1000, current?.salary ?? offerSalary)) - 1) * (merc ? 3 : 1.2);
  const toSquad = players(state, to.id);
  score += lineLevel(toSquad, person.role) > eloOf(person) + 40 ? -0.6 : 0.3; // ¿va a jugar?
  score -= Math.max(0, life.bonds?.[from.id] ?? 0) / 100 * (loyal ? 2 : 1);
  const bondTo = life.bonds?.[to.id];
  if (bondTo !== undefined && bondIndex(bondTo) >= 4) score += 1; // volver a casa
  if (bondTo !== undefined && bondIndex(bondTo) <= 1) score -= 3; // donde lo odian, no
  if (rivalryType(state, from.id, to.id) && !merc) score -= 3; // al clásico rival, casi nunca
  if ((life.mood ?? 56) < 35) score += 0.6;
  if ((life.bench ?? 0) >= 4) score += 0.5;
  if (current?.leaving) score += 0.6;
  if (loyal) score -= 0.5;
  return score + rng.next() * 0.6 - 0.3;
}

// ---------- Una búsqueda de un club ----------
function pendingFor(state) {
  return [...state.persons.values()].filter((p) => !p.archived && p.life?.offer);
}

function tryBuy(state, buyer, rng, seq) {
  if (buyer.archived || buyer.soloPlayerId || buyer.national || squadFull(state, buyer.id)) return null;
  const pending = pendingFor(state);
  if (pending.some((p) => p.life.offer.toTeamId === buyer.id)) return null; // ya tiene una oferta esperando
  if (economyLevelIndex(economyOf(state, buyer).money, squadValue(state, buyer.id)) <= 1) return null; // en deuda no compra
  const squad = players(state, buyer.id);
  const plan = buyerPlan(state, buyer, squad, rng);
  const urgent = !completeness(state, buyer.id).complete;
  const Y = currentYear(state);
  const lvl = economyLevelIndex(economyOf(state, buyer).money, squadValue(state, buyer.id));
  const sellerCache = new Map();
  const candidates = [];
  for (const person of state.persons.values()) {
    if (person.archived || person.retired || person.role !== plan.role || person.life?.offer) continue;
    if ((person.life?.cooldown ?? 0) > 0 || person.life?.request) continue;
    if (eloOf(person) < plan.min) continue;
    const st = activeStintOf(state, person.id);
    if (!st || st.teamId === buyer.id) continue;
    const seller = state.teams.get(st.teamId);
    if (!seller || seller.archived || seller.soloPlayerId) continue;
    if (!sellerCache.has(seller.id)) sellerCache.set(seller.id, players(state, seller.id));
    const contract = contractOf(state, person)?.contract;
    const view = sellerView(state, person, seller, sellerCache.get(seller.id), contract, Y);
    if (!canSpend(state, buyer, view.price, urgent)) continue;
    // El rico apunta alto; el ajustado busca algo útil y barato.
    const gain = (eloOf(person) - (plan.need ? lineLevel(squad, plan.role) - 40 : plan.min)) / 25;
    const score = gain * (lvl >= 4 ? 1.4 : lvl === 3 ? 1 : 0.6) + rng.next() * 1.2 - (lvl <= 2 ? view.price / 2_000_000 : 0);
    candidates.push({ person, seller, contract, view, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const c of candidates.slice(0, 10)) {
    if (!canSell(state, c.person, c.seller.id)) continue;
    // Un club grande que viene a buscar tienta un poco más al vendedor.
    const tempt = sizeOf(state, buyer) > sizeOf(state, c.seller) + 0.5 ? 0.1 : 0;
    if (rng.next() >= c.view.accept + tempt) continue;
    return negotiate(state, buyer, c, plan, rng, seq);
  }
  return null;
}

// Arma la pulseada: el comprador y hasta dos clubes más que también lo quieren. El jugador elige.
function negotiate(state, buyer, c, plan, rng, seq) {
  const { person, seller, contract, view } = c;
  const bidders = [{ team: buyer, fee: view.price }];
  const rivals = [...state.teams.values()].filter((t) => t.id !== buyer.id && t.id !== seller.id && !t.archived && !t.soloPlayerId && !t.national
    && !squadFull(state, t.id) && lineLevel(players(state, t.id), person.role) < eloOf(person) && canSpend(state, t, view.price * 1.15, false));
  for (const t of rng.shuffle(rivals).slice(0, 4)) {
    if (bidders.length >= 3) break;
    if (rng.next() < 0.12) bidders.push({ team: t, fee: view.price * (1.05 + rng.next() * 0.15) });
  }
  const options = bidders.map((b) => {
    const salary = salaryOffer(state, person, b.team, contract, rng);
    return { ...b, salary, score: moveScore(state, person, seller, b.team, salary, contract, rng) + (b.fee - view.price) / Math.max(1, view.price) };
  }).sort((a, b) => b.score - a.score);
  const best = options[0];
  const life = lifeOf(state, person);
  if (best.score <= 0) {
    // Rechazó a todos: se queda.
    life.cooldown = COOLDOWN;
    state.put('persons', person);
    publish(state, `mercado-rechazo-${person.id}-${seq}`, 'Mercado', `${person.name} le dijo que no a ${options.map((o) => o.team.name).join(' y ')}`,
      `${seller.name} había aceptado venderlo, pero ${person.name} prefirió quedarse.`, seller.id, person.id, { minor: true });
    return { refused: true, personId: person.id };
  }
  const reason = view.why ? `${best.team.name} va por ${person.name}: ${view.why}`
    : plan.need ? `${best.team.name} necesita ${ROLE_NAME[person.role]}` : `${best.team.name} quiere reforzar ${LINE_NAME[person.role]}`;
  const years = contractYears(person.life?.age, rng);
  const offer = { seq, fromTeamId: seller.id, toTeamId: best.team.id, fee: roundFee(best.fee), salary: best.salary, years, reason,
    rivals: options.slice(1).map((o) => o.team.id) };
  if (askMode(state)) {
    life.offer = offer;
    state.put('persons', person);
    publish(state, `mercado-oferta-${person.id}-${seq}`, 'Mercado', offer.rivals.length ? `Pulseada por ${person.name}` : `${best.team.name} va por ${person.name}`,
      offer.rivals.length ? `${[best.team, ...offer.rivals.map((id) => state.teams.get(id))].map((t) => t.name).join(', ')} lo quieren. Él se inclina por ${best.team.name}.`
        : `${reason}. ${seller.name} aceptaría ${money(offer.fee)}.`, best.team.id, person.id, { minor: true });
    return { offer: true, personId: person.id };
  }
  return completeOffer(state, person, offer);
}

function completeOffer(state, person, offer) {
  const Y = currentYear(state);
  const from = state.teams.get(offer.fromTeamId), to = state.teams.get(offer.toTeamId);
  movePerson(state, person.id, to.id, { fee: offer.fee, contract: { until: Y + offer.years - 1, salary: offer.salary, signedYear: Y } });
  const fresh = state.persons.get(person.id);
  const life = lifeOf(state, fresh);
  life.offer = null;
  life.cooldown = COOLDOWN;
  state.put('persons', fresh);
  const rivals = (offer.rivals ?? []).map((id) => state.teams.get(id)?.name).filter(Boolean);
  publish(state, `mercado-pase-${person.id}-${offer.seq}`, 'Mercado', `${to.name} se queda con ${person.name}`,
    `Pagó ${money(offer.fee)} a ${from.name} y le firmó ${offer.years} ${offer.years === 1 ? 'año' : 'años'} de contrato.${rivals.length ? ` Le ganó la pulseada a ${rivals.join(' y ')}.` : ''}`,
    to.id, person.id, { minor: offer.fee < 3_000_000 });
  return { moved: true, personId: person.id, toTeamId: to.id, fee: offer.fee };
}

// ---------- Después de cada partido ----------
export function marketAfterMatch(state, match) {
  if (!marketOn(state)) return [];
  contractsYearTick(state);
  const chance = CHANCE[marketLevel(state)] ?? 0;
  const seq = match.playedSeq ?? state.meta.seq;
  const out = [];
  for (const id of [match.homeId, match.awayId]) {
    const team = state.teams.get(id);
    if (!team) continue;
    const rng = createRng(`${state.meta.seed}|mercado|${id}|${match.id}`);
    // Los clubes con mucha plata salen más seguido; los que están ajustados, menos.
    const lvl = team.soloPlayerId ? 0 : economyLevelIndex(economyOf(state, team).money, squadValue(state, team.id));
    if (rng.next() >= chance * (lvl >= 4 ? 1.5 : lvl === 3 ? 1 : 0.6)) continue;
    const r = tryBuy(state, team, rng, seq);
    if (r) out.push(r);
  }
  return out;
}

// ---------- Ofertas pendientes (Pedidos) ----------
export function pendingOffers(state) {
  return pendingFor(state).sort((a, b) => b.life.offer.seq - a.life.offer.seq);
}

function offerProblem(state, person, offer) {
  const from = state.teams.get(offer.fromTeamId), to = state.teams.get(offer.toTeamId);
  if (!from || !to || to.archived) return 'El club comprador ya no existe.';
  if (activeStintOf(state, person.id)?.teamId !== from.id) return `${person.name} ya no está en ${from.name}.`;
  if (squadFull(state, to.id)) return `${to.name} ya tiene el plantel completo.`;
  if (!canAfford(state, to, offer.fee)) return `A ${to.name} ya no le alcanza la plata.`;
  if (!canSell(state, person, from.id)) return `${from.name} se quedaría sin jugadores suficientes.`;
  return null;
}

export function answerOffer(state, personId, accept) {
  const person = state.persons.get(personId);
  const offer = person?.life?.offer;
  if (!offer) throw new DomainError('Esa oferta ya no está vigente.', 'NO_OFFER');
  const seq = state.meta.seq;
  if (accept) {
    const problem = offerProblem(state, person, offer);
    if (problem) {
      person.life.offer = null;
      state.put('persons', person);
      throw new DomainError(`La oferta se cayó: ${problem}`, 'NO_OFFER');
    }
    return completeOffer(state, person, offer);
  }
  const to = state.teams.get(offer.toTeamId);
  person.life.offer = null;
  person.life.cooldown = COOLDOWN;
  shiftMood(person.life, -6, seq, `Se le cayó el pase a ${to?.name ?? 'otro club'}`);
  state.put('persons', person);
  return { moved: false };
}

// Aprueba o rechaza todas. Las que ya no se pueden hacer se descartan.
export function answerAllOffers(state, accept) {
  const out = { moved: 0, rejected: 0, dropped: 0 };
  for (const person of pendingOffers(state)) {
    try { const r = answerOffer(state, person.id, accept); if (r.moved) out.moved++; else out.rejected++; }
    catch (error) { if (!(error instanceof DomainError)) throw error; out.dropped++; }
  }
  return out;
}

// ---------- Contratos: repaso al empezar cada año ----------
// Se hace una vez por año (meta.contractYear). La primera vez además deja guardados los contratos de todos.
export function contractsYearTick(state) {
  if (!marketOn(state)) return null;
  const Y = currentYear(state);
  const last = state.meta.contractYear;
  if (last != null && last >= Y) return null;
  const report = { renewed: [], leaving: [], freed: [], asked: [] };
  const all = [...state.persons.values()].filter((p) => !p.archived && !p.retired && isPlayerRole(p.role) && contractOf(state, p));
  for (const p of all) ensureContract(state, p);
  {
    const values = all.map((p) => playerValue(state, p)).sort((a, b) => b - a);
    const starLine = values[Math.min(values.length - 1, 29)] ?? Infinity;
    for (const person of all) {
      const st = activeStintOf(state, person.id);
      const c = st?.deal;
      if (!c) continue;
      const team = state.teams.get(st.teamId);
      if (c.until < Y) expire(state, person, st, team, report);
      else if (c.until === Y && c.talks !== Y) talk(state, person, st, team, starLine, report);
    }
  }
  state.meta.contractYear = Y;
  state.touchMeta();
  return report;
}

// Figura: la más valiosa de su club o una de las 30 más valiosas del universo.
function isStar(state, person, team, starLine) {
  const squad = players(state, team.id);
  const byValue = squad.map((p) => [p.id, playerValue(state, p, { team })]).sort((a, b) => b[1] - a[1]);
  return byValue[0]?.[0] === person.id || playerValue(state, person, { team }) >= starLine;
}

function renewalTerms(state, person, st, team, rng) {
  const life = lifeOf(state, person);
  const squad = players(state, team.id);
  const age = life.age ?? 25;
  const rank = squadRank(squad, person) / Math.max(1, squad.length - 1); // 0 = el mejor
  let clubWants = age >= 34 ? 0.4 : rank < 0.5 ? 0.95 : 0.75;
  if (moneyTrouble(state, team)) clubWants -= 0.2;
  const bond = life.bonds?.[team.id] ?? 0;
  let wants = 0.84 + Math.max(-0.3, Math.min(0.25, bond / 300));
  if ((life.mood ?? 56) < 30) wants -= 0.3;
  if ((life.bench ?? 0) >= 4) wants -= 0.2;
  if (has(person, 'leal')) wants += 0.2;
  if (has(person, 'mercenario')) wants -= 0.1;
  if (has(person, 'ambicioso') && eloOf(person) > lineLevel(squad, person.role) + 50) wants -= 0.35;
  const salary = Math.round(Math.max(st.deal.salary, fairSalary(state, person, team)) * (1.05 + rng.next() * 0.3) / 1000) * 1000;
  return { offer: rng.next() < clubWants, wants: rng.next() < Math.max(0.05, Math.min(0.97, wants)), salary,
    years: contractYears(age, rng) };
}

function renew(state, person, st, years, salary) {
  const Y = currentYear(state);
  const team = state.teams.get(st.teamId);
  st.deal = { ...st.deal, until: Y + years, salary, renewal: null, leaving: false, talks: Y };
  state.put('stints', st);
  addMilestone(lifeOf(state, person), { seq: state.meta.seq, kind: 'renewal', teamId: team.id, text: `Renovó con ${team.name} hasta el Año ${Y + years}` });
  state.put('persons', person);
}

function markLeaving(state, person, st, team, why, star) {
  st.deal = { ...st.deal, renewal: null, leaving: true, talks: currentYear(state) };
  state.put('stints', st);
  publish(state, `contrato-chau-${person.id}-${st.deal.until}`, 'Mercado', `${person.name} no renovará con ${team.name}`,
    `${why}. Al terminar el Año ${st.deal.until} se va gratis… salvo que alguien pague por él antes.`, team.id, person.id, { minor: !star });
  if (star && team.fans) shiftFans(state, team, -1.5, state.meta.seq, `${person.name} no quiere renovar`);
}

function talk(state, person, st, team, starLine, report) {
  if (!team || team.soloPlayerId) return;
  const rng = createRng(`${state.meta.seed}|renueva-j|${st.id}|${st.deal.until}`);
  const terms = renewalTerms(state, person, st, team, rng);
  const star = isStar(state, person, team, starLine);
  if (star && terms.wants && askMode(state)) {
    st.deal = { ...st.deal, talks: currentYear(state), renewal: { seq: state.meta.seq, ...terms } };
    state.put('stints', st);
    publish(state, `contrato-charla-${person.id}-${st.deal.until}`, 'Mercado', `Se le vence el contrato a ${person.name}`,
      `Es su último año en ${team.name}. Pide ${money(terms.salary)} por año para renovar. La decisión está en tus manos.`, team.id, person.id, { minor: true });
    report.asked.push(person.id);
    return;
  }
  if (terms.offer && terms.wants) { renew(state, person, st, terms.years, terms.salary); report.renewed.push(person.id); return; }
  markLeaving(state, person, st, team, terms.wants ? `${team.name} decidió no renovarle` : `${person.name} quiere buscar otro destino`, star);
  report.leaving.push(person.id);
}

function expire(state, person, st, team, report) {
  if (!team) return;
  if (!canSell(state, person, team.id)) { renew(state, person, st, 1, st.deal.salary); report.renewed.push(person.id); return; } // el club lo necesita sí o sí
  const star = st.deal.renewal || isStar(state, person, team, Infinity);
  movePerson(state, person.id, null);
  const life = lifeOf(state, state.persons.get(person.id));
  addMilestone(life, { seq: state.meta.seq, kind: 'left', teamId: team.id, text: `Se le terminó el contrato con ${team.name} y quedó libre` });
  state.put('persons', state.persons.get(person.id));
  publish(state, `contrato-libre-${person.id}-${st.deal.until}`, 'Mercado', `${person.name} se va libre de ${team.name}`,
    `Se le terminó el contrato y ${team.name} no recibe un peso.`, team.id, person.id, { minor: !star });
  if (star && team.fans) shiftFans(state, team, -2, state.meta.seq, `Se fue gratis ${person.name}`);
  report.freed.push(person.id);
}

// Renovaciones de figuras que esperan tu decisión.
export function pendingPlayerRenewals(state) {
  return [...state.stints.values()].filter((s) => s.toSeq == null && s.deal?.renewal && !state.persons.get(s.personId)?.archived && isPlayerRole(state.persons.get(s.personId)?.role))
    .sort((a, b) => b.deal.renewal.seq - a.deal.renewal.seq);
}

export function answerPlayerRenewal(state, stintId, accept) {
  const st = state.stints.get(stintId);
  const r = st?.deal?.renewal;
  if (!r || st.toSeq != null) throw new DomainError('Esa renovación ya no está pendiente.', 'NO_RENEWAL');
  const person = state.persons.get(st.personId), team = state.teams.get(st.teamId);
  if (accept) { renew(state, person, st, r.years, r.salary); return { renewed: true }; }
  markLeaving(state, person, st, team, `${team.name} decidió no renovarle`, true);
  return { renewed: false };
}

export function answerAllPlayerRenewals(state, accept) {
  let n = 0;
  for (const st of pendingPlayerRenewals(state)) { answerPlayerRenewal(state, st.id, accept); n++; }
  return n;
}

export const marketPendingCount = (state) => (marketOn(state) ? pendingOffers(state).length + pendingPlayerRenewals(state).length : 0);
