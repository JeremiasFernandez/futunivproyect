import { GOALKEEPER, isPlayerRole } from './constants.js';
import { createRng } from './prng.js';
import { rivalryType } from './rivalries.js';
import { membersOf, headCoachOf, activeStintOf, completeness, squadFull, SQUAD_LIMIT } from './selectors.js';
import { DomainError } from './errors.js';
import { publish } from './press.js';
import { movePerson } from './transfers.js';
import { lifeOf, bondIndex, isEternal, shiftMood, addMilestone, lastPlayedId, retireNow } from './lives.js';
import { createPerson } from './people.js';
import { canAfford, playerValue } from './economy.js';
import { hasDna, clubLifeEnabled, hasPresidentTrait } from './clubTraits.js';
import { coachTrait } from './coachLife.js';
import { adjustElo } from './elo.js';

// ---------- Decisiones de los jugadores ----------
// Después de cada partido, un jugador puede pelearse con su DT o querer irse del club.
// La facilidad para irse y quién decide (el usuario o el jugador) se configuran por universo.

export const DEPARTURE_RATES = { off: 'Desactivado', low: 'Baja', normal: 'Normal', high: 'Alta' };
export const DEPARTURE_MODES = { ask: 'Te piden permiso', auto: 'Se van solos' };
const RATE = { off: 0, low: 0.012, normal: 0.03, high: 0.07 };
const MIN_SQUAD_AFTER = 6;
const COOLDOWN = 12; // partidos sin volver a pedir después de una decisión

// Los universos creados antes de esta función no tienen la opción: se toman como desactivada.
export const departureRate = (state) => state.meta.config.departures ?? 'off';
export const departureMode = (state) => state.meta.config.departureMode ?? 'ask';

const has = (life, k) => life.traits.includes(k);
const teamAverage = (players) => (players.length ? players.reduce((s, p) => s + (p.elo ?? 500), 0) / players.length : 500);

// Cuánto quiere irse (0 = nada). Devuelve el valor y el motivo principal.
export function departureWish(state, person, life, team, squad = membersOf(state, team.id)) {
  const mates = squad.filter((p) => p.id !== person.id && isPlayerRole(p.role));
  const level = bondIndex(life.bonds[team.id] ?? 0);
  const reasons = [];
  let wish = 0;
  if (life.mood < 30) { wish += (30 - life.mood) / 30; reasons.push([wish, 'Está bajoneado y quiere cambiar de aire']); }
  if (level <= 1) { wish += 0.8; reasons.push([0.8, `La hinchada de ${team.name} no lo quiere`]); }
  else if (level === 2) wish += 0.15;
  if (life.bench >= 4) { const w = has(life, 'ambicioso') ? 0.6 : 0.3; wish += w; reasons.push([w, `Lleva ${life.bench} partidos sin jugar`]); }
  if (has(life, 'ambicioso') && (person.elo ?? 500) > teamAverage(mates) + 60) { wish += 0.5; reasons.push([0.5, `Siente que ${team.name} le queda chico`]); }
  if (life.feud) { wish += 0.6; reasons.push([0.6, 'No se habla con el DT']); }
  if (life.debt > 0) { wish += 0.7; reasons.push([0.7, 'Tiene deudas y busca un contrato mejor']); }
  if (has(life, 'leal')) wish *= 0.4;
  if (has(life, 'mercenario')) wish *= 1.5;
  if (has(life, 'trotamundos')) { wish = wish * 1.8 + 0.3; reasons.push([0.3, 'Tiene ganas de conocer otro club']); }
  if (level >= 5) wish *= 0.3;
  reasons.sort((a, b) => b[0] - a[0]);
  return { wish, reason: reasons[0]?.[1] ?? 'Quiere probar suerte en otro lado' };
}

