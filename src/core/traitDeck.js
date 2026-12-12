import { DomainError } from './errors.js';
import { isPlayerRole, isCoach } from './constants.js';
import { TRAITS, TRAIT_CLASHES, lifeOf } from './lives.js';
import { COACH_TRAITS, COACH_TRAIT_CLASHES, coachLifeOf } from './coachLife.js';
import { powersEnabled, recordPower } from './powers.js';
import { PRESIDENT_TRAITS, presidentTraitsOf, migratePresident, clubLifeEnabled } from './clubTraits.js';
import { CHOSEN, chosenHolder, claimChosen } from './traitRarity.js';

// ---------- Rasgos desbloqueables (rascas y cuadrilla) ----------
// Todos los rasgos arrancan bloqueados. Para desbloquear uno hay que encontrar a alguien que lo tenga y
// "rascar" la tarjeta tapada de su perfil: el rasgo entra a la cuadrilla. Desde la cuadrilla se le puede
// regalar a cualquier jugador o DT, gratis, hasta GIFT_SLOTS rasgos regalados por persona.
//
// Un rasgo regalado hace exactamente lo mismo que uno de nacimiento: se agrega a life.traits (o
// coachLife.traits) y queda anotado en life.gifted para mostrarlo distinto y poder sacarlo.
// No hay tiradas nuevas: nada de esto usa azar.
//
// Se guarda en state.meta.traitDeck = { unlocked: { [clave]: { seq, personId, n } }, count }.
// Un universo viejo no tiene traitDeck: arranca con la cuadrilla vacía.

export const GIFT_SLOTS = 2;

// Catálogo único: las claves que comparten jugadores y DT (leal, ambicioso…) son una sola figurita.
// Los rasgos raros futuros se suman acá con rare: true y se desbloquean igual, rascando.
export function traitCatalog() {
  const out = {};
  for (const [key, def] of Object.entries(TRAITS)) out[key] = { key, ...def, player: true, coach: false };
  for (const [key, def] of Object.entries(COACH_TRAITS)) {
    if (out[key]) out[key].coach = true;
    else out[key] = { key, ...def, player: false, coach: true };
  }
  // Rasgos de presidente: van al mismo álbum. Se rascan en la ficha del club y se regalan a clubes.
  for (const [key, def] of Object.entries(PRESIDENT_TRAITS)) out[key] = { key, ...def, player: false, coach: false, president: true };
  return out;
}

export function deckOf(state) {
  const deck = state.meta.traitDeck;
  return { unlocked: deck?.unlocked ?? {}, count: deck?.count ?? 0 };
}
export const isUnlocked = (state, key) => !!deckOf(state).unlocked[key];

function writeDeck(state, deck) {
  state.meta.traitDeck = { unlocked: { ...deck.unlocked }, count: deck.count };
  state.touchMeta();
}

// Solo jugadores y DT tienen rasgos (no presidentes, utileros, etc.).
export const hasTraits = (person) => !!person && (isPlayerRole(person.role) || isCoach(person));
// Un jugador (aunque además sea DT) usa los rasgos de jugador; un DT puro, los de DT. Igual que su perfil.
export const traitFamily = (person) => (isPlayerRole(person.role) ? 'player' : 'coach');
const defsFor = (person) => (traitFamily(person) === 'coach' ? COACH_TRAITS : TRAITS);
const clashesFor = (person) => (traitFamily(person) === 'coach' ? COACH_TRAIT_CLASHES : TRAIT_CLASHES);

// La vida que corresponde a la persona (DT o jugador). La crea si falta, como hace el resto del juego.
export function personLife(state, person) {
  return traitFamily(person) === 'coach' ? coachLifeOf(state, person) : lifeOf(state, person);
}

export function birthTraitsOf(life) {
  const gifted = life.gifted ?? [];
  return life.traits.filter((k) => !gifted.includes(k));
}
export const giftedTraitsOf = (life) => (life.gifted ?? []).filter((k) => life.traits.includes(k));

// Rasgos de esta persona que todavía no están en la cuadrilla: son las tarjetas que se pueden rascar.
// Solo cuentan los de nacimiento (uno regalado ya estaba desbloqueado).
export function scratchableTraits(state, person) {
  if (!hasTraits(person) || person.archived || !powersEnabled(state)) return [];
  const life = personLife(state, person);
  return birthTraitsOf(life).filter((k) => !isUnlocked(state, k));
}

