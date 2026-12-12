import { isPlayerRole } from './constants.js';
import { prestigeOf, playerMedia, relativeMedia, supporters } from './prestige.js';
import { membersOf, teamOf } from './selectors.js';
import { fansOf, fanLevelIndex, shiftFans } from './fans.js';
import { seasonTitles, countedTitles } from './titles.js';
import { lastPlayedId } from './lives.js';
import { publish } from './press.js';
import { hasDna, presidentStyle } from './clubTraits.js';
import { importanceOf, titleImportance } from './importance.js';
import { headCoachOf, activeStintOf } from './selectors.js';
import { reputationOf, coachSalary } from './coachReputation.js';

// ---------- Economía de los clubes ----------
// La plata es un termómetro: nunca toca los partidos. Sirve para el mercado (los pases tienen precio
// y un club fundido no puede fichar) y para mirar cómo está cada institución.
// Todo en dólares. Se guarda en team.economy = { money, totals, notes, since }.

export const economyEnabled = (state) => state.meta.config.economy !== false;

// Cuánto deja cada hincha por partido (cuota, camiseta, merchandising) según el humor de la tribuna.
export const FAN_SPEND = [2, 5, 9, 13, 18, 22, 25]; // crisis → extasiada
const TICKET = 15; // precio de la entrada
export const WAGE_RATE = 0.10; // los sueldos de los jugadores en una temporada son ~10% del valor del plantel (el DT cobra aparte)
const MATCHES_PER_SEASON = 38;
const START_SHARE = 0.3; // caja inicial: 30% del valor del plantel…
const START_PER_FAN = 20; // …más 20 dólares por hincha

export const CATEGORIES = {
  tickets: 'Entradas', fans: 'Socios y merchandising', sponsors: 'Sponsors', prizes: 'Premios',
  sales: 'Ventas de jugadores', events: 'Otros', wages: 'Sueldos', coach: 'Sueldo del DT', debts: 'Deudas y juicios', purchases: 'Compras de jugadores', stadium: 'Estadio',
};
export const INCOME = ['tickets', 'fans', 'sponsors', 'prizes', 'sales', 'events'];
export const EXPENSES = ['wages', 'coach', 'debts', 'purchases', 'stadium'];

const round = (n) => Math.round(n) || 0;
function sig2(n) {
  if (n <= 0) return 0;
  const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / p) * p;
}

// ---------- Valor de los jugadores ----------
function ageFactor(age) {
  if (age == null) return 1;
  if (age <= 21) return 1.35;
  if (age <= 24) return 1.2;
  if (age <= 28) return 1;
  if (age <= 30) return 0.85;
  if (age <= 32) return 0.65;
  if (age <= 34) return 0.45;
  return 0.25;
}

// team: el club del jugador (si se sabe, ahorra búsquedas). prestige: idem.
export function playerValue(state, player, { team, prestige = prestigeOf(state) } = {}) {
  if (!player || player.retired || !isPlayerRole(player.role)) return 0;
  const club = team === undefined ? teamOf(state, player.id) : team;
  const solo = !!club && club.soloPlayerId === player.id;
  const media = solo ? playerMedia(player.elo ?? 500, prestige, true) : relativeMedia(state, player.elo, prestige);
  let value = 50_000 * Math.exp(0.065 * media);
  const life = player.life;
  if (!solo) value *= ageFactor(life?.age);
  const traits = life?.traits ?? [];
  if (traits.includes('botinero') && (life?.goals ?? 0) >= 10) value *= 1.1;
  if (traits.includes('vendeHumo')) value *= 1.15;
  if (traits.includes('calenton')) value *= 0.9;
  if (traits.includes('facha')) value *= 1.15;
  const injury = life?.injury;
  if (injury?.remaining > 0) value *= injury.severity === 'grave' ? 0.7 : injury.severity === 'media' ? 0.85 : 1;
  return sig2(value);
}

export function squadValue(state, teamId, prestige = prestigeOf(state)) {
  const team = state.teams.get(teamId);
  let total = 0;
  for (const p of membersOf(state, teamId)) total += playerValue(state, p, { team, prestige });
  return total;
}

export function mostValuable(state, teamId, limit = 5) {
  const team = state.teams.get(teamId);
  const prestige = prestigeOf(state);
  return membersOf(state, teamId).filter((p) => isPlayerRole(p.role))
    .map((p) => ({ person: p, value: playerValue(state, p, { team, prestige }) }))
    .sort((a, b) => b.value - a.value).slice(0, limit);
}