// Elige adónde quiere ir. null = quedar libre.
export function pickDestination(state, person, life, fromTeam, rng) {
  let best = null;
  // Hijo pródigo: si puede, vuelve a su primer club.
  const home = has(life, 'hijoProdigo') ? (state.index().stintsByPerson.get(person.id) ?? []).find((s) => isPlayerRole(s.role))?.teamId : null;
  const fee = playerValue(state, person, { team: fromTeam });
  for (const team of state.teams.values()) {
    if (team.archived || team.soloPlayerId || team.id === fromTeam.id || squadFull(state, team.id)) continue;
    const bond = life.bonds[team.id];
    if (bond !== undefined && bondIndex(bond) <= 1) continue; // donde lo odian no vuelve
    if (rivalryType(state, fromTeam.id, team.id) && !has(life, 'mercenario')) continue;
    if (!canAfford(state, team, fee)) continue; // no le alcanza la plata (o está inhibido)
    const squad = membersOf(state, team.id).filter((p) => isPlayerRole(p.role));
    const sameRole = squad.filter((p) => p.role === person.role).length;
    let score = rng.next() * 0.6;
    if (has(life, 'ambicioso') || has(life, 'mercenario')) score += ((team.elo ?? 500) - (fromTeam.elo ?? 500)) / 60;
    else score += ((team.elo ?? 500) - (fromTeam.elo ?? 500)) / 200;
    if (bond !== undefined && bondIndex(bond) >= 4) score += has(life, 'leal') ? 3 : 2; // vuelve a casa
    if (home === team.id) score += 20;
    if (sameRole < (person.role === GOALKEEPER ? 2 : 4)) score += 0.6; // ahí lo necesitan
    if (squad.length >= 26) score -= 1.5;
    if (!best || score > best.score) best = { team, score };
  }
  return best && best.score > -1 ? best.team : null;
}

// Poder "susurro": pide irse ya (o se va, si el juego decide solo). Devuelve el destino o null.
export function forceDeparture(state, person, reason, seq = state.meta.seq) {
  const stint = activeStintOf(state, person.id);
  const team = stint && state.teams.get(stint.teamId);
  if (!team || team.soloPlayerId) throw new DomainError(`${person.name} no está en un club del que se pueda ir.`, 'NO_TEAM');
  if (!canLeave(state, person, team.id)) throw new DomainError(`${team.name} se quedaría sin plantel completo: no lo dejan irse.`, 'CANT_LEAVE');
  const life = lifeOf(state, person);
  const to = pickDestination(state, person, life, team, createRng(`${state.meta.seed}|${person.id}|susurro|${seq}`));
  if (departureMode(state) === 'auto') { leave(state, person, life, team, to, reason, seq); return { left: true, to }; }
  life.request = { seq, fromTeamId: team.id, toTeamId: to?.id ?? null, reason };
  addMilestone(life, { seq, kind: 'request', teamId: team.id, text: `Pidió irse de ${team.name}${to ? ` para jugar en ${to.name}` : ''}` });
  state.put('persons', person);
  return { left: false, to };
}

function canLeave(state, person, teamId) {
  if (isEternal(state, person) || person.retired) return false;
  if (activeStintOf(state, person.id)?.loan) return false; // a préstamo: no puede irse a un tercer club
  const after = completeness(state, teamId, person.id);
  return after.complete && after.players >= MIN_SQUAD_AFTER;
}

function feudCheck(state, person, life, team, coach, rng, seq, rate) {
  if (life.feud && life.feud.coachId !== coach?.id) { life.feud = null; return true; } // cambió el DT: borrón y cuenta nueva
  if (!coach || life.feud) return false;
  let chance = 0;
  if (has(life, 'calenton')) chance += 0.5;
  if (life.bench >= 3) chance += has(life, 'ambicioso') ? 0.8 : 0.3;
  if (life.mood < 25) chance += 0.4;
  if (has(life, 'lider')) chance *= 0.5;
  if (rng.next() >= chance * rate) return false;
  life.feud = { coachId: coach.id, seq };
  shiftMood(life, -10, seq, `Se peleó con el DT ${coach.name}`);
  addMilestone(life, { seq, kind: 'feud', teamId: team.id, text: `Se peleó con el DT ${coach.name}` });
  publish(state, `vida-${person.id}-${coach.id}-pelea`, 'Vestuario', `Escándalo en ${team.name}`,
    `${person.name} y el DT ${coach.name} tuvieron un fuerte cruce. En el club ya no se hablan.`, team.id, person.id, { minor: true });
  return true;
}