export function scratchTrait(state, personId, key) {
  if (!powersEnabled(state)) throw new DomainError('Los poderes están desactivados en Configuración.', 'POWERS_OFF');
  const person = state.persons.get(personId);
  if (!hasTraits(person)) throw new DomainError('No se encontró a esa persona.', 'NOT_FOUND');
  const life = personLife(state, person);
  if (!birthTraitsOf(life).includes(key)) throw new DomainError(`${person.name} no tiene ese rasgo.`, 'NO_TRAIT');
  const deck = deckOf(state);
  if (deck.unlocked[key]) return { key, already: true };
  const n = deck.count + 1;
  writeDeck(state, { unlocked: { ...deck.unlocked, [key]: { seq: state.meta.seq, personId, n } }, count: n });
  return { key, already: false };
}

// Por qué no se le puede regalar este rasgo a esta persona (null si se puede).
export function giftProblem(state, person, key) {
  if (!hasTraits(person)) return 'Solo los jugadores y los DT tienen rasgos.';
  const defs = defsFor(person);
  if (!defs[key]) return traitFamily(person) === 'coach' ? 'Ese rasgo es solo para jugadores.' : 'Ese rasgo es solo para DT.';
  if (!isUnlocked(state, key)) return 'Ese rasgo todavía está bloqueado: rascalo en alguien que lo tenga.';
  const life = personLife(state, person);
  if (life.traits.includes(key)) return `${person.name} ya tiene ese rasgo.`;
  const chosen = key === CHOSEN && chosenHolder(state);
  if (chosen && chosen.id !== person.id) return `Ya hay un elegido en el universo: ${chosen.name}. Puede haber uno solo.`;
  if (giftedTraitsOf(life).length >= GIFT_SLOTS) return `${person.name} ya tiene ${GIFT_SLOTS} rasgos regalados. Sacale uno para hacer lugar.`;
  const clash = clashesFor(person).find(([a, b]) => (a === key && life.traits.includes(b)) || (b === key && life.traits.includes(a)));
  if (clash) return `Choca con ${defs[clash[0] === key ? clash[1] : clash[0]].label}, que ya tiene.`;
  return null;
}

export function giftTrait(state, personId, key) {
  if (!powersEnabled(state)) throw new DomainError('Los poderes están desactivados en Configuración.', 'POWERS_OFF');
  const person = state.persons.get(personId);
  if (!hasTraits(person) || person.archived) throw new DomainError('No se encontró a esa persona.', 'NOT_FOUND');
  const problem = giftProblem(state, person, key);
  if (problem) throw new DomainError(problem, 'BAD_GIFT');
  const life = personLife(state, person);
  life.traits = [...life.traits, key];
  life.gifted = [...giftedTraitsOf(life), key];
  if (key === 'cometa') life.comet = 3; // el cometa regalado arranca sus tres temporadas
  if (key === CHOSEN) claimChosen(state, person.id);
  state.put('persons', person);
  const def = defsFor(person)[key];
  return recordPower(state, { target: { type: 'person', id: person.id }, power: 'gift', emoji: def.emoji, kind: 'mixed', label: 'Regalar rasgo', text: `Le diste el rasgo ${def.label}` });
}

export function removeGiftedTrait(state, personId, key) {
  if (!powersEnabled(state)) throw new DomainError('Los poderes están desactivados en Configuración.', 'POWERS_OFF');
  const person = state.persons.get(personId);
  if (!hasTraits(person)) throw new DomainError('No se encontró a esa persona.', 'NOT_FOUND');
  const life = personLife(state, person);
  if (!giftedTraitsOf(life).includes(key)) throw new DomainError('Solo se pueden sacar los rasgos regalados.', 'NOT_GIFTED');
  life.traits = life.traits.filter((k) => k !== key);
  life.gifted = giftedTraitsOf(life).filter((k) => k !== key);
  if (!life.gifted.length) delete life.gifted;
  state.put('persons', person);
  const def = defsFor(person)[key];
  return recordPower(state, { target: { type: 'person', id: person.id }, power: 'ungift', emoji: def.emoji, kind: 'mixed', label: 'Sacar rasgo', text: `Le sacaste el rasgo ${def.label}` });
}

