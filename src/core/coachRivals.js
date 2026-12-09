import { historyIndex } from './statistics.js';
import { DomainError } from './errors.js';
import { isCoach } from './constants.js';

// ---------- Clásicos entre DT ----------
// Historial de cada DT contra cada DT que enfrentó, con el mismo formato que el de los clubes
// (logs, G-E-P, goles, racha, mayor goleada, finales y series). Sale del índice histórico.
// El clásico principal de un DT se elige a mano (person.coachRivalId, de a dos, como los clubes).
// Los secundarios salen solos: los dos DT que más enfrentó (3 cruces o más).

const cache = new WeakMap();
const blank = (id) => ({ id, logs: [], wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, streak: 0, last: null, biggest: null, finals: new Set(), exits: new Set() });
const coachIdOf = (m, i) => (m.coaches?.[i] ?? m.report?.sides?.[i]?.coach)?.id ?? null;

function absorb(state, map, coachId, oppId, log) {
  let pairs = map.get(coachId);
  if (!pairs) map.set(coachId, (pairs = new Map()));
  let p = pairs.get(oppId);
  if (!p) pairs.set(oppId, (p = blank(oppId)));
  p.logs.push(log);
  p.gf += log.gf; p.ga += log.ga;
  if (log.outcome === 'win') p.wins++; else if (log.outcome === 'loss') p.losses++; else p.draws++;
  p.streak = p.last === log.outcome ? p.streak + 1 : 1; p.last = log.outcome;
  const margin = Math.abs(log.gf - log.ga);
  if (margin && (!p.biggest || margin > Math.abs(p.biggest.gf - p.biggest.ga))) p.biggest = log;
  const tie = state.ties.get(log.match.tieId);
  if (tie && tie.round === log.season.structure?.rounds?.length - 1) p.finals.add(tie.id);
  if (tie?.winnerId) p.exits.add(tie.id);
}

// Map coachId → Map(rivalCoachId → historial).
export function coachDuels(state) {
  const history = historyIndex(state);
  const c = cache.get(state);
  if (c && c.built === history.built && c.rev === history.rev) return c.map;
  const map = new Map();
  for (const entry of history.matches) {
    const m = entry.match;
    const ids = [coachIdOf(m, 0), coachIdOf(m, 1)];
    if (!ids[0] || !ids[1] || ids[0] === ids[1]) continue;
    for (const log of entry.teams) {
      const i = log.teamId === m.homeId ? 0 : 1;
      absorb(state, map, ids[i], ids[1 - i], log);
    }
  }
  cache.set(state, { built: history.built, rev: history.rev, map });
  return map;
}

// Historial contra cada DT, del mejor al peor balance.
export function coachHeadToHead(state, coachId) {
  const pairs = coachDuels(state).get(coachId);
  return [...(pairs?.values() ?? [])].filter((p) => state.persons.get(p.id))
    .map((p) => ({ id: p.id, played: p.logs.length, wins: p.wins, draws: p.draws, losses: p.losses, diff: p.wins - p.losses }))
    .sort((a, b) => b.diff - a.diff || b.played - a.played || state.persons.get(a.id).name.localeCompare(state.persons.get(b.id).name, 'es'));
}

export function coachSecondaries(state, coachId) {
  const person = state.persons.get(coachId);
  const pairs = coachDuels(state).get(coachId);
  return [...(pairs?.values() ?? [])]
    .filter((p) => p.logs.length >= 3 && p.id !== person?.coachRivalId && state.persons.get(p.id) && !state.persons.get(p.id).archived)
    .sort((a, b) => b.logs.length - a.logs.length || (b.wins + b.losses) - (a.wins + a.losses) || a.id.localeCompare(b.id))
    .slice(0, 2).map((p) => p.id);
}

const coachLike = (p) => !!p && !p.archived && (isCoach(p) || !!p.coachLife);

// Clásico principal entre dos DT (de a dos: si alguno tenía otro, esa pareja se desarma). rivalId = null lo saca.
export function setCoachRival(state, id, rivalId) {
  const person = state.persons.get(id), rival = rivalId ? state.persons.get(rivalId) : null;
  if (!coachLike(person) || (rivalId !== null && (!coachLike(rival) || id === rivalId)))
    throw new DomainError('Elegí otro DT de este universo.', 'BAD_RIVAL');
  for (const p of [person, rival].filter(Boolean)) {
    const old = state.persons.get(p.coachRivalId);
    if (old?.coachRivalId === p.id) { delete old.coachRivalId; state.put('persons', old); }
    delete p.coachRivalId;
  }
  if (rival) { person.coachRivalId = rival.id; rival.coachRivalId = person.id; state.put('persons', rival); }
  state.put('persons', person);
}

// DT de cada club en una temporada: el que dirigía al terminarla (o el de hoy, si sigue en juego).
// Map teamId → personId. Los clubes sin DT no aparecen.
export function seasonCoaches(state, season) {
  const at = season.status === 'finished' ? season.finishedSeq ?? Infinity : Infinity;
  const ids = new Set(season.participantIds ?? []);
  const best = new Map();
  for (const st of state.stints.values()) {
    if (!ids.has(st.teamId) || !isCoach(st) || st.fromSeq > at || (st.toSeq != null && st.toSeq <= at)) continue;
    if (at === Infinity && st.toSeq != null) continue;
    const prev = best.get(st.teamId);
    if (!prev || st.fromSeq > prev.fromSeq) best.set(st.teamId, st);
  }
  return new Map([...best].map(([teamId, st]) => [teamId, st.personId]));
}
