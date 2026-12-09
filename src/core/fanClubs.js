import { createRng } from './prng.js';
import { isPlayerRole, isCoach } from './constants.js';
import { greatnessOf } from './greatness.js';
import { bondIndex, lastPlayedId } from './lives.js';
import { DomainError } from './errors.js';
import { membersOf } from './selectors.js';

// ---------- Club del corazón ----------
// Cada jugador y DT es hincha de un club (person.fan = { teamId, why, seq }).
// Al nacer: el club de sus inferiores, o uno al azar según el nivel de grandeza (FAN_LEVEL_ODDS).
// Más adelante, si se vuelve leyenda de un club o pasa LONG_STAY temporadas de liga ahí, se hace hincha de
// ese club y ya no cambia más. Elegido a mano, no cambia nunca.
// Un DT que dirige al club del que es hincha (o del que es leyenda) tiene más paciencia de la directiva.
// Usa su propia semilla (…|hincha): no toca el azar de los partidos.

export const FAN_LEVEL_ODDS = { 5: 0.5, 4: 0.25, 3: 0.12, 2: 0.07, 1: 0.06 };
export const LONG_STAY = 6; // temporadas de liga en el club
export const LEGEND_BOND = 7; // índice del vínculo "Leyenda"
export const FAN_PATIENCE = 3; // partidos sin ganar de más antes de echarlo
export const FAN_WHY = {
  azar: 'Lo eligió de chico',
  inferiores: 'Surgió de sus inferiores',
  tiempo: `Pasó ${LONG_STAY} temporadas en el club`,
  leyenda: 'Es leyenda del club',
  manual: 'Elegido a mano',
};
const LOCKED = new Set(['manual', 'leyenda', 'tiempo']);

export const canBeFan = (person) => !!person && !person.archived && (isPlayerRole(person.role) || isCoach(person) || !!person.life || !!person.coachLife);
export const fanClubOf = (person) => person?.fan?.teamId ?? null;

// Leyenda del club: como jugador o como DT.
export function isClubLegend(person, teamId) {
  return bondIndex(person?.life?.bonds?.[teamId] ?? 0) >= LEGEND_BOND || bondIndex(person?.coachLife?.bonds?.[teamId] ?? 0) >= LEGEND_BOND;
}
// Dirige a su club del corazón (o a uno del que es leyenda): más paciencia.
export const isDevoted = (person, teamId) => !!person && !!teamId && (fanClubOf(person) === teamId || isClubLegend(person, teamId));

function eligibleClubs(state) {
  return [...state.teams.values()].filter((t) => !t.archived && !t.soloPlayerId && !t.national);
}

function context(state) {
  const ends = new Map(); // teamId → finishedSeq de cada liga terminada
  for (const s of state.seasons.values()) {
    if (s.status !== 'finished' || s.structure?.kind !== 'league') continue;
    for (const id of s.participantIds ?? []) (ends.get(id) ?? ends.set(id, []).get(id)).push(s.finishedSeq ?? 0);
  }
  return { ends, pool: null };
}

function legendClub(state, person) {
  let best = null;
  for (const bonds of [person.life?.bonds, person.coachLife?.bonds]) {
    for (const [teamId, score] of Object.entries(bonds ?? {})) {
      if (bondIndex(score) < LEGEND_BOND || !state.teams.get(teamId) || state.teams.get(teamId).archived) continue;
      if (!best || score > best.score) best = { teamId, score };
    }
  }
  return best?.teamId ?? null;
}

// El club donde estuvo LONG_STAY temporadas de liga o más en una misma etapa (el de la etapa más larga).
function stayClub(state, person, ctx) {
  let best = null;
  for (const st of state.index().stintsByPerson.get(person.id) ?? []) {
    const team = state.teams.get(st.teamId);
    if (!team || team.archived) continue;
    const to = st.toSeq ?? Infinity;
    const n = (ctx.ends.get(st.teamId) ?? []).filter((seq) => seq > st.fromSeq && seq <= to).length;
    if (n >= LONG_STAY && (!best || n > best.n)) best = { teamId: st.teamId, n };
  }
  return best?.teamId ?? null;
}