// ---------- Caja del club ----------
function blankTotals() {
  return Object.fromEntries(Object.keys(CATEGORIES).map((k) => [k, 0]));
}

// Devuelve la economía del club. Si el club todavía no tiene, calcula la caja inicial sin tocar nada.
export function economyOf(state, team, squad) {
  if (team.economy) return team.economy;
  const value = squad ?? squadValue(state, team.id);
  return {
    money: sig2(value * START_SHARE + supporters(state, team) * START_PER_FAN),
    totals: blankTotals(), season: blankTotals(), notes: [], since: state.meta.seq ?? 0,
  };
}
// Igual, pero la deja guardada en el club (quien la usa llama a state.put).
function ensureEconomy(state, team, squad) {
  return team.economy ?? (team.economy = economyOf(state, team, squad));
}

export const wageBill = (squad) => squad * WAGE_RATE;

// Sueldos que paga el club por año: la suma de los contratos de su plantel (V0.25). El que todavía no tiene
// contrato guardado cobra lo justo para su valor, como antes (el 10 % de lo que vale).
export function squadWages(state, teamId, prestige = prestigeOf(state)) {
  const team = state.teams.get(teamId);
  let total = 0;
  for (const p of membersOf(state, teamId)) {
    if (!isPlayerRole(p.role) || p.retired) continue;
    const salary = activeStintOf(state, p.id)?.deal?.salary;
    total += salary ?? playerValue(state, p, { team, prestige }) * WAGE_RATE;
  }
  return total;
}

export const ECONOMY_LEVELS = [
  { id: 'inhibido', label: 'Inhibido', emoji: '⛔', text: 'Deuda enorme: no puede fichar a nadie.' },
  { id: 'deuda', label: 'En deuda', emoji: '📉', text: 'Debe plata. La hinchada empieza a preocuparse.' },
  { id: 'ajustado', label: 'Ajustado', emoji: '🪙', text: 'Llega a fin de mes, pero sin margen.' },
  { id: 'saneado', label: 'Saneado', emoji: '💰', text: 'Las cuentas están en orden.' },
  { id: 'millonario', label: 'Millonario', emoji: '🤑', text: 'Le sobra la plata.' },
];

export function economyLevelIndex(money, squad) {
  const bill = Math.max(1, wageBill(squad));
  if (money < -bill) return 0;
  if (money < 0) return 1;
  if (money < bill) return 2;
  if (money < bill * 4) return 3;
  return 4;
}
export function economyLevel(state, team, squad = squadValue(state, team.id)) {
  return ECONOMY_LEVELS[economyLevelIndex(economyOf(state, team, squad).money, squad)];
}

// Sueldo por temporada del DT actual (el del contrato; los contratos viejos cobran según su reputación).
export function coachSalaryOf(state, teamId) {
  const coach = headCoachOf(state, teamId);
  if (!coach || coach.role !== 'dt') return 0;
  const stint = activeStintOf(state, coach.id);
  return stint?.contract?.salary ?? coachSalary(reputationOf(state, coach));
}

function book(eco, category, amount) {
  eco.money += amount;
  const sign = EXPENSES.includes(category) ? -1 : 1;
  eco.totals[category] = (eco.totals[category] ?? 0) + sign * amount;
  eco.season ??= blankTotals();
  eco.season[category] = (eco.season[category] ?? 0) + sign * amount;
}

function note(eco, seq, text, amount) {
  eco.notes = [{ seq, text, amount: round(amount) }, ...(eco.notes ?? [])].slice(0, 14);
}

