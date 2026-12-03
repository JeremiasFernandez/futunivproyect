import { refreshLabelPlaces } from './labelPlaces.js';
import { canUseSuperAyudin } from './ayudin.js';
import { setPrincipal } from './rivalries.js';
import { assignArt } from './identityArt.js';
import { newId } from './ids.js';
import { DomainError } from './errors.js';
import { DEFAULT_ELO } from './constants.js';
import { activeTeams, membersOf, teamHasHistory } from './selectors.js';
import { closeStint } from './stints.js';
import { setEntityImage, validateImage } from './assets.js';
import { teamInOpenSeason } from './compQueries.js';

const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function cleanTeamName(state, name, ignoreId = null) {
  const n = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!n) throw new DomainError('El equipo necesita un nombre.', 'NAME_REQUIRED');
  if (n.length > 60) throw new DomainError('El nombre del equipo es demasiado largo (máximo 60 caracteres).', 'NAME_TOO_LONG');
  const dup = activeTeams(state).find((t) => t.id !== ignoreId && norm(t.name) === norm(n));
  if (dup) throw new DomainError(`Ya existe un equipo llamado "${dup.name}".`, 'NAME_TAKEN');
  return n;
}

function cleanLabels(state, ids = []) {
  return (state.meta.config.clubLabels ?? []).filter(l=>ids.includes(l.id)).map(l=>l.id);
}

function rejectEloEdit(input) {
  if (input && ('elo' in input || 'rating' in input)) {
    throw new DomainError('El ELO no se puede editar: cambia solo con los resultados de los partidos.', 'ELO_LOCKED');
  }
}

export function getTeam(state, id) {
  const t = state.teams.get(id);
  if (!t || t.archived) throw new DomainError('El equipo no existe.', 'TEAM_NOT_FOUND');
  return t;
}

export function createTeam(state, input) {
  rejectEloEdit(input);
  const name = cleanTeamName(state, input.name);
  validateImage(input.image);
  const team = { id: newId('t_'), name, imageId: null, elo: DEFAULT_ELO, archived: false, createdSeq: state.nextSeq() };
  team.labelIds = cleanLabels(state,input.labelIds);
  team.artSeed=assignArt(state.teams,true);
  setEntityImage(state, team, input.image);
  state.put('teams', team);
  if (team.labelIds.length) refreshLabelPlaces(state);
  return team;
}

export function updateTeam(state, id, patch) {
  rejectEloEdit(patch);
  const team = getTeam(state, id);
  const name = patch.name !== undefined ? cleanTeamName(state, patch.name, id) : team.name;
  validateImage(patch.image);
  if (patch.superAyudin === true && !canUseSuperAyudin(state, id)) {
    throw new DomainError('El club necesita cinco partidos con ayudin y estar en descenso.', 'SUPER_AYUDIN_UNAVAILABLE');
  }
  if (patch.superAyudin !== undefined) {
    team.superAyudin = patch.superAyudin === true;
    if (team.superAyudin) team.ayudin = true;
  }
  if (patch.ayudin === false) team.superAyudin = false;
  if (patch.labelIds !== undefined) team.labelIds=cleanLabels(state,patch.labelIds);
  if (patch.ayudin !== undefined) team.ayudin = patch.ayudin === true;
  if (patch.favorite !== undefined) team.favorite=!!patch.favorite;
  if (team.soloPlayerId && name!==team.name) {
    const player=state.persons.get(team.soloPlayerId);
    player.name=name;state.put('persons',player);
  }
  team.name = name;
  setEntityImage(state, team, patch.image);
  state.put('teams', team);
  if (patch.labelIds !== undefined) refreshLabelPlaces(state);
  return team;
}

// Borra el equipo. Sus miembros pasan a ser agentes libres. Si el equipo tiene historia
// (transferencias o, más adelante, partidos) se archiva en vez de borrarse.
export function removeTeam(state, id) {
  const team = getTeam(state, id);
  if (teamInOpenSeason(state, id)) {
    throw new DomainError(`${team.name} participa en una temporada sin terminar. Sacalo de la temporada antes de eliminarlo.`, 'TEAM_IN_SEASON');
  }
  if (team.principalId) setPrincipal(state,id,null);
  const members = membersOf(state, id);
  for (const person of members) {
    const stint = state.index().activeByPerson.get(person.id);
    closeStint(state, stint, 'team_removed');
  }
  if (teamHasHistory(state, id)) {
    team.labelIds=[]; team.favorite=false;
    team.archived = true;
    state.put('teams', team);
    return { archived: true, released: members.length };
  }
  for (const s of [...state.stints.values()]) if (s.teamId === id) state.remove('stints', s.id);
  setEntityImage(state, team, null);
  state.remove('teams', id);
  return { archived: false, released: members.length };
}
