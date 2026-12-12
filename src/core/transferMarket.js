import { GOALKEEPER, isPlayerRole } from './constants.js';
import { createRng } from './prng.js';
import { DomainError } from './errors.js';
import { membersOf, activeStintOf, completeness, squadFull } from './selectors.js';
import { playerValue, canAfford, economyOf, economyLevelIndex, squadValue, money, wageBill, economyEnabled, bookClub } from './economy.js';
import { recordTransfer } from './stints.js';
import { growthLeft, growthAfterMatch } from './growth.js';
import { addRumor, raiseRumor, endRumor, liveRumors, rumorById, tickRumors, marketTick } from './rumors.js';
import { coachMarketAfterMatch, pendingCoachOffers } from './coachMarket.js';
import { gloryRanks } from './coaches.js';
import { recordValue, valuesAfterMatch } from './marketValue.js';
import { movePerson } from './transfers.js';
import { lifeOf, shiftMood, addMilestone, bondIndex, isEternal } from './lives.js';
import { rivalryType } from './rivalries.js';
import { publish } from './press.js';
import { supporters, prestigeOf } from './prestige.js';
import { shiftFans } from './fans.js';
import { hasDna, presidentStyle, hasPresidentTrait } from './clubTraits.js';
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
// Club "grande": el cuarto de arriba en la tabla de grandeza (gloria, hinchas y ELO).
const grandeur = (state, team) => gloryRanks(state).get(team.id) ?? 1;
const isBig = (state, team) => grandeur(state, team) <= 0.25;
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

// ---------- Memoria de cálculos ----------
// Una búsqueda mira cientos de candidatos: el valor de cada plantel y de cada jugador se calcula una sola vez
// mientras el universo no cambie (state.version). Antes se recalculaba el plantel del comprador por candidato.
let memo = { state: null, version: -1 };
function cache(state) {
  if (memo.state !== state || memo.version !== state.version)
    memo = { state, version: state.version, prestige: prestigeOf(state), squads: new Map(), values: new Map(), budgets: new Map() };
  return memo;
}
function squadVal(state, teamId) {
  const M = cache(state);
  if (!M.squads.has(teamId)) M.squads.set(teamId, squadValue(state, teamId, M.prestige));
  return M.squads.get(teamId);
}
function valueOf(state, person, team) {
  const M = cache(state);
  if (!M.values.has(person.id)) M.values.set(person.id, playerValue(state, person, { team, prestige: M.prestige }));
  return M.values.get(person.id);
}
const levelOf = (state, team) => economyLevelIndex(economyOf(state, team, squadVal(state, team.id)).money, squadVal(state, team.id));

// El mercado no funde a nadie: compra con lo que le sobra, guardando medio año de sueldos (si le falta gente para
// armar el equipo, puede usar todo lo que canAfford le permite). Devuelve el máximo que puede pagar.
function budgetOf(state, team, urgent) {
  const M = cache(state);
  const key = team.id + (urgent ? '!' : '');
  if (M.budgets.has(key)) return M.budgets.get(key);
  let budget = Infinity;
  if (economyEnabled(state)) {
    const squad = squadVal(state, team.id);
    const money = economyOf(state, team, squad).money;
    const bill = wageBill(squad);
    // Lo mismo que canAfford: inhibido no paga nada; si no, puede quedar debiendo hasta su tope de riesgo.
    budget = economyLevelIndex(money, squad) === 0 ? -Infinity : money + bill * presidentStyle(team).risk;
    if (!urgent) budget = Math.min(budget, money - bill * 0.5);
  }
  M.budgets.set(key, budget);
  return budget;
}
const canSpend = (state, team, price, urgent) => price <= budgetOf(state, team, urgent);

const moneyTrouble = (state, team) => levelOf(state, team) <= 1;

