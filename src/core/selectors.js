import { seasonTitles, countedTitles } from './titles.js';
import { isCoach } from './constants.js';
import { ROLES, ROLE_ORDER, GOALKEEPER, HEAD_COACH, isPlayerRole } from './constants.js';
import { computeTiers, computeRanks } from './tiers.js';
import { teamHasSeasons } from './compQueries.js';

const byName = (a, b) => a.name.localeCompare(b.name, 'es');

export function activeTeams(state) {
  return [...state.teams.values()].filter((t) => !t.archived);
}

export function activePersons(state) {
  return [...state.persons.values()].filter((p) => !p.archived);
}

export function activeStintOf(state, personId) {
  return state.index().activeByPerson.get(personId) || null;
}

export function teamOf(state, personId) {
  const st = activeStintOf(state, personId);
  return st ? state.teams.get(st.teamId) || null : null;
}

export function membersOf(state, teamId, excludePersonId = null) {
  const ids = state.index().activeByTeam.get(teamId) || [];
  return ids
    .filter((id) => id !== excludePersonId)
    .map((id) => state.persons.get(id))
    .filter(Boolean);
}

export function freeAgents(state) {
  return activePersons(state)
    .filter((p) => !p.retired && !activeStintOf(state, p.id))
    .sort(byName);
}

export function headCoachOf(state, teamId, excludePersonId = null) {
  return membersOf(state, teamId, excludePersonId).find((p) => isCoach(p)) || null;
}

// Grupos de la pestaña MIEMBROS en el orden estricto pedido. Los grupos vacíos se devuelven con members=[].
export function membersByGroup(state, teamId) {
  const members = membersOf(state, teamId);
  return ROLE_ORDER.map((roleId) => {
    const list = members.filter((p) => p.role === roleId || p.secondRole === roleId);
    if (isPlayerRole(roleId)) list.sort((a, b) => b.elo - a.elo || byName(a, b));
    else list.sort(byName);
    return { role: roleId, title: ROLES[roleId].plural, members: list };
  });
}

// Requisito mínimo: 1 arquero + 1 jugador de campo.
export function completeness(state, teamId, excludePersonId = null) {
  const players = membersOf(state, teamId, excludePersonId).filter((p) => isPlayerRole(p.role));
  const goalkeepers = players.filter((p) => p.role === GOALKEEPER).length;
  const fieldPlayers = players.length - goalkeepers;
  const missing = [];
  if (state.teams.get(teamId)?.soloPlayerId && players.length===1 && players[0].id===state.teams.get(teamId).soloPlayerId)
    return {goalkeepers,fieldPlayers,players:1,missing,complete:true};
  if (goalkeepers < 1) missing.push('un arquero');
  if (fieldPlayers < 1) missing.push('un jugador de campo');
  return { goalkeepers, fieldPlayers, players: players.length, missing, complete: missing.length === 0 };
}

// Si sacar a esta persona dejaría incompleto un equipo que hoy está completo, devuelve qué faltaría.
export function incompleteAfterLeaving(state, personId) {
  const st = activeStintOf(state, personId);
  if (!st) return null;
  if (!completeness(state, st.teamId).complete) return null;
  const after = completeness(state, st.teamId, personId);
  return after.complete ? null : { teamId: st.teamId, missing: after.missing };
}

const tierCache = new WeakMap();
function tierData(state) {
  const hit = tierCache.get(state);
  if (hit && hit.version === state.version) return hit;
  const teams = activeTeams(state);
  const data = { version: state.version, tiers: computeTiers(teams), ranks: computeRanks(teams), total: teams.length };
  tierCache.set(state, data);
  return data;
}

// El tier NO se guarda: siempre se deriva del ELO actual de todos los equipos del universo.
export function tierOf(state, teamId) {
  return tierData(state).tiers.get(teamId) || null;
}
export function rankOf(state, teamId) {
  const d = tierData(state);
  return { rank: d.ranks.get(teamId) || null, total: d.total };
}

export function stintHistory(state, personId) {
  return [...(state.index().stintsByPerson.get(personId) || [])];
}

export function transfersOfPerson(state, personId) {
  return [...state.transfers.values()].filter((t) => t.personId === personId).sort((a, b) => b.seq - a.seq);
}

export function transfersOfTeam(state, teamId) {
  return [...state.transfers.values()]
    .filter((t) => t.fromTeamId === teamId || t.toTeamId === teamId)
    .sort((a, b) => b.seq - a.seq);
}

export function allTransfers(state) {
  return [...state.transfers.values()].sort((a, b) => b.seq - a.seq);
}

// Un equipo/persona con historia no se borra del todo: se archiva para no romper los registros.
export function teamHasHistory(state, teamId) {
  if ([...state.stints.values()].some(s => s.teamId === teamId && isCoach(s))) return true;
  for (const t of state.transfers.values()) if (t.fromTeamId === teamId || t.toTeamId === teamId) return true;
  return teamHasSeasons(state, teamId); // haber jugado (o estar anotado en) una temporada es historia
}
export function personHasHistory(state, personId) {
  for (const t of state.transfers.values()) if (t.personId === personId) return true;
  const stints = state.index().stintsByPerson.get(personId) ?? [];
  if (stints.some(s => isCoach(s))) return true;
  for (const season of [...state.seasons.values()].flatMap((s) => countedTitles(state, s))) {
    if (stints.some((s) => s.teamId === season.championId && isPlayerRole(s.role)
      && s.fromSeq <= season.finishedSeq && (s.toSeq == null || s.toSeq > season.finishedSeq))) return true;
  }
  for (const m of state.matches.values()) {
    if (m.report?.sides.some((side) => side.coach?.id === personId || side.players.some((p) => p.id === personId))) return true;
  }
  return false;
}

export function summary(state) {
  const persons = activePersons(state);
  return {
    teams: activeTeams(state).length,
    members: persons.length,
    players: persons.filter((p) => isPlayerRole(p.role)).length,
    competitions: [...state.competitions.values()].filter((c) => !c.archived).length,
  };
}

export function imageOf(state, entity) {
  if (!entity || !entity.imageId) return null;
  return state.assets.get(entity.imageId)?.dataUrl || null;
}

// ---------- Tope de plantel ----------
// Un club tiene como máximo 25 jugadores (el personal y los DT no cuentan). Vale para todas las altas:
// generar jugador, juveniles, altas a mano, fichajes y movimientos automáticos.
// Excepción: un club incompleto (sin arquero o sin jugador de campo) siempre puede sumar lo que le falta.
// Un universo viejo con más de 25 no pierde a nadie: solo se bloquean las altas nuevas.
export const SQUAD_LIMIT = 25;
export const squadSize = (state, teamId) => membersOf(state, teamId).filter((p) => isPlayerRole(p.role)).length;
export function squadFull(state, teamId) {
  if (squadSize(state, teamId) < SQUAD_LIMIT) return false;
  return completeness(state, teamId).complete;
}