// ---------- Rasgos de presidente ----------
// Mismo sistema: los de "nacimiento" del presidente se rascan en la ficha del club; los de la cuadrilla
// se le regalan (hasta GIFT_SLOTS) y se le sacan. Viven en club.president.traits (+ .gifted).

function presidentFor(state, teamId) {
  const team = state.teams.get(teamId);
  const pres = team?.club?.president;
  if (!team || team.archived || !pres) throw new DomainError('Ese club todavía no tiene presidente.', 'NO_PRESIDENT');
  migratePresident(pres);
  pres.traits ??= [];
  return { team, pres };
}
const presidentGifted = (pres) => (pres.gifted ?? []).filter((k) => pres.traits.includes(k));

export function scratchablePresidentTraits(state, team) {
  const pres = team?.club?.president;
  if (!pres || team.archived || !powersEnabled(state) || !clubLifeEnabled(state)) return [];
  const gifted = pres.gifted ?? [];
  return presidentTraitsOf(pres).filter((k) => !gifted.includes(k) && !isUnlocked(state, k));
}

export function scratchPresidentTrait(state, teamId, key) {
  if (!powersEnabled(state)) throw new DomainError('Los poderes están desactivados en Configuración.', 'POWERS_OFF');
  const { team, pres } = presidentFor(state, teamId);
  if (!presidentTraitsOf(pres).includes(key) || presidentGifted(pres).includes(key)) throw new DomainError(`${pres.name} no tiene ese rasgo.`, 'NO_TRAIT');
  const deck = deckOf(state);
  if (deck.unlocked[key]) return { key, already: true };
  const n = deck.count + 1;
  writeDeck(state, { unlocked: { ...deck.unlocked, [key]: { seq: state.meta.seq, teamId: team.id, name: pres.name, n } }, count: n });
  return { key, already: false };
}

export function presidentGiftProblem(state, team, key) {
  const pres = team?.club?.president;
  if (!pres) return 'Ese club todavía no tiene presidente.';
  if (!Object.hasOwn(PRESIDENT_TRAITS, key)) return 'Ese rasgo no es de presidente.';
  if (!isUnlocked(state, key)) return 'Ese rasgo todavía está bloqueado: rascalo en un presidente que lo tenga.';
  const traits = migratePresident({ ...pres }).traits ?? [];
  if (traits.includes(key)) return `${pres.name} ya tiene ese rasgo.`;
  if ((pres.gifted ?? []).filter((k) => traits.includes(k)).length >= GIFT_SLOTS) return `${pres.name} ya tiene ${GIFT_SLOTS} rasgos regalados. Sacale uno para hacer lugar.`;
  return null;
}

export function giftPresidentTrait(state, teamId, key) {
  if (!powersEnabled(state)) throw new DomainError('Los poderes están desactivados en Configuración.', 'POWERS_OFF');
  const { team, pres } = presidentFor(state, teamId);
  const problem = presidentGiftProblem(state, team, key);
  if (problem) throw new DomainError(problem, 'BAD_GIFT');
  pres.traits = [...pres.traits, key];
  pres.gifted = [...presidentGifted(pres), key];
  state.put('teams', team);
  const def = PRESIDENT_TRAITS[key];
  return recordPower(state, { target: { type: 'team', id: team.id }, power: 'gift', emoji: def.emoji, kind: 'mixed', label: 'Regalar rasgo', text: `Le diste a ${pres.name} el rasgo ${def.label}` });
}

export function removePresidentTrait(state, teamId, key) {
  if (!powersEnabled(state)) throw new DomainError('Los poderes están desactivados en Configuración.', 'POWERS_OFF');
  const { team, pres } = presidentFor(state, teamId);
  if (!presidentGifted(pres).includes(key)) throw new DomainError('Solo se pueden sacar los rasgos regalados.', 'NOT_GIFTED');
  pres.traits = pres.traits.filter((k) => k !== key);
  pres.gifted = presidentGifted(pres).filter((k) => k !== key);
  if (!pres.gifted.length) delete pres.gifted;
  state.put('teams', team);
  const def = PRESIDENT_TRAITS[key];
  return recordPower(state, { target: { type: 'team', id: team.id }, power: 'ungift', emoji: def.emoji, kind: 'mixed', label: 'Sacar rasgo', text: `Le sacaste a ${pres.name} el rasgo ${def.label}` });
}