// ---------- Después de cada partido ----------
export function economyAfterMatch(state, match, season) {
  if (!economyEnabled(state) || !match.result) return;
  const prestige = prestigeOf(state);
  const seq = match.playedSeq ?? state.meta.seq;
  const sides = [match.homeId, match.awayId].map((id) => state.teams.get(id)).filter((t) => t && !t.archived && !t.soloPlayerId);
  const values = new Map(sides.map((t) => [t.id, squadValue(state, t.id, prestige)]));
  const attendance = match.result.attendance ?? match.report?.attendance ?? 0;
  for (const team of sides) {
    const squad = values.get(team.id);
    const eco = ensureEconomy(state, team, squad);
    const before = economyLevelIndex(eco.money, squad);
    const fanIdx = team.fans ? fanLevelIndex(fansOf(team).mood) : 3;
    const fans = supporters(state, team);
    const style = presidentStyle(team);
    book(eco, 'fans', fans * FAN_SPEND[fanIdx] / 2 * (hasDna(team, 'barrio') ? 1.15 : 1));
    const home = team.id === match.homeId;
    if (match.neutral) book(eco, 'tickets', attendance * TICKET / 2);
    else if (home) book(eco, 'tickets', attendance * TICKET);
    const strength = Math.max(0.2, (team.elo ?? 500) / 500);
    const sponsors = 12_000 * strength ** 3 * (0.6 + 0.4 * (prestige - 1) / 99) * (1 + fans / 40_000) * style.sponsors;
    book(eco, 'sponsors', sponsors);
    // Mecenas (poder): un empresario pone el doble de sponsors durante un tiempo.
    if (team.patron?.matches > 0) {
      book(eco, 'sponsors', sponsors * team.patron.mult);
      if (--team.patron.matches <= 0) { note(eco, seq, `Se fue el mecenas ${team.patron.name}`, 0); delete team.patron; }
    }
    book(eco, 'wages', -squadWages(state, team.id, prestige) * style.wages / MATCHES_PER_SEASON);
    const salary = coachSalaryOf(state, team.id);
    if (salary) book(eco, 'coach', -salary / MATCHES_PER_SEASON);
    eco.money = round(eco.money);
    // Deudas: la tribuna se preocupa (poquito).
    const idx = economyLevelIndex(eco.money, squad);
    if (idx <= 1 && team.fans) shiftFans(state, team, idx === 0 ? -0.6 : -0.25, seq, null);
    if (idx !== before && (idx === 0 || before === 0)) {
      const level = ECONOMY_LEVELS[idx];
      note(eco, seq, idx === 0 ? 'Inhibido por deudas' : `Salió de la inhibición: ${level.label}`, 0);
      publish(state, `economia-${team.id}-${level.id}-${seq}`, 'Economía',
        idx === 0 ? `${team.name}, inhibido por deudas` : `${team.name} levantó la inhibición`,
        idx === 0 ? `Las cuentas de ${team.name} no dan más: no podrá incorporar jugadores hasta ordenarse.`
          : `${team.name} acomodó sus números y vuelve a poder fichar.`,
        team.id, null, { minor: true });
    }
    state.put('teams', team);
  }
  // Premios por títulos definidos en este partido: un pedacito del valor de todos los participantes.
  for (const title of countedTitles(state, season)) {
    if (!title.championId) continue;
    if (title.awardMatchId ? title.awardMatchId !== match.id : lastPlayedId(state, season) !== match.id) continue;
    const champion = state.teams.get(title.championId);
    if (!champion || champion.soloPlayerId) continue;
    const pot = (season.participantIds ?? []).reduce((sum, id) => sum + (values.get(id) ?? squadValue(state, id, prestige)), 0);
    const prize = sig2(pot * 0.01 * titleImportance(state, title).prize);
    const eco = ensureEconomy(state, champion);
    book(eco, 'prizes', prize);
    note(eco, title.finishedSeq ?? seq, `Premio por ${title.third ? 'el tercer puesto de' : 'ganar'} ${state.competitions.get(title.competitionId)?.name ?? 'la copa'}`, prize);
    state.put('teams', champion);
  }
  // Cierre de liga: se guarda el balance de la temporada y se arranca uno nuevo.
  if (season.status === 'finished' && season.structure?.kind === 'league' && lastPlayedId(state, season) === match.id) {
    for (const id of season.participantIds ?? []) {
      const team = state.teams.get(id);
      if (!team?.economy) continue;
      team.economy.last = { seasonId: season.id, label: season.label, totals: team.economy.season ?? blankTotals(), money: team.economy.money };
      team.economy.season = blankTotals();
      state.put('teams', team);
    }
  }
}

// ---------- Mercado ----------
// Se puede pagar el pase si después de pagarlo no queda más endeudado que medio año de sueldos.
export function canAfford(state, team, fee) {
  if (!economyEnabled(state)) return true;
  const squad = squadValue(state, team.id);
  const eco = economyOf(state, team, squad);
  if (economyLevelIndex(eco.money, squad) === 0) return false;
  return eco.money - fee >= -wageBill(squad) * presidentStyle(team).risk;
}