function leave(state, person, life, from, to, reason, seq) {
  movePerson(state, person.id, to?.id ?? null);
  const fresh = state.persons.get(person.id).life;
  if (fresh.debt) fresh.debt = 0; // el contrato nuevo le paga las deudas
  const text = to ? `Decidió irse de ${from.name} a ${to.name}` : `Decidió dejar ${from.name} y quedó libre`;
  // Al moverse queda anotado "Dejó X y llegó a Y": se reemplaza por la versión de decisión propia.
  if (fresh.milestones[0]?.kind === 'move') fresh.milestones[0] = { ...fresh.milestones[0], kind: 'left', text };
  else addMilestone(fresh, { seq, kind: 'left', teamId: from.id, text });
  shiftMood(fresh, 10, seq, to ? `Se fue a ${to.name}` : `Dejó ${from.name}`);
  fresh.cooldown = COOLDOWN;
  state.put('persons', state.persons.get(person.id));
  publish(state, `vida-${person.id}-${from.id}-salida-${seq}`, 'Mercado', to ? `${person.name} se va de ${from.name}` : `${person.name} deja ${from.name}`,
    `${reason}. ${to ? `Su nuevo club es ${to.name}.` : 'Por ahora queda como agente libre.'}`, to?.id ?? from.id, person.id, { minor: 'fav' });
}

// Se llama después de cada partido, con los jugadores de los dos clubes.
export function decisionsAfterMatch(state, match) {
  const level = departureRate(state);
  const rate = RATE[level] ?? 0;
  if (!rate) return;
  const seq = match.playedSeq ?? 0;
  const teams = [match.homeId, match.awayId].map((id) => state.teams.get(id)).filter((t) => t && !t.soloPlayerId);
  const queue = [];
  // Planteles y DT se leen antes de cualquier cambio: cada cambio invalida los índices.
  const rosters = teams.map((team) => ({ team, squad: membersOf(state, team.id), coach: headCoachOf(state, team.id) }));
  for (const { team, squad, coach } of rosters) {
    for (const person of squad) {
      if (!isPlayerRole(person.role)) continue;
      const life = lifeOf(state, person);
      const rng = createRng(`${state.meta.seed}|${person.id}|${match.id}|decide`);
      let changed = feudCheck(state, person, life, team, coach, rng, seq, rate * 1.2);
      if (life.cooldown > 0) { life.cooldown--; changed = true; }
      if (changed) state.put('persons', person);
      if (life.cooldown > 0) continue;
      const { wish, reason } = departureWish(state, person, life, team, squad);
      if (life.request) {
        // Si las cosas mejoraron, retira el pedido solo.
        if (wish < 0.1 && seq - life.request.seq > 5 && life.request.fromTeamId === team.id) {
          life.request = null;
          addMilestone(life, { seq, kind: 'stay', teamId: team.id, text: `Retiró su pedido: se queda en ${team.name}` });
          state.put('persons', person);
        }
        continue;
      }
      if (wish <= 0 || rng.next() >= wish * rate) continue;
      queue.push({ person, life, team, reason, rng });
    }
  }
  for (const { person, life, team, reason, rng } of queue) {
    if (activeStintOf(state, person.id)?.teamId !== team.id || !canLeave(state, person, team.id)) continue;
    const to = pickDestination(state, person, life, team, rng);
    if (departureMode(state) === 'auto') {
      leave(state, person, life, team, to, reason, seq);
    } else {
      life.request = { seq, fromTeamId: team.id, toTeamId: to?.id ?? null, reason };
      addMilestone(life, { seq, kind: 'request', teamId: team.id, text: `Pidió irse de ${team.name}${to ? ` para jugar en ${to.name}` : ''}` });
      state.put('persons', person);
      publish(state, `vida-${person.id}-pedido-${seq}`, 'Mercado', `${person.name} pide irse de ${team.name}`,
        `${reason}. ${to ? `Su idea es jugar en ${to.name}.` : 'Quiere quedar libre.'}`, team.id, person.id, { minor: 'fav' });
    }
  }
}