// ---------- Precio y voluntad del club vendedor ----------
// buyer: el club que compra (el presidente Negociador regatea un 20 %).
function sellerView(state, person, seller, sellerSquad, contract, Y, buyer = null) {
  const rank = squadRank(sellerSquad, person);
  const surplus = sellerSquad.filter((p) => p.role === person.role).length > (IDEAL[person.role] ?? 4);
  const broke = moneyTrouble(state, seller);
  const lastYear = contract && contract.until <= Y;
  let price = valueOf(state, person, seller) * (hasDna(seller, 'exportador') ? 1.1 : 1) * presidentStyle(seller).sale;
  let accept = 0.6;
  if (rank === 0) { price *= 2.1; accept = broke ? 0.35 : 0.08; }
  else if (rank <= 2) { price *= 1.5; accept = broke ? 0.45 : 0.25; }
  if (surplus) { price *= 0.85; accept += 0.25; }
  if (broke) { price *= 0.85; accept += 0.25; }
  if (contract?.leaving) { price *= 0.35; accept += 0.45; }
  else if (lastYear) { price *= 0.7; accept += 0.2; }
  if (person.life?.youth === seller.id && bondIndex(person.life?.bonds?.[seller.id] ?? 0) >= 4) accept -= 0.2;
  // Los grandes venden a sus figuras veteranas antes de que empiecen a bajar (y las cobran bien).
  const peakSale = (person.life?.age ?? 0) >= 30 && rank <= 2 && isBig(state, seller);
  if (peakSale) accept = Math.max(accept, 0.55);
  const why = contract?.leaving ? 'se le termina el contrato y se iba a ir gratis'
    : lastYear ? 'le queda un solo año de contrato'
    : broke ? `${seller.name} necesita la plata`
    : peakSale ? `${seller.name} lo vende antes de que empiece a bajar`
    : surplus ? `a ${seller.name} le sobran jugadores en ese puesto` : null;
  if (buyer && hasPresidentTrait(buyer, 'negociador')) price *= 0.8;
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
  const lvl = levelOf(state, buyer);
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

// Objetivos que el club ya tiene en carpeta (rumores vivos de compra o préstamo).
const targetsOf = (state, teamId) => liveRumors(state).filter((r) => r.teamId === teamId && (r.kind === 'buy' || r.kind === 'loan'));
const MAX_TARGETS = 3;

function tryBuy(state, buyer, rng, seq) {
  if (buyer.archived || buyer.soloPlayerId || buyer.national || squadFull(state, buyer.id)) return null;
  const targets = targetsOf(state, buyer.id);
  if (targets.length >= MAX_TARGETS) return null;
  const chased = new Set(targets.map((r) => r.personId));
  const closing = new Set(liveRumors(state).filter((r) => r.level >= 4).map((r) => r.personId));
  if (levelOf(state, buyer) <= 1) return null; // en deuda no compra
  const squad = players(state, buyer.id);
  const urgent = !completeness(state, buyer.id).complete;
  // Los grandes con plata también apuestan por pibes con proyección (y después suelen prestarlos).
  if (!urgent && levelOf(state, buyer) >= 3 && grandeur(state, buyer) <= 0.5 && rng.next() < 0.4) {
    const r = tryProspect(state, buyer, chased, closing, rng);
    if (r) return r;
  }
  const plan = buyerPlan(state, buyer, squad, rng);
  const Y = currentYear(state);
  const lvl = levelOf(state, buyer);
  const budget = budgetOf(state, buyer, urgent);
  const baseLine = plan.need ? lineLevel(squad, plan.role) - 40 : plan.min;
  const sellerCache = new Map();
  const candidates = [];
  for (const person of state.persons.values()) {
    if (person.archived || person.retired || person.role !== plan.role || person.life?.offer || chased.has(person.id) || closing.has(person.id)) continue;
    if ((person.life?.cooldown ?? 0) > 0 || person.life?.request) continue;
    if (eloOf(person) < plan.min) continue;
    const st = activeStintOf(state, person.id);
    if (!st || st.teamId === buyer.id || st.loan) continue; // a los que están a préstamo no se los compra
    const seller = state.teams.get(st.teamId);
    if (!seller || seller.archived || seller.soloPlayerId) continue;
    const cheap = valueOf(state, person, seller) * 0.2 <= budget; // ni con la mayor rebaja le alcanzaría
    if (!cheap && budget < 0) continue;
    if (!sellerCache.has(seller.id)) sellerCache.set(seller.id, players(state, seller.id));
    const contract = contractOf(state, person)?.contract;
    let view;
    if (cheap) view = sellerView(state, person, seller, sellerCache.get(seller.id), contract, Y, buyer);
    let loan = false;
    if (!view || view.price > budget) {
      // No le alcanza para comprarlo: si el dueño no lo usa, lo puede pedir a préstamo (paga solo el sueldo).
      if (!loanable(sellerCache.get(seller.id), person, contract, Y) || budget < (contract?.salary ?? 0) * 0.5) continue;
      view = { price: 0, accept: 0.7, why: `en ${seller.name} no tiene lugar`, key: false };
      loan = true;
    }
    // El rico apunta alto; el ajustado busca algo útil y barato.
    const gain = (eloOf(person) - baseLine) / 25;
    const score = gain * (lvl >= 4 ? 1.4 : lvl === 3 ? 1 : 0.6) + rng.next() * 1.2 - (lvl <= 2 ? view.price / 2_000_000 : 0);
    candidates.push({ person, seller, contract, view, score: score - (loan ? 0.4 : 0), loan });
  }
  candidates.sort((a, b) => b.score - a.score);
  const c = candidates.slice(0, 6).find((x) => canSell(state, x.person, x.seller.id));
  if (!c) return null;
  // Nace el rumor. Si le falta un puesto, arranca más avanzado (ya hay un contacto).
  const note = c.loan ? `pide a préstamo a ${c.person.name}: ${c.view.why}`
    : c.view.why ? `va por ${c.person.name}: ${c.view.why}`
    : plan.need ? `necesita ${ROLE_NAME[c.person.role]}` : `quiere reforzar ${LINE_NAME[c.person.role]}`;
  return addRumor(state, { kind: c.loan ? 'loan' : 'buy', personId: c.person.id, teamId: buyer.id, fromTeamId: c.seller.id,
    level: plan.need || urgent ? 2 : 1, fee: c.view.price, need: plan.need, note });
}

// Una promesa: 20 años o menos, con mucho margen para crecer y que el vendedor no tenga como figura.
function tryProspect(state, buyer, chased, closing, rng) {
  const budget = budgetOf(state, buyer, false);
  let best = null;
  for (const person of state.persons.values()) {
    if (person.archived || person.retired || !isPlayerRole(person.role) || (person.life?.age ?? 99) > 20) continue;
    if (person.life?.offer || chased.has(person.id) || closing.has(person.id) || (person.life?.cooldown ?? 0) > 0) continue;
    const left = growthLeft(state, person);
    if (left < 60) continue;
    const st = activeStintOf(state, person.id);
    if (!st || st.teamId === buyer.id || st.loan) continue;
    const seller = state.teams.get(st.teamId);
    if (!seller || seller.soloPlayerId || grandeur(state, seller) < grandeur(state, buyer)) continue;
    if (valueOf(state, person, seller) * 1.5 > budget * 0.4) continue;
    const score = left + rng.next() * 40;
    if (!best || score > best.score) best = { person, seller, score };
  }
  if (!best) return null;
  return addRumor(state, { kind: 'buy', personId: best.person.id, teamId: buyer.id, fromTeamId: best.seller.id, level: 2, prospect: true,
    fee: valueOf(state, best.person, best.seller) * 1.3, note: `apuesta por la promesa ${best.person.name}` });
}

// Los grandes ponen en venta a una figura veterana antes de que empiece a bajar: le buscan comprador.
function trySellVeteran(state, seller, rng) {
  if (seller.archived || seller.soloPlayerId || seller.national || !isBig(state, seller)) return null;
  const squad = players(state, seller.id);
  const chased = new Set(liveRumors(state).map((r) => r.personId));
  const pick = squad.filter((p) => (p.life?.age ?? 0) >= 30 && (p.life?.age ?? 0) <= 32 && squadRank(squad, p) <= 3 && !chased.has(p.id)
    && !p.life?.offer && canSell(state, p, seller.id) && !contractOf(state, p)?.contract?.leaving)
    .sort((a, b) => eloOf(b) - eloOf(a))[0];
  if (!pick) return null;
  const price = valueOf(state, pick, seller) * 1.2;
  const buyers = [...state.teams.values()].filter((t) => t.id !== seller.id && !t.archived && !t.soloPlayerId && !t.national && !squadFull(state, t.id)
    && targetsOf(state, t.id).length < MAX_TARGETS && lineLevel(players(state, t.id), pick.role) < eloOf(pick) && canSpend(state, t, price, false));
  if (!buyers.length) return null;
  const buyer = rng.pick ? rng.pick(buyers) : buyers[rng.int(buyers.length)];
  const r = addRumor(state, { kind: 'buy', personId: pick.id, teamId: buyer.id, fromTeamId: seller.id, level: 2, sale: true, fee: price,
    note: `va por ${pick.name}: ${seller.name} lo vende antes de que empiece a bajar` });
  if (r) publish(state, `venta-veterano-${pick.id}-${r.id}`, 'Mercado', `${seller.name} escucha ofertas por ${pick.name}`,
    `Tiene ${pick.life.age} años y está en su mejor momento: en ${seller.name} creen que es hora de venderlo bien.`, seller.id, pick.id, { minor: true });
  return r;
}

// ---------- Préstamos ----------
// Un jugador se presta si en su club no es titular (o es un pibe que necesita minutos), no es figura y no está en
// su último año de contrato. El que lo recibe paga el sueldo; vuelve solo al terminar el año.
function loanable(ownerSquad, person, contract, Y) {
  if (!contract || contract.leaving || contract.until <= Y) return false;
  const sameRole = ownerSquad.filter((p) => p.role === person.role).sort((a, b) => eloOf(b) - eloOf(a));
  const rank = sameRole.findIndex((p) => p.id === person.id);
  if (squadRank(ownerSquad, person) <= 2) return false;
  return rank >= (STARTERS[person.role] ?? 2) || ((person.life?.age ?? 30) <= 21 && (person.life?.bench ?? 0) >= 2);
}

function negotiateLoan(state, person, owner, to, contract, reason, rng, seq, rumor = null) {
  // ¿Le sirve al jugador? Si allá va a jugar, casi siempre sí.
  const plays = lineLevel(players(state, to.id), person.role) < eloOf(person) + 20;
  const score = moveScore(state, person, owner, to, contract?.salary ?? 0, contract, rng) + (plays ? 0.9 : -0.4) + ((person.life?.bench ?? 0) >= 3 ? 0.4 : 0);
  const life = lifeOf(state, person);
  if (score <= 0) {
    life.cooldown = COOLDOWN; state.put('persons', person);
    if (rumor) endRumor(state, rumor, 'fell', `${person.name} no quiso ir a préstamo`);
    return { refused: true, personId: person.id };
  }
  if (rumor) raiseRumor(state, rumor, 4);
  // A veces el que lo recibe se guarda una opción de compra (un poco más de lo que vale hoy).
  const option = rng.next() < 0.4 ? roundFee(valueOf(state, person, owner) * (1.1 + rng.next() * 0.3)) : null;
  const offer = { kind: 'loan', seq, fromTeamId: owner.id, toTeamId: to.id, fee: 0, salary: contract?.salary ?? fairSalary(state, person, owner), option, reason, rivals: [], rumorId: rumor?.id ?? null };
  if (askMode(state)) {
    life.offer = offer;
    state.put('persons', person);
    publish(state, `mercado-prestamo-${person.id}-${seq}`, 'Mercado', `${to.name} quiere a ${person.name} a préstamo`,
      `${reason}.${option ? ` Con opción de compra por ${money(option)}.` : ''}`, to.id, person.id, { minor: true });
    return { offer: true, personId: person.id };
  }
  return completeOffer(state, person, offer);
}

// El dueño sale a prestar: un pibe con techo que no juega, o un suplente que le sobra.
function tryLoanOut(state, owner, rng, seq) {
  if (owner.archived || owner.soloPlayerId || owner.national) return null;
  const squad = players(state, owner.id);
  const Y = currentYear(state);
  const pending = new Set([...pendingFor(state).map((p) => p.id), ...liveRumors(state).filter((r) => r.kind === 'loan' || r.level >= 3).map((r) => r.personId)]);
  const options = squad.filter((p) => !pending.has(p.id) && !p.life?.request && (p.life?.cooldown ?? 0) <= 0 && canSell(state, p, owner.id)
    && loanable(squad, p, contractOf(state, p)?.contract, Y));
  if (!options.length) return null;
  const growth = (p) => growthLeft(state, p);
  const person = options.sort((a, b) => growth(b) + (b.life?.bench ?? 0) * 5 - growth(a) - (a.life?.bench ?? 0) * 5)[0];
  const contract = contractOf(state, person).contract;
  // Adónde: un club que lo necesite (donde juegue) y pueda pagarle el sueldo.
  let best = null;
  for (const t of state.teams.values()) {
    if (t.id === owner.id || t.archived || t.soloPlayerId || t.national || squadFull(state, t.id)) continue;
    if (budgetOf(state, t, false) < contract.salary * 0.5) continue;
    if (targetsOf(state, t.id).length >= MAX_TARGETS) continue;
    const gap = eloOf(person) - lineLevel(players(state, t.id), person.role);
    if (gap < -10) continue;
    const score = gap / 30 + rng.next();
    if (!best || score > best.score) best = { t, score };
  }
  if (!best) return null;
  const young = (person.life?.age ?? 30) <= 21;
  // El dueño lo ofrece: el rumor nace en nivel 2.
  return addRumor(state, { kind: 'loan', personId: person.id, teamId: best.t.id, fromTeamId: owner.id, level: 2, fee: 0, offered: true,
    note: young ? `lo pide a préstamo: ${owner.name} quiere que sume minutos` : `lo pide a préstamo: en ${owner.name} no lo tienen en cuenta` });
}

// La pulseada: todos los clubes que llegaron a nivel 2 o más con este jugador. Él elige (o rechaza a todos).
// bids: [{ rumor, team, fee }]. Devuelve el resultado; los rumores quedan cerrados o en nivel 4.
function negotiate(state, person, seller, contract, bids, rng, seq) {
  const base = Math.min(...bids.map((b) => b.fee));
  const options = bids.map((b) => {
    const salary = salaryOffer(state, person, b.team, contract, rng);
    return { ...b, salary, score: moveScore(state, person, seller, b.team, salary, contract, rng) + (b.fee - base) / Math.max(1, base) };
  }).sort((a, b) => b.score - a.score);
  const best = options[0];
  const life = lifeOf(state, person);
  if (best.score <= 0) {
    // Rechazó a todos: se queda.
    life.cooldown = COOLDOWN;
    state.put('persons', person);
    for (const o of options) endRumor(state, o.rumor, 'fell', `${person.name} prefirió quedarse en ${seller.name}`);
    publish(state, `mercado-rechazo-${person.id}-${seq}`, 'Mercado', `${person.name} le dijo que no a ${options.map((o) => o.team.name).join(' y ')}`,
      `${seller.name} había aceptado venderlo, pero ${person.name} prefirió quedarse.`, seller.id, person.id, { minor: true });
    return { refused: true, personId: person.id };
  }
  for (const o of options.slice(1)) endRumor(state, o.rumor, 'fell', `${person.name} eligió ${best.team.name}`);
  raiseRumor(state, best.rumor, 4);
  const reason = `${best.team.name} ${best.rumor.note}`;
  const years = contractYears(person.life?.age, rng);
  const offer = { seq, fromTeamId: seller.id, toTeamId: best.team.id, fee: roundFee(best.fee), salary: best.salary, years, reason,
    rivals: options.slice(1).map((o) => o.team.id), rumorId: best.rumor.id };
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
  if (offer.kind === 'loan') {
    const deal = { ...(contractOf(state, person)?.contract ?? {}) };
    delete deal.renewal; delete deal.talks;
    movePerson(state, person.id, to.id, { fee: 0, kind: 'loan', contract: deal,
      loan: { ownerId: from.id, until: Y, option: offer.option ?? null, apps0: person.life?.apps ?? 0 } });
    const fresh = state.persons.get(person.id);
    const life = lifeOf(state, fresh);
    life.offer = null;
    life.cooldown = COOLDOWN;
    addMilestone(life, { seq: state.meta.seq, kind: 'loan', teamId: to.id, text: `Se fue a préstamo de ${from.name} a ${to.name}` });
    state.put('persons', fresh);
    publish(state, `mercado-cedido-${person.id}-${offer.seq}`, 'Mercado', `${person.name}, a préstamo en ${to.name}`,
      `${from.name} lo cede hasta fin del Año ${Y}. ${to.name} se hace cargo del sueldo${offer.option ? ` y tiene opción de compra por ${money(offer.option)}` : ''}.`,
      to.id, person.id, { minor: true });
    closeRumorOf(state, offer, 'done');
    return { moved: true, loan: true, personId: person.id, toTeamId: to.id, fee: 0 };
  }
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
  closeRumorOf(state, offer, 'done');
  return { moved: true, personId: person.id, toTeamId: to.id, fee: offer.fee };
}

function closeRumorOf(state, offer, outcome, text = null) {
  const rumor = offer?.rumorId && rumorById(state, offer.rumorId);
  if (rumor) endRumor(state, rumor, outcome, text);
}

// ---------- Cómo crece cada rumor ----------
// Cuando el club interesado juega, cada rumor suyo puede subir un nivel. Los de nivel 1 a veces se apagan solos y
// los que no se mueven en mucho tiempo se enfrían.
const ADVANCE = [0, 0.3, 0.3, 0.35];
const NOISE_ADVANCE = 0.08, NOISE_FADE = 0.12, FADE_1 = 0.06, COLD = 10;

function rumorProblem(state, r) {
  const person = state.persons.get(r.personId), team = state.teams.get(r.teamId);
  if (!person || person.archived || person.retired || !team || team.archived) return 'ya no se da';
  const st = activeStintOf(state, person.id);
  if (!st || st.teamId !== r.fromTeamId || st.loan) return `${person.name} ya no está en ese club`;
  if (r.kind === 'noise') return null;
  if (squadFull(state, team.id)) return `${team.name} completó su plantel`;
  if (person.life?.offer && person.life.offer.rumorId !== r.id) return `${person.name} ya negocia con otro club`;
  if (!canSell(state, person, r.fromTeamId)) return `${state.teams.get(r.fromTeamId)?.name ?? 'Su club'} no puede desprenderse de él`;
  return null;
}

function advanceRumors(state, team, rng, seq) {
  for (const r of liveRumors(state)) {
    if (r.teamId !== team.id || r.kind === 'coach') continue;
    if (r.level >= 4) {
      // Esperando tu respuesta: si la oferta ya no existe, se cierra.
      const person = state.persons.get(r.personId);
      if (!person?.life?.offer || person.life.offer.rumorId !== r.id) endRumor(state, r, 'fell');
      continue;
    }
    r.idle = (r.idle ?? 0) + 1;
    if (r.idle > COLD) { endRumor(state, r, 'fell', 'se enfrió'); continue; }
    const roll = rng.next();
    if (r.kind === 'noise') {
      if (roll < NOISE_FADE) endRumor(state, r, 'fell', 'era humo');
      else if (r.level < 2 && roll > 1 - NOISE_ADVANCE) raiseRumor(state, r, 2);
      continue;
    }
    if (r.level === 1 && roll < FADE_1) { endRumor(state, r, 'fell', 'se apagó'); continue; }
    if (roll < 1 - ADVANCE[r.level]) continue;
    const problem = rumorProblem(state, r);
    if (problem) { endRumor(state, r, 'fell', problem); continue; }
    // Si el pase no se puede hacer (plantel, reglas del torneo), el rumor se cae; el partido sigue.
    try { stepRumor(state, r, team, rng, seq); }
    catch (e) { if (!(e instanceof DomainError)) throw e; endRumor(state, r, 'fell', e.message); }
  }
}

function stepRumor(state, r, team, rng, seq) {
  const person = state.persons.get(r.personId), seller = state.teams.get(r.fromTeamId);
  const contract = contractOf(state, person)?.contract;
  const Y = currentYear(state);
  if (r.level === 1) { raiseRumor(state, r, 2); return; }
  if (r.level === 2) {
    if (r.kind === 'loan') {
      if (!r.offered && rng.next() >= 0.7) { endRumor(state, r, 'fell', `${seller.name} no lo presta`); return; }
      raiseRumor(state, r, 3);
      return;
    }
    // El vendedor decide si negocia.
    const view = sellerView(state, person, seller, players(state, seller.id), contract, Y, team);
    if (!canSpend(state, team, r.sale ? Math.min(r.fee ?? view.price, view.price) : view.price, !completeness(state, team.id).complete)) { endRumor(state, r, 'fell', `a ${team.name} no le alcanza`); return; }
    const tempt = sizeOf(state, team) > sizeOf(state, seller) + 0.5 ? 0.1 : 0;
    const accept = r.sale ? 1 : view.accept + tempt;
    if (!canSell(state, person, seller.id) || rng.next() >= accept) { endRumor(state, r, 'fell', `${seller.name} no lo vende`); return; }
    r.fee = r.sale ? Math.min(r.fee ?? view.price, view.price) : view.price;
    raiseRumor(state, r, 3);
    publish(state, `rumor-avanza-${r.id}`, 'Mercado', `Avanza: ${team.name} negocia por ${person.name}`,
      `${seller.name} escucha ofertas. Se habla de ${money(roundFee(view.price))}.`, team.id, person.id, { minor: true });
    // Se suman otros clubes: arranca la pulseada.
    const rivals = [...state.teams.values()].filter((x) => x.id !== team.id && x.id !== seller.id && !x.archived && !x.soloPlayerId && !x.national
      && !squadFull(state, x.id) && targetsOf(state, x.id).length < MAX_TARGETS && lineLevel(players(state, x.id), person.role) < eloOf(person)
      && canSpend(state, x, view.price * 1.15, false));
    let joined = 0;
    for (const x of rng.shuffle(rivals).slice(0, 4)) {
      if (joined >= 2 || rng.next() >= 0.15) continue;
      if (addRumor(state, { kind: 'buy', personId: person.id, teamId: x.id, fromTeamId: seller.id, level: 2, fee: view.price * (1.05 + rng.next() * 0.15), rival: true,
        note: `se mete en la pulseada por ${person.name}` })) joined++;
    }
    if (joined) publish(state, `rumor-pulseada-${r.id}`, 'Mercado', `Pulseada por ${person.name}`,
      `${[team, ...liveRumors(state).filter((x) => x.personId === person.id && x.rival).map((x) => state.teams.get(x.teamId))].filter(Boolean).map((x) => x.name).join(', ')} lo quieren.`,
      team.id, person.id, { minor: true });
    return;
  }
  // Nivel 3 → 4: se define.
  if (r.kind === 'loan') {
    negotiateLoan(state, person, seller, team, contract, `${team.name} ${r.note}`, rng, seq, r);
    return;
  }
  const bids = liveRumors(state).filter((x) => x.kind === 'buy' && x.personId === person.id && x.level >= 2 && !rumorProblem(state, x))
    .map((x) => ({ rumor: x, team: state.teams.get(x.teamId), fee: x.fee ?? r.fee }))
    .filter((b) => b.team && canSpend(state, b.team, b.fee, false) || b.rumor === r);
  negotiate(state, person, seller, contract, bids, rng, seq);
}

// Humo: un club grande "mira" a un jugador. Barato de calcular (una muestra al azar) y casi siempre queda en nada.
function spawnNoise(state, team, rng) {
  if (team.archived || team.soloPlayerId || team.national || levelOf(state, team) < 3) return;
  const ids = noisePool(state);
  if (!ids.length) return;
  let best = null;
  for (let i = 0; i < 12; i++) {
    const p = state.persons.get(ids[rng.int(ids.length)]);
    const st = p && activeStintOf(state, p.id);
    if (!st || st.teamId === team.id || st.loan || p.retired) continue;
    if (!best || eloOf(p) > eloOf(best.p)) best = { p, st };
  }
  if (!best || eloOf(best.p) < lineLevel(players(state, team.id), best.p.role)) return;
  addRumor(state, { kind: 'noise', personId: best.p.id, teamId: team.id, fromTeamId: best.st.teamId, level: 1, note: `lo sigue de cerca` });
}

let noiseCache = { state: null, tick: -99, ids: [] };
function noisePool(state) {
  const t = marketTick(state);
  if (noiseCache.state !== state || t - noiseCache.tick > 30) {
    const ids = [];
    for (const p of state.persons.values()) if (!p.archived && !p.retired && isPlayerRole(p.role)) ids.push(p.id);
    noiseCache = { state, tick: t, ids };
  }
  return noiseCache.ids;
}

// ---------- Después de cada partido ----------
export function marketAfterMatch(state, match) {
  if (!marketOn(state)) return [];
  contractsYearTick(state);
  growthAfterMatch(state, match);
  valuesAfterMatch(state, match);
  tickRumors(state);
  const chance = CHANCE[marketLevel(state)] ?? 0;
  const seq = match.playedSeq ?? state.meta.seq;
  const out = [];
  for (const id of [match.homeId, match.awayId]) {
    const team = state.teams.get(id);
    if (!team) continue;
    const rng = createRng(`${state.meta.seed}|mercado|${id}|${match.id}`);
    advanceRumors(state, team, createRng(`${state.meta.seed}|rumores|${id}|${match.id}`), seq);
    const moodRng = createRng(`${state.meta.seed}|valorado|${id}|${match.id}`);
    if (moodRng.next() < 0.04) checkUndervalued(state, team, moodRng);
    if (moodRng.next() < chance * 1.2) trySellVeteran(state, team, moodRng);
    if (rng.next() < chance * 1.4) spawnNoise(state, team, createRng(`${state.meta.seed}|humo|${id}|${match.id}`));
    // Los clubes con mucha plata salen más seguido; los que están ajustados, menos.
    const lvl = team.soloPlayerId ? 0 : levelOf(state, team);
    if (rng.next() >= chance * (lvl >= 4 ? 1.5 : lvl === 3 ? 1 : 0.6)) continue;
    const r = tryBuy(state, team, rng, seq);
    if (r) out.push(r);
  }
  // Préstamos que ofrece el dueño (un poco menos seguido que las compras).
  for (const id of [match.homeId, match.awayId]) {
    const team = state.teams.get(id);
    if (!team) continue;
    const rng = createRng(`${state.meta.seed}|prestar|${id}|${match.id}`);
    if (rng.next() >= chance * 0.5) continue;
    const r = tryLoanOut(state, team, rng, seq);
    if (r) out.push(r);
  }
  coachMarketAfterMatch(state, match, { chance, askMode: askMode(state), budgetOf: (team) => budgetOf(state, team, false) });
  return out;
}

// ---------- Jugadores que no se sienten valorados ----------
// Una figura del club (de las 3 mejores) que cobra mucho menos de lo que vale se pone triste. El mercenario se enoja
// más; el leal casi no se queja. Con el ánimo bajo, después pide irse (como cualquier jugador bajoneado).
const UNDERPAID = 0.45;
export function checkUndervalued(state, team, rng) {
  if (team.soloPlayerId || team.national) return;
  const squad = players(state, team.id);
  const Y = currentYear(state);
  for (const person of squad) {
    if (squadRank(squad, person) > 1) continue;
    const st = activeStintOf(state, person.id);
    const deal = st?.deal;
    if (!deal || st.loan || deal.leaving || deal.renewal) continue;
    const fair = fairSalary(state, person, team);
    if (deal.salary >= fair * UNDERPAID) continue;
    const life = lifeOf(state, person);
    if ((life.underpaid ?? -99) >= Y) continue; // una vez por año
    life.underpaid = Y;
    const traits = life.traits ?? [];
    const hit = traits.includes('mercenario') ? 16 : traits.includes('leal') ? 4 : 10;
    shiftMood(life, -hit, state.meta.seq, `Siente que en ${team.name} no lo valoran: cobra ${money(deal.salary)} y vale mucho más`);
    addMilestone(life, { seq: state.meta.seq, kind: 'mood', teamId: team.id, text: `Se quejó de su sueldo en ${team.name}` });
    state.put('persons', person);
    if (!traits.includes('leal') && rng.next() < 0.6) publish(state, `mal-pago-${person.id}-${Y}`, 'Vestuario', `${person.name}, molesto en ${team.name}`,
      `Es de los mejores del plantel y cobra ${money(deal.salary)} por año, muy por debajo de lo que vale. "Me gustaría sentirme valorado", dejó picando.`,
      team.id, person.id, { minor: true });
    return; // uno por vez
  }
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
  if (offer.kind !== 'loan' && !canAfford(state, to, offer.fee)) return `A ${to.name} ya no le alcanza la plata.`;
  if (activeStintOf(state, person.id)?.loan) return `${person.name} está a préstamo.`;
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
      closeRumorOf(state, offer, 'fell', problem);
      person.life.offer = null;
      state.put('persons', person);
      throw new DomainError(`La oferta se cayó: ${problem}`, 'NO_OFFER');
    }
    return completeOffer(state, person, offer);
  }
  const to = state.teams.get(offer.toTeamId);
  closeRumorOf(state, offer, 'denied', 'lo frenaste');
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
  const report = { renewed: [], leaving: [], freed: [], asked: [], bought: [], returned: [], extended: [] };
  // Primero terminan los préstamos del año que pasó (vuelven, se compran o se extienden).
  for (const st of [...state.stints.values()]) if (st.toSeq == null && st.loan && st.loan.until < Y) endLoan(state, st, Y, report);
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
      else if (c.until === Y && c.talks !== Y && !st.loan) talk(state, person, st, team, starLine, report);
    }
  }
  for (const p of all) if (!p.retired && !p.archived) recordValue(state, state.persons.get(p.id) ?? p);
  state.meta.contractYear = Y;
  state.touchMeta();
  return report;
}

