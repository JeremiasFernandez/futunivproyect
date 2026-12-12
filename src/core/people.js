import { initialCoachElo } from './coachContracts.js';
import { assignArt } from './identityArt.js';
import { newId } from './ids.js';
import { DomainError } from './errors.js';
import { ROLES, DEFAULT_ELO, HEAD_COACH, isPlayerRole } from './constants.js';
import { personHasHistory, headCoachOf, activeStintOf, squadFull, squadSize, completeness, SQUAD_LIMIT } from './selectors.js';
import { getTeam } from './teams.js';
import { openStint, closeStint, recordTransfer } from './stints.js';
import { setEntityImage, validateImage } from './assets.js';
import { assertStaysComplete } from './locks.js';
import { lifeOf, noteJoin } from './lives.js';

function cleanName(name) {
  const n = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!n) throw new DomainError('Falta el nombre.', 'NAME_REQUIRED');
  if (n.length > 80) throw new DomainError('El nombre es demasiado largo (máximo 80 caracteres).', 'NAME_TOO_LONG');
  return n;
}

function cleanRole(role) {
  if (!ROLES[role]) throw new DomainError('Elegí un rol válido.', 'BAD_ROLE');
  return role;
}

function rejectEloEdit(input) {
  if (input && ('elo' in input || 'overall' in input || 'rating' in input)) {
    throw new DomainError('El ELO no se puede editar: evoluciona solo según el rendimiento en los partidos.', 'ELO_LOCKED');
  }
}

function rolePair(first, second) {
  const a=cleanRole(first), b=second ? cleanRole(second) : null;
  if (a===b || (isPlayerRole(a) && isPlayerRole(b)))
    throw new DomainError('Elegí dos cargos distintos y una sola posición de juego.', 'BAD_ROLE');
  return isPlayerRole(b) || (!isPlayerRole(a) && b==='dt') ? [b,a] : [a,b];
}

function cleanLabel(role, label) {
  if (!ROLES[role].allowsLabel) return null;
  const l = String(label ?? '').trim().slice(0, 60);
  return l || null;
}

function cleanDescription(d) {
  return String(d ?? '').trim().slice(0, 1000);
}

export function getPerson(state, id) {
  const p = state.persons.get(id);
  if (!p || p.archived) throw new DomainError('La persona no existe.', 'PERSON_NOT_FOUND');
  return p;
}

// Revisa la regla "un solo DT por club". Devuelve el DT actual a reemplazar (o null).
// Lanza DT_EXISTS si hay conflicto y el reemplazo no fue autorizado.
export function checkHeadCoach(state, teamId, role, personId, replaceDT) {
  if (role !== HEAD_COACH) return null;
  const current = headCoachOf(state, teamId, personId);
  if (!current) return null;
  if (!replaceDT) {
    throw new DomainError(
      `El equipo ya tiene director técnico (${current.name}). Cada club puede tener uno solo.`,
      'DT_EXISTS',
      { teamId, currentId: current.id, currentName: current.name },
    );
  }
  return current;
}

// Saca al DT actual del club (pasa a agente libre) y lo deja registrado.
export function releaseReplacedCoach(state, coach) {
  const stint = activeStintOf(state, coach.id);
  closeStint(state, stint, 'replaced');
  if(coach.secondRole){
    coach.role=coach.role==='dt'?coach.secondRole:coach.role;
    coach.secondRole=null;
    state.put('persons',coach);
    openStint(state,coach,stint.teamId,'role_change');
    return;
  }
  recordTransfer(state, { personId: coach.id, role: coach.role, fromTeamId: stint.teamId, toTeamId: null, kind: 'release' });
}

export function createPerson(state, input) {
  rejectEloEdit(input);
  const [role,secondRole] = rolePair(input.role,input.secondRole);
  const name = cleanName(input.name);
  const roleLabel = cleanLabel(role, input.roleLabel);
  const description = cleanDescription(input.description);
  validateImage(input.image);
  const team = input.teamId ? getTeam(state, input.teamId) : null;
  if (team?.soloPlayerId) throw new DomainError('Este club admite solo a su jugador único.', 'SOLO_TEAM');
  if (team && isPlayerRole(role) && squadFull(state, team.id)) throw new DomainError(`Plantel completo: ${team.name} ya tiene ${SQUAD_LIMIT} jugadores.`, 'SQUAD_FULL');
  const replaced = team ? checkHeadCoach(state, team.id, secondRole==="dt"?"dt":role, null, !!input.replaceDT) : null;

  const coachElo = (role === HEAD_COACH || secondRole==="dt") ? initialCoachElo(input.coachElo) : null;
  if (replaced) releaseReplacedCoach(state, replaced);
  const person = {
    id: newId('p_'),
    name,
    role,
    roleLabel, secondRole,
    elo: isPlayerRole(role) ? DEFAULT_ELO : null,
    ...((role === HEAD_COACH || secondRole==="dt") ? { coachElo, initialCoachElo: coachElo } : {}),
    description,
    imageId: null,
    archived: false,
    createdSeq: state.nextSeq(),
  };
  person.artSeed=assignArt(state.persons);
  setEntityImage(state, person, input.image);
  state.put('persons', person);
  if (team) {
    openStint(state, person, team.id, 'created');
    noteJoin(state, person, team.id, { fresh: true });
  } else if (isPlayerRole(role)) {
    lifeOf(state, person, { fresh: true });
    state.put('persons', person);
  }
  return person;
}

