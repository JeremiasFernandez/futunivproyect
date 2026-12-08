import { GOALKEEPER, isPlayerRole } from './constants.js';
import { createRng } from './prng.js';
import { activeStintOf, membersOf } from './selectors.js';
import { movePerson } from './transfers.js';
import { gloryRanks } from './coaches.js';
import { canAfford, playerValue } from './economy.js';
import { bondIndex } from './lives.js';
import { publish } from './press.js';

// ---------- Mercado de agentes libres (jugadores) ----------
// Los clubes que compiten salen a buscar jugadores libres cuando les faltan:
// - Al empezar una temporada se abre el libro de pases: los clubes eligen por turnos, del más grande
//   al más chico. Los grandes van por los de mejor media; los chicos apuestan por los nuevos.
// - Durante la temporada, después de cada partido, un club con lugar puede sumar a alguien suelto.
// Un club incompleto (sin arquero o sin jugador de campo) siempre ficha lo que le falta.
// Se apaga con la opción "Fichajes de agentes libres" (meta.config.freeAgents = false).

export const freeAgentMarketOn = (state) => state.meta.config.freeAgents !== false;

const SQUAD_TARGET = 18; // un club deja de buscar con 18 jugadores
const GK_TARGET = 2;
const ROLE_CAP = 7; // no más de 7 de un mismo puesto de campo
const NEWCOMER_APPS = 15; // menos partidos que esto (o 21 años o menos): "nuevo"
const RETURN_WAIT = 24; // un club no vuelve a fichar enseguida al que se le acaba de ir
const DRIP_CHANCE = 0.12; // por club y por partido, durante la temporada

const isFreePlayer = (state, p) => isPlayerRole(p.role) && !p.archived && !p.retired && !activeStintOf(state, p.id);
const freePlayers = (state) => [...state.persons.values()].filter((p) => isFreePlayer(state, p));
const eligibleClub = (team) => team && !team.archived && !team.soloPlayerId && !team.national;
const isNewcomer = (p) => (p.life?.apps ?? 0) < NEWCOMER_APPS || (p.life?.age ?? 99) <= 21;

function squadOf(state, teamId) {
  const players = membersOf(state, teamId).filter((p) => isPlayerRole(p.role));
  const roles = {};
  for (const p of players) roles[p.role] = (roles[p.role] ?? 0) + 1;
  return { total: players.length, gk: roles[GOALKEEPER] ?? 0, roles };
}
const incomplete = (sq) => sq.gk < 1 || sq.total - sq.gk < 1;

// ¿El club necesita un jugador de este puesto? (urgente = sin él no puede jugar)
function need(sq, role) {
  const field = sq.total - sq.gk;
  if (role === GOALKEEPER) return sq.gk < 1 ? 'urgent' : sq.gk < GK_TARGET && sq.total < SQUAD_TARGET ? 'want' : null;
  if (field < 1) return 'urgent';
  return sq.total < SQUAD_TARGET && field < SQUAD_TARGET - GK_TARGET && (sq.roles[role] ?? 0) < ROLE_CAP ? 'want' : null;
}

// ¿Los agentes libres alcanzan para completar a estos clubes? (no cambia nada)
export function marketCanComplete(state, teamIds) {
  if (!freeAgentMarketOn(state)) return false;
  let gkNeeded = 0, fieldNeeded = 0;
  for (const id of teamIds) {
    if (!eligibleClub(state.teams.get(id))) continue;
    const sq = squadOf(state, id);
    if (sq.gk < 1) gkNeeded++;
    if (sq.total - sq.gk < 1) fieldNeeded++;
  }
  if (!gkNeeded && !fieldNeeded) return true;
  const free = freePlayers(state);
  const gks = free.filter((p) => p.role === GOALKEEPER).length;
  return gks >= gkNeeded && free.length - gks >= fieldNeeded;
}

// Puntaje de un jugador para un club (más es mejor). null = no lo quiere o el jugador no va.
function appeal(state, team, r, sq, p, quality, rng) {
  const urgency = need(sq, p.role);
  if (!urgency) return null;
  const urgent = urgency === 'urgent';
  if (!urgent) {
    const last = state.index().stintsByPerson.get(p.id)?.at(-1);
    const waiting = Math.max(0, state.meta.seq - (last?.toSeq ?? p.createdSeq ?? 0));
    if (last?.teamId === team.id && waiting < RETURN_WAIT) return null;
    if (bondIndex(p.life?.bonds?.[team.id] ?? 0) <= 1 && p.life?.bonds?.[team.id] !== undefined) return null; // ahí lo odian
    // "Es poco club para mí": las figuras esperan a un grande, salvo que lleven mucho sin club.
    if (quality > 0.85 && r > 0.7 && waiting < RETURN_WAIT * 2) return null;
    if (!canAfford(state, team, playerValue(state, p, { team: null }) * 0.1)) return null;
  }
  let score = quality * (0.3 + 1.7 * (1 - r)); // los grandes pagan por la media
  if (isNewcomer(p)) score += 0.9 * r; // los chicos apuestan por los nuevos
  if (urgent) score += 10; // lo que falta para poder jugar va primero
  else if (p.role === GOALKEEPER ? sq.gk < 1 : (sq.roles[p.role] ?? 0) < 3) score += 0.4; // puesto flaco
  return score + rng.next() * 0.35;
}