export function pendingRequests(state) {
  return [...state.persons.values()].filter((p) => !p.archived && p.life?.request)
    .sort((a, b) => b.life.request.seq - a.life.request.seq);
}

// El usuario responde un pedido de salida.
export function answerRequest(state, personId, accept) {
  const person = state.persons.get(personId);
  const life = person?.life;
  const request = life?.request;
  if (!request) throw new DomainError('Ese pedido ya no está vigente.', 'NO_REQUEST');
  const from = state.teams.get(request.fromTeamId);
  if (activeStintOf(state, personId)?.teamId !== request.fromTeamId || !from) {
    life.request = null;
    state.put('persons', person);
    throw new DomainError('El jugador ya no está en ese club. El pedido quedó sin efecto.', 'NO_REQUEST');
  }
  const seq = state.meta.seq;
  if (accept) {
    let to = request.toTeamId && state.teams.get(request.toTeamId);
    if (!to || to.archived || to.soloPlayerId) to = null;
    life.request = null;
    leave(state, person, life, from, to, request.reason, seq);
    return { moved: true, toTeamId: to?.id ?? null };
  }
  life.request = null;
  life.cooldown = COOLDOWN;
  shiftMood(life, life.traits.includes('ambicioso') || life.traits.includes('calenton') ? -16 : -10, seq, 'Le negaron la salida');
  addMilestone(life, { seq, kind: 'denied', teamId: from.id, text: `${from.name} le negó la salida` });
  state.put('persons', person);
  return { moved: false };
}

// ---------- Juveniles ----------
// Al terminar cada liga, cada club participante tiene una chance de subir un juvenil de 17 o 18 años
// (en promedio, uno cada dos temporadas). Solo funciona con las salidas activadas: sin salidas
// los planteles no se vacían y no hace falta renovarlos.
const YOUTH_CHANCE = 0.5;
const MAX_SQUAD = SQUAD_LIMIT; // mismo tope que todas las altas (antes 30)
const FIRST_NAMES = ['Thiago', 'Bautista', 'Benjamín', 'Mateo', 'Valentín', 'Santino', 'Joaquín', 'Lautaro', 'Tomás', 'Bruno', 'Felipe', 'Ian', 'Lisandro', 'Gael', 'Facundo', 'Nicolás', 'Agustín', 'Franco', 'Ramiro', 'Máximo', 'Lucas', 'Juan Cruz', 'Ignacio', 'Santiago', 'Dante', 'Ciro', 'Bastián', 'Alejo', 'Enzo', 'Gonzalo', 'Kevin', 'Brian', 'Jonathan', 'Ezequiel', 'Matías', 'Tiziano', 'Simón', 'Elías', 'Julián', 'Lorenzo', 'Benicio', 'Thiago Nahuel', 'Claudio', 'Leandro', 'Emiliano', 'Rodrigo', 'Gastón', 'Axel', 'Iván', 'Nahuel'];
const SURNAMES = ['González', 'Rodríguez', 'Gómez', 'Fernández', 'López', 'Díaz', 'Martínez', 'Pérez', 'Romero', 'Sánchez', 'Álvarez', 'Torres', 'Ruiz', 'Ramírez', 'Flores', 'Benítez', 'Acosta', 'Medina', 'Herrera', 'Suárez', 'Aguirre', 'Giménez', 'Gutiérrez', 'Pereyra', 'Rojas', 'Molina', 'Castro', 'Ortiz', 'Silva', 'Núñez', 'Luna', 'Juárez', 'Cabrera', 'Ríos', 'Ferreyra', 'Godoy', 'Morales', 'Domínguez', 'Moreno', 'Peralta', 'Vega', 'Carrizo', 'Quiroga', 'Castillo', 'Ledesma', 'Muñoz', 'Ojeda', 'Ponce', 'Vera', 'Vázquez', 'Villalba', 'Cardozo', 'Navarro', 'Ramos', 'Arias', 'Coronel', 'Córdoba', 'Figueroa', 'Correa', 'Cáceres', 'Paz', 'Mansilla', 'Sosa', 'Maldonado', 'Ibáñez', 'Barrios', 'Toledo', 'Funes', 'Bustos', 'Lescano'];
const ROLE_NEED = [['arquero', 2], ['defensor', 5], ['mediocampista', 5], ['delantero', 4]];