// Cobra y paga un pase. Devuelve el precio (0 si no hubo plata de por medio).
export function settleTransfer(state, person, fromTeamId, toTeamId, agreedFee = null) {
  if (!economyEnabled(state) || !fromTeamId || !toTeamId || !isPlayerRole(person.role)) return 0;
  const seller = state.teams.get(fromTeamId);
  const buyer = state.teams.get(toTeamId);
  if (!seller || !buyer || seller.soloPlayerId || buyer.soloPlayerId) return 0;
  const fee = agreedFee != null ? Math.round(agreedFee) : sig2(playerValue(state, person, { team: seller }) * (hasDna(seller, 'exportador') ? 1.1 : 1) * presidentStyle(seller).sale);
  if (!fee) return 0;
  const record = [...state.transfers.values()].reduce((max, x) => Math.max(max, x.fee ?? 0), 0);
  if (fee > record && record > 0) publish(state, `venta-record-${person.id}-${state.meta.seq}`, 'Mercado', `Venta récord: ${person.name} a ${buyer.name}`,
    `${buyer.name} pagó ${money(fee)} a ${seller.name} por ${person.name}. Es el pase más caro de la historia del universo.`, buyer.id, person.id,
    { minor: fee < record * 1.5 }); // un récord apenas mayor no es noticia
  const seq = state.meta.seq ?? 0;
  const sellerEco = ensureEconomy(state, seller);
  const buyerEco = ensureEconomy(state, buyer);
  book(sellerEco, 'sales', fee);
  note(sellerEco, seq, `Venta de ${person.name} a ${buyer.name}`, fee);
  book(buyerEco, 'purchases', -fee);
  note(buyerEco, seq, `Compra de ${person.name} a ${seller.name}`, -fee);
  state.put('teams', seller);
  state.put('teams', buyer);
  return fee;
}

// Movimiento suelto de plata (estadio, eventos del club). Crea la caja si hace falta y guarda.
export function bookClub(state, team, category, amount, text, seq = state.meta.seq ?? 0) {
  if (!economyEnabled(state) || team.soloPlayerId) return 0;
  const eco = ensureEconomy(state, team);
  book(eco, category, amount);
  eco.money = round(eco.money);
  if (text) note(eco, seq, text, amount);
  state.put('teams', team);
  return amount;
}

// ---------- Rankings ----------
export function marketRankings(state, limit = 10) {
  const prestige = prestigeOf(state);
  const teams = [...state.teams.values()].filter((t) => !t.archived && !t.soloPlayerId);
  const clubs = teams.map((t) => {
    const squad = squadValue(state, t.id, prestige);
    return { team: t, squad, money: economyOf(state, t, squad).money };
  });
  const players = [];
  for (const t of state.teams.values()) {
    if (t.archived) continue;
    for (const p of membersOf(state, t.id)) if (isPlayerRole(p.role)) players.push({ person: p, team: t, value: playerValue(state, p, { team: t, prestige }) });
  }
  const sales = [...state.transfers.values()].filter((x) => x.fee > 0).sort((a, b) => b.fee - a.fee).slice(0, limit);
  return {
    richest: [...clubs].sort((a, b) => b.money - a.money).slice(0, limit),
    poorest: [...clubs].sort((a, b) => a.money - b.money).slice(0, limit),
    squads: [...clubs].sort((a, b) => b.squad - a.squad).slice(0, limit),
    players: players.sort((a, b) => b.value - a.value).slice(0, limit),
    sales,
  };
}

// ---------- Formato ----------
// $ 2,5 M · $ 850 mil · $ 1.200
export function money(n) {
  const sign = n < 0 ? '−' : '';
  const v = Math.abs(n);
  const fmt = (x, d) => x.toLocaleString('es-AR', { maximumFractionDigits: d, minimumFractionDigits: 0 });
  if (v >= 1e9) return `${sign}$ ${fmt(v / 1e9, v >= 1e10 ? 1 : 2)} mil M`;
  if (v >= 1e6) return `${sign}$ ${fmt(v / 1e6, v >= 1e8 ? 0 : 1)} M`;
  if (v >= 1e3) return `${sign}$ ${fmt(Math.round(v / 1e3), 0)} mil`;
  return `${sign}$ ${fmt(Math.round(v), 0)}`;
}