// Sorteo por nivel de grandeza: primero el nivel (FAN_LEVEL_ODDS, entre los niveles que tienen clubes), después un club de ese nivel.
// pool: [{ id, level }]. Sin niveles todavía (universo sin historia), cualquiera por igual.
export function pickFanClub(pool, rng) {
  if (!pool.length) return null;
  if (pool.every((c) => c.level == null)) return pool[rng.int(pool.length)].id;
  const byLevel = new Map();
  for (const c of pool) { const l = c.level ?? 1; (byLevel.get(l) ?? byLevel.set(l, []).get(l)).push(c.id); }
  const levels = [...byLevel.keys()].sort((a, b) => b - a);
  const total = levels.reduce((s, l) => s + (FAN_LEVEL_ODDS[l] ?? 0), 0);
  let roll = rng.next() * total, level = levels.at(-1);
  for (const l of levels) if ((roll -= FAN_LEVEL_ODDS[l] ?? 0) < 0) { level = l; break; }
  const ids = byLevel.get(level);
  return ids[rng.int(ids.length)];
}

function randomClub(state, person, ctx) {
  ctx.pool ??= eligibleClubs(state).map((t) => ({ id: t.id, level: greatnessOf(state, t.id)?.level ?? null }));
  return pickFanClub(ctx.pool, createRng(`${state.meta.seed}|${person.id}|hincha`));
}

function setFan(state, person, teamId, why) {
  if (person.fan?.teamId === teamId && person.fan?.why === why) return false;
  person.fan = { teamId, why, seq: state.meta.seq ?? 0 };
  state.put('persons', person);
  return true;
}

// Decide (o actualiza) el club de una persona. Devuelve true si cambió algo.
export function settleFan(state, person, ctx = context(state), { onlyNew = false } = {}) {
  if (!canBeFan(person)) return false;
  const fan = person.fan;
  if (fan && (onlyNew || LOCKED.has(fan.why))) return false;
  const legend = legendClub(state, person);
  if (legend) return setFan(state, person, legend, 'leyenda');
  const stay = stayClub(state, person, ctx);
  if (stay) return setFan(state, person, stay, 'tiempo');
  if (fan) return false;
  const youth = person.life?.youth;
  if (youth && state.teams.get(youth) && !state.teams.get(youth).archived) return setFan(state, person, youth, 'inferiores');
  const pick = randomClub(state, person, ctx);
  return pick ? setFan(state, person, pick, 'azar') : false;
}

// Todos: al abrir el universo y al cerrar cada liga. Devuelve cuántos cambiaron.
export function settleFans(state) {
  const ctx = context(state);
  let n = 0;
  for (const person of state.persons.values()) if (!person.retired && settleFan(state, person, ctx)) n++;
  // Los retirados conservan lo que tenían; si nunca tuvieron, se les asigna igual (para mostrarlo en el perfil).
  for (const person of state.persons.values()) if (person.retired && !person.fan && settleFan(state, person, ctx)) n++;
  return n;
}

// Después de cada partido: los que todavía no eligieron, de los dos clubes. Al cerrar una liga, todos.
export function fanClubsAfterMatch(state, match, season) {
  if (!match.result) return;
  if (season.status === 'finished' && season.structure?.kind === 'league' && lastPlayedId(state, season) === match.id) { settleFans(state); return; }
  let ctx = null;
  for (const id of [match.homeId, match.awayId]) for (const p of membersOf(state, id)) {
    if (p.fan || !canBeFan(p)) continue;
    settleFan(state, p, ctx ??= context(state), { onlyNew: true });
  }
}

// A mano (perfil): teamId = null vuelve a dejar que lo elija solo.
export function chooseFanClub(state, personId, teamId) {
  const person = state.persons.get(personId);
  if (!canBeFan(person)) throw new DomainError('Solo los jugadores y los DT son hinchas de un club.', 'NOT_FAN');
  if (teamId) {
    const team = state.teams.get(teamId);
    if (!team || team.archived) throw new DomainError('Elegí un club activo de este universo.', 'BAD_TEAM');
    person.fan = { teamId, why: 'manual', seq: state.meta.seq ?? 0 };
    state.put('persons', person);
  } else {
    delete person.fan;
    state.put('persons', person);
    settleFan(state, person);
  }
  return person.fan ?? null;
}