function endLoan(state, st, Y, report) {
  const person = state.persons.get(st.personId), to = state.teams.get(st.teamId), owner = state.teams.get(st.loan.ownerId);
  if (!person || !to) return;
  if (!owner || owner.archived) { delete st.loan; state.put('stints', st); return; } // el dueño ya no existe: se queda
  const rng = createRng(`${state.meta.seed}|fin-prestamo|${st.id}|${Y}`);
  const apps = (person.life?.apps ?? 0) - (st.loan.apps0 ?? 0);
  const useful = apps >= 8 && lineLevel(players(state, to.id), person.role) <= eloOf(person) + 15;
  const life = lifeOf(state, person);
  // Opción de compra: si le fue bien y hay plata, se la quedan.
  if (st.loan.option != null && useful && st.deal?.until >= Y && canSpend(state, to, st.loan.option, false) && rng.next() < 0.75) {
    const fee = st.loan.option;
    delete st.loan;
    st.deal = { until: Y + contractYears(life.age, rng) - 1, salary: st.deal.salary, signedYear: Y };
    state.put('stints', st);
    bookClub(state, owner, 'sales', fee, `Opción de compra de ${person.name} (${to.name})`);
    bookClub(state, to, 'purchases', -fee, `Ejecutó la opción de compra de ${person.name}`);
    recordTransfer(state, { personId: person.id, role: person.role, fromTeamId: owner.id, toTeamId: to.id, kind: 'transfer', fee });
    recordValue(state, person, { f: fee, t: to.id });
    addMilestone(life, { seq: state.meta.seq, kind: 'move', teamId: to.id, text: `${to.name} lo compró tras el préstamo` });
    state.put('persons', person);
    publish(state, `prestamo-compra-${person.id}-${Y}`, 'Mercado', `${to.name} se queda con ${person.name}`,
      `Ejecutó la opción de compra: le paga ${money(fee)} a ${owner.name}.`, to.id, person.id, { minor: fee < 3_000_000 });
    report.bought.push(person.id);
    return;
  }
  // Si anduvo bien y el dueño no lo necesita, se extiende un año más.
  const ownerNeeds = lineLevel(players(state, owner.id), person.role) < eloOf(person) + 10;
  const extend = useful && !ownerNeeds && st.deal?.until > Y && rng.next() < 0.45;
  if (!extend) {
    try {
      movePerson(state, person.id, owner.id, { kind: 'loanEnd', contract: { ...st.deal } });
      const back = lifeOf(state, state.persons.get(person.id));
      addMilestone(back, { seq: state.meta.seq, kind: 'loanEnd', teamId: owner.id, text: `Volvió a ${owner.name} tras el préstamo en ${to.name}` });
      state.put('persons', state.persons.get(person.id));
      report.returned.push(person.id);
      return;
    } catch (error) {
      if (!(error instanceof DomainError)) throw error; // el dueño tiene el plantel lleno: sigue a préstamo
    }
  }
  st.loan = { ...st.loan, until: Y, apps0: person.life?.apps ?? 0 };
  state.put('stints', st);
  publish(state, `prestamo-sigue-${person.id}-${Y}`, 'Mercado', `${person.name} sigue a préstamo en ${to.name}`,
    `${owner.name} se lo cede un año más.`, to.id, person.id, { minor: true });
  report.extended.push(person.id);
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
  // La figura que no renueva enoja a la hinchada (más si era querido); que el club no le renueve, también.
  if (star && team.fans) {
    const bond = bondIndex(person.life?.bonds?.[team.id] ?? 0);
    shiftFans(state, team, -(6 + Math.max(0, bond - 3) * 2), state.meta.seq,
      why.includes('decidió no renovarle') ? `No le renovaron a ${person.name}` : `${person.name} no quiere renovar`);
    if (bond >= 4) publish(state, `hinchas-enojo-${person.id}-${st.deal.until}`, 'Tribunas', `Bronca en ${team.name}: se va ${person.name}`,
      `La hinchada no entiende cómo se deja ir a una figura así. Se escucharon silbidos para la dirigencia.`, team.id, person.id, { minor: bond < 6 });
  }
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
  if (star && team.fans) shiftFans(state, team, -8, state.meta.seq, `Se fue gratis ${person.name}`);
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

export const marketPendingCount = (state) => (marketOn(state) ? pendingOffers(state).length + pendingPlayerRenewals(state).length + pendingCoachOffers(state).length : 0);