export const youthEnabled = (state) => departureRate(state) !== 'off';

function youthRole(squad, rng) {
  const gaps = ROLE_NEED.map(([role, ideal]) => [role, ideal - squad.filter((p) => p.role === role).length]);
  const best = Math.max(...gaps.map(([, gap]) => gap));
  if (best > 0) return rng.shuffle(gaps.filter(([, gap]) => gap === best))[0][0];
  const roll = rng.next();
  return roll < 0.08 ? 'arquero' : roll < 0.38 ? 'defensor' : roll < 0.7 ? 'mediocampista' : 'delantero';
}

export function youthName(state, rng) {
  const taken = new Set([...state.persons.values()].map((p) => p.name));
  for (let i = 0; i < 20; i++) {
    const name = `${FIRST_NAMES[rng.int(FIRST_NAMES.length)]} ${SURNAMES[rng.int(SURNAMES.length)]}`;
    if (!taken.has(name)) return name;
  }
  return `${FIRST_NAMES[rng.int(FIRST_NAMES.length)]} ${SURNAMES[rng.int(SURNAMES.length)]} ${SURNAMES[rng.int(SURNAMES.length)]}`;
}

// ---------- Generar jugador (botón de la ficha del club) ----------
// Un toque, un jugador. Sin arquero, el primero es arquero; después, el puesto que más falte respecto del ideal
// (ROLE_NEED: 2 arqueros, 5 defensores, 5 mediocampistas, 4 delanteros); con todo cubierto, el puesto con menos
// jugadores. Los empates se resuelven en el orden de ROLE_NEED, sin azar.
// El nombre sale de youthName con una semilla propia (seed|club|generar|contador): reproducible y sin tocar
// el azar de los partidos. El jugador se crea con createPerson, igual que un alta a mano.
export function nextGeneratedRole(squad) {
  const count = (role) => squad.filter((p) => p.role === role).length;
  if (count(GOALKEEPER) === 0) return GOALKEEPER;
  const gaps = ROLE_NEED.map(([role, ideal]) => [role, ideal - count(role)]);
  const best = Math.max(...gaps.map(([, gap]) => gap));
  if (best > 0) return gaps.find(([, gap]) => gap === best)[0];
  const fewest = Math.min(...ROLE_NEED.map(([role]) => count(role)));
  return ROLE_NEED.find(([role]) => count(role) === fewest)[0];
}

export function canGeneratePlayer(state, team) {
  if (!team || team.archived || team.soloPlayerId) return false;
  return !squadFull(state, team.id);
}

export function generatePlayerForTeam(state, teamId) {
  const team = state.teams.get(teamId);
  if (!team || team.archived) throw new DomainError('No se encontró el club.', 'NOT_FOUND');
  if (team.soloPlayerId) throw new DomainError('Este club admite solo a su jugador único.', 'SOLO_TEAM');
  if (squadFull(state, team.id)) throw new DomainError(`Plantel completo: ${SQUAD_LIMIT} jugadores.`, 'SQUAD_FULL');
  const squad = membersOf(state, team.id).filter((p) => isPlayerRole(p.role));
  const role = nextGeneratedRole(squad);
  const n = (team.generated ?? 0) + 1;
  const rng = createRng(`${state.meta.seed}|${team.id}|generar|${n}`);
  const person = createPerson(state, { name: youthName(state, rng), role, teamId: team.id });
  team.generated = n;
  state.put('teams', team);
  return person;
}