// Alta masiva de jugadores: o entran todos o no entra ninguno.
export function createPlayersBulk(state, { teamId, names, role }) {
  cleanRole(role);
  if (!isPlayerRole(role)) throw new DomainError('El alta múltiple es solo para jugadores.', 'BAD_ROLE');
  const team = getTeam(state, teamId);
  const clean = names.map((n) => String(n ?? '').trim()).filter(Boolean).map(cleanName);
  if (!clean.length) throw new DomainError('Escribí al menos un nombre.', 'NAME_REQUIRED');
  const room = SQUAD_LIMIT - squadSize(state, team.id);
  if (clean.length > room && completeness(state, team.id).complete) {
    throw new DomainError(room > 0 ? `Solo entran ${room} jugadores más: el tope es ${SQUAD_LIMIT}.` : `Plantel completo: ${team.name} ya tiene ${SQUAD_LIMIT} jugadores.`, 'SQUAD_FULL');
  }
  return clean.map((name) => createPerson(state, { name, role, teamId: team.id }));
}

export const MEMBER_COMMANDS = {
  a: 'arquero', del: 'delantero', m: 'mediocampista', d: 'defensor',
  p: 'presidente', vp: 'vicepresidente', dt: 'dt', adt: 'ayudante_dt',
  ct: 'cuerpo_tecnico', at: 'ayudante_tecnico', ag: 'aguatero', o: 'otro',
};

export function createMembersFromLines(state, { teamId, text, defaultRole }) {
  getTeam(state, teamId);
  cleanRole(defaultRole);
  const created = [];
  const errors = [];
  for (const [index, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    try {
      const command = line.startsWith('/') ? line.match(/^\/(\S*)(?:\s+([\s\S]*))?$/) : null;
      const key = command?.[1].toLowerCase();
      if (command && !Object.hasOwn(MEMBER_COMMANDS, key)) {
        throw new DomainError(`Comando /${key} desconocido. Consultá la lista de comandos.`, 'BAD_COMMAND');
      }
      const role = command ? MEMBER_COMMANDS[key] : defaultRole;
      created.push(createPerson(state, { teamId, role, name: command ? command[2] : line }));
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      errors.push({ line: index + 1, text: raw, message: error.message });
    }
  }
  return { created, errors };
}

export function updatePerson(state, id, patch) {
  rejectEloEdit(patch);
  const person = getPerson(state, id);
  const [role,secondRole] = rolePair(patch.role ?? person.role, patch.secondRole === undefined ? person.secondRole : patch.secondRole);
  const name = patch.name !== undefined ? cleanName(patch.name) : person.name;
  const roleLabel = cleanLabel(role, patch.roleLabel !== undefined ? patch.roleLabel : person.roleLabel);
  const description = patch.description !== undefined ? cleanDescription(patch.description) : person.description;
  validateImage(patch.image);

  const stint = activeStintOf(state, id);
  const roleChanged = role !== person.role || secondRole !== (person.secondRole ?? null);
  if (stint && isPlayerRole(role) && !isPlayerRole(person.role) && squadFull(state, stint.teamId)) {
    throw new DomainError(`Plantel completo: ya hay ${SQUAD_LIMIT} jugadores en el club.`, 'SQUAD_FULL');
  }
  const club=stint && state.teams.get(stint.teamId);
  if (club?.soloPlayerId===id && (!isPlayerRole(role) || name!==club.name)) throw new DomainError('El jugador único lleva el nombre del club y necesita una posición deportiva.', 'SOLO_TEAM');
  const replaced = stint && roleChanged ? checkHeadCoach(state, stint.teamId, secondRole==="dt"?"dt":role, id, !!patch.replaceDT) : null;
  if (stint && roleChanged) assertStaysComplete(state, id, { newRole: role });

  if (replaced) releaseReplacedCoach(state, replaced);
  person.name = name;
  person.role = role;
  person.secondRole=secondRole;
  if ((role === HEAD_COACH || secondRole==="dt") && person.coachElo == null) person.initialCoachElo = person.coachElo = DEFAULT_ELO;
  person.roleLabel = roleLabel;
  // El ELO se conserva aunque cambie de rol; un jugador nuevo empieza en 500.
  if (isPlayerRole(role) && person.elo == null) person.elo = DEFAULT_ELO;
  person.description = description;
  setEntityImage(state, person, patch.image);
  state.put('persons', person);

  if (stint) {
    if (roleChanged) {
      closeStint(state, stint, 'role_change');
      const next=openStint(state, person, stint.teamId, 'role_change');
      if(stint.contract && next.contract) next.contract=structuredClone(stint.contract);
      if(stint.deal) next.deal=structuredClone(stint.deal); // contrato del jugador (mercado)
    } else if (stint.roleLabel !== roleLabel) {
      stint.roleLabel = roleLabel;
      state.put('stints', stint);
    }
  }
  return person;
}

// Elimina a la persona. Si tiene transferencias registradas se archiva en lugar de borrarse.
export function removePerson(state, id) {
  const person = getPerson(state, id);
  const stint = activeStintOf(state, id);
  assertStaysComplete(state, id);
  if (stint) closeStint(state, stint, 'removed');
  if (personHasHistory(state, id)) {
    person.archived = true;
    state.put('persons', person);
    return { archived: true };
  }
  for (const s of [...state.stints.values()]) if (s.personId === id) state.remove('stints', s.id);
  setEntityImage(state, person, null);
  state.remove('persons', id);
  return { archived: false };
}