function pickFor(state, team, r, sq, pool, qualityOf, rng) {
  let best = null;
  for (const p of pool) {
    const score = appeal(state, team, r, sq, p, qualityOf(p), rng);
    if (score != null && (!best || score > best.score)) best = { p, score };
  }
  return best?.p ?? null;
}

function sign(state, team, p, sq) {
  movePerson(state, p.id, team.id);
  sq.total++;
  sq.roles[p.role] = (sq.roles[p.role] ?? 0) + 1;
  if (p.role === GOALKEEPER) sq.gk++;
}

function qualityScale(pool) {
  const elos = pool.map((p) => p.elo ?? 500).sort((a, b) => a - b);
  const pos = new Map(); // los empatados comparten el lugar del medio (todos iguales = 0.5)
  const span = Math.max(1, elos.length - 1);
  for (const e of new Set(elos)) pos.set(e, (elos.indexOf(e) + elos.lastIndexOf(e)) / 2 / span);
  if (elos.length === 1) pos.set(elos[0], 0.5);
  return (p) => pos.get(p.elo ?? 500) ?? 0.5;
}

// Libro de pases al empezar una temporada: los clubes eligen por turnos, del más grande al más chico.
// Devuelve la lista de fichajes [{ personId, teamId }].
export function freeAgentWindow(state, teamIds, key = state.meta.seq) {
  if (!freeAgentMarketOn(state)) return [];
  let pool = freePlayers(state);
  if (!pool.length) return [];
  const qualityOf = qualityScale(pool);
  const ranks = gloryRanks(state), rank = (id) => ranks.get(id) ?? 1;
  const clubs = [...new Set(teamIds)].map((id) => state.teams.get(id)).filter(eligibleClub)
    .sort((a, b) => rank(a.id) - rank(b.id))
    .map((team) => ({ team, r: rank(team.id), sq: squadOf(state, team.id) }));
  const rng = createRng(`${state.meta.seed}|libres|${key}`);
  const signed = [];
  const take = (club, p) => {
    sign(state, club.team, p, club.sq);
    pool = pool.filter((x) => x.id !== p.id);
    signed.push({ personId: p.id, teamId: club.team.id });
  };
  // Primero los que no pueden jugar: cada uno se asegura arquero y jugador de campo.
  for (const club of clubs) {
    while (pool.length && incomplete(club.sq)) {
      const p = pickFor(state, club.team, club.r, club.sq, pool, qualityOf, rng);
      if (!p) break;
      take(club, p);
    }
  }
  // Después, rondas de a un fichaje por club hasta que nadie quiera a nadie más.
  let moved = true;
  while (moved && pool.length) {
    moved = false;
    for (const club of clubs) {
      if (!pool.length) break;
      const p = pickFor(state, club.team, club.r, club.sq, pool, qualityOf, rng);
      if (p) { take(club, p); moved = true; }
    }
  }
  if (signed.length) windowNews(state, signed, key);
  return signed;
}

function windowNews(state, signed, key) {
  const best = signed.map((s) => ({ ...s, p: state.persons.get(s.personId) }))
    .sort((a, b) => (b.p.elo ?? 500) - (a.p.elo ?? 500)).slice(0, 3)
    .map((s) => `${s.p.name} (${state.teams.get(s.teamId).name})`);
  const n = signed.length;
  publish(state, `mercado-libres-${key}`, 'Mercado', n === 1 ? 'Un agente libre consiguió club' : `${n} agentes libres consiguieron club`,
    `Se movió el libro de pases antes de la temporada. ${best.length > 1 ? 'Los fichajes más destacados' : 'El fichaje más destacado'}: ${best.join(', ')}.`,
    signed.length === 1 ? signed[0].teamId : null, signed.length === 1 ? signed[0].personId : null);
}

// Durante la temporada: después de cada partido, cada club puede sumar a un libre.
export function freeAgentsAfterMatch(state, match) {
  if (!freeAgentMarketOn(state)) return [];
  let pool = null, qualityOf = null, ranks = null;
  const signed = [];
  for (const id of [match.homeId, match.awayId]) {
    const team = state.teams.get(id);
    if (!eligibleClub(team)) continue;
    const sq = squadOf(state, id);
    const rng = createRng(`${state.meta.seed}|libre|${match.id}|${id}`);
    if (!incomplete(sq) && (sq.total >= SQUAD_TARGET || rng.next() >= DRIP_CHANCE)) continue;
    if (!pool) {
      pool = freePlayers(state);
      if (!pool.length) return signed;
      qualityOf = qualityScale(pool);
      ranks = gloryRanks(state);
    }
    const p = pickFor(state, team, ranks.get(id) ?? 1, sq, pool, qualityOf, rng);
    if (!p) continue;
    sign(state, team, p, sq);
    pool = pool.filter((x) => x.id !== p.id);
    signed.push({ personId: p.id, teamId: id });
    publish(state, `libre-${p.id}-${match.id}`, 'Mercado', `${team.name} ficha a ${p.name}`,
      `${p.name} estaba sin club y se suma a ${team.name} como agente libre.`, id, p.id, { minor: true });
  }
  return signed;
}