// Sube un juvenil al primer equipo. Devuelve la persona creada. Con role, sube uno de ese puesto.
export function promoteYouth(state, team, rng, seq = state.meta.seq, forcedRole = null) {
  const squad = membersOf(state, team.id).filter((p) => isPlayerRole(p.role));
  const role = forcedRole ?? youthRole(squad, rng);
  const person = createPerson(state, { name: youthName(state, rng), role, teamId: team.id,
    description: `Surgió de las inferiores de ${team.name}.` });
  const life = lifeOf(state, person, { fresh: true });
  life.age = 17 + rng.int(2);
  life.youth = team.id;
  life.bonds[team.id] = Math.max(life.bonds[team.id] ?? 0, 25);
  // Descubridor (DT): el pibe sube con mucho más nivel.
  if (coachTrait(state, headCoachOf(state, team.id), 'descubridor')) adjustElo(state, 'player', person.id, 80);
  addMilestone(life, { seq, kind: 'youth', teamId: team.id, text: `Subió a primera desde las inferiores de ${team.name}, a los ${life.age} años` });
  state.put('persons', person);
  publish(state, `vida-${person.id}-juvenil`, 'Inferiores', `${team.name} sube a un pibe de las inferiores`,
    `${person.name} tiene ${life.age} años y se suma al plantel profesional de ${team.name}.`, team.id, person.id, { minor: true });
  return person;
}

// Al cerrar una liga: los que ya decidieron retirarse pero son el único arquero (o el único jugador de campo)
// de su club no quedan atrapados. El club sube un juvenil de las inferiores para ese puesto y el veterano se va.
export function replaceRetiring(state, match, season) {
  if (state.meta.config.retirement !== true || season.status !== 'finished' || season.structure?.kind !== 'league') return [];
  if (lastPlayedId(state, season) !== match.id) return [];
  const retired = [];
  for (const person of [...state.persons.values()]) {
    if (!person.life?.retirePending || person.retired || person.archived || !isPlayerRole(person.role) || isEternal(state, person)) continue;
    const st = activeStintOf(state, person.id);
    const gap = st && !completeness(state, st.teamId, person.id).complete
      ? { team: state.teams.get(st.teamId), keeper: completeness(state, st.teamId, person.id).goalkeepers < 1 } : null;
    // Primero se retira y después sube el reemplazo: así un club con 25 no queda bloqueado por el tope.
    retireNow(state, person, person.life);
    if (gap) {
      const rng = createRng(`${state.meta.seed}|${person.id}|reemplazo|${person.life.age}`);
      promoteYouth(state, gap.team, rng, match.playedSeq ?? state.meta.seq, gap.keeper ? GOALKEEPER : person.role);
    }
    retired.push(person);
  }
  return retired;
}

// Se llama después de cada partido: actúa solo cuando ese partido cerró una liga.
export function youthAfterMatch(state, match, season) {
  if (!youthEnabled(state) || season.status !== 'finished' || season.structure?.kind !== 'league') return [];
  if (lastPlayedId(state, season) !== match.id) return [];
  const promoted = [];
  for (const teamId of season.participantIds) {
    const team = state.teams.get(teamId);
    if (!team || team.archived || team.soloPlayerId) continue;
    const rng = createRng(`${state.meta.seed}|${team.id}|${season.id}|juvenil`);
    const formador = coachTrait(state, headCoachOf(state, team.id), 'formador');
    const visionario = clubLifeEnabled(state) && hasPresidentTrait(team, 'visionario');
    if (rng.next() >= YOUTH_CHANCE * (clubLifeEnabled(state) && hasDna(team, 'cantera') ? 1.6 : 1) * (formador ? 1.5 : 1) * (visionario ? 1.5 : 1)) continue;
    if (membersOf(state, team.id).filter((p) => isPlayerRole(p.role)).length >= MAX_SQUAD) continue;
    promoted.push(promoteYouth(state, team, rng, match.playedSeq ?? state.meta.seq));
  }
  return promoted;
}
