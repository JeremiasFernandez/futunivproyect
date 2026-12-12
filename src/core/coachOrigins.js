import { isCoach, isPlayerRole } from './constants.js';
import { createRng } from './prng.js';
import { createPerson } from './people.js';
import { youthName } from './decisions.js';
import { lifeOf, bondIndex, lastPlayedId } from './lives.js';
import { coachLifeOf, coachMilestone, COACH_TRAITS } from './coachLife.js';
import { PHILOSOPHIES } from './coachStyle.js';
import { activeStintOf } from './selectors.js';
import { openStint, closeStint, recordTransfer } from './stints.js';
import { publish } from './press.js';

// ---------- De dónde salen los DT ----------
// 1. Jugadores que se retiran: algunos (más los líderes, los ídolos y los de muchos partidos) se vuelven DT.
// 2. Interinos: cuando echan a un DT, agarra el equipo un ídolo retirado del club o el ayudante de campo.
//    Después de 5 partidos la directiva decide: si sumó bien lo confirma; si no, vuelve a su lugar.
// 3. Si el mercado se queda sin DT libres para las vacantes, aparecen DT nuevos.
//    Con la opción "DTs nuevos" en "Nunca", el juego no inventa a nadie: solo están los que cargaste y los ex jugadores.

export const COACH_CREATION = { needed: 'Solo si faltan', never: 'Nunca' };
export const coachCreation = (state) => (state.meta.config.coachCreation === 'never' ? 'never' : 'needed');
// "Ex jugadores como DT": con No, ningún retirado se vuelve DT (ni al retirarse ni como interino ídolo).
export const exPlayerCoaches = (state) => state.meta.config.exPlayerCoaches !== false;
// Los DT que cargó el usuario (ni inventados por el juego ni ex jugadores) tienen prioridad en el mercado.
export const userCoach = (person) => !person.generatedCoach && !person.playerRole;

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const INTERIM_MATCHES = 5;
const INTERIM_PPG = 1.5;
// Rasgos de jugador que tienen su par de DT.
const TRAIT_MAP = { lider: 'motivador', leal: 'leal', mercenario: 'mercenario', ambicioso: 'ambicioso', hijoDelClub: 'hijoDelClub', calenton: 'sanguineo', muneco: 'copero' };
const CLASHES = [['leal', 'mercenario'], ['leal', 'ambicioso'], ['hijoDelClub', 'mercenario'], ['paciente', 'sanguineo']];
// La filosofía se parece a cómo jugaba: [filosofía, peso].
const BY_ROLE = {
  delantero: [['bonito', 0.35], ['presion', 0.2], ['contragolpe', 0.15]],
  mediocampista: [['tikitaka', 0.35], ['pragmatico', 0.2], ['presion', 0.1]],
  defensor: [['cerrojo', 0.3], ['sacapuntos', 0.25], ['ganar', 0.15]],
  arquero: [['cerrojo', 0.3], ['sacapuntos', 0.3]],
};

function pickPhilosophy(rng, role) {
  let roll = rng.next();
  for (const [key, w] of BY_ROLE[role] ?? []) { if ((roll -= w) < 0) return key; }
  const keys = Object.keys(PHILOSOPHIES);
  return keys[rng.int(keys.length)];
}

// Un ex jugador retirado pasa a ser DT. Su reputación inicial sale de su carrera.
export function becomeCoach(state, person, { teamId = null, interim = false, seq = state.meta.seq } = {}) {
  const life = lifeOf(state, person);
  const rng = createRng(`${state.meta.seed}|${person.id}|nuevo-dt`);
  const idol = Object.values(life.bonds ?? {}).some((b) => bondIndex(b) >= 6);
  const playedRole = person.role;
  person.playerRole = playedRole;
  person.role = 'dt';
  person.retired = false;
  person.coachElo = person.initialCoachElo = 470 + rng.int(61);
  person.coachRep = Math.round(clamp(650 + Math.min(600, (life.apps ?? 0) * 0.8) + (life.titles ?? 0) * 35 + (idol ? 200 : 0)
    + (life.traits.includes('lider') ? 100 : 0) + (rng.next() - 0.5) * 300, 400, 1900));
  const coach = coachLifeOf(state, person);
  coach.age = Math.max(coach.age, life.age ?? 36);
  // Rasgos: los que tenía de jugador y tienen par de DT, completados con los de nacimiento.
  const traits = [];
  for (const k of [...life.traits.map((t) => TRAIT_MAP[t]).filter(Boolean), ...coach.traits]) {
    if (traits.length >= 2 || traits.includes(k) || !COACH_TRAITS[k]) continue;
    if (CLASHES.some(([a, b]) => (a === k && traits.includes(b)) || (b === k && traits.includes(a)))) continue;
    traits.push(k);
  }
  // El rasgo especial de DT (si le salió en la tirada de rareza) no se pierde.
  for (const k of coach.traits) if (COACH_TRAITS[k]?.tier && !traits.includes(k)) traits.push(k);
  coach.traits = traits;
  coach.philosophy = pickPhilosophy(rng, playedRole);
  // Las hinchadas que lo querían como jugador le dan crédito como DT (la mitad del cariño).
  for (const [id, score] of Object.entries(life.bonds ?? {})) if (score >= 40 && coach.bonds[id] === undefined) coach.bonds[id] = Math.round(score / 2);
  coach.milestones.unshift({ seq, kind: 'debut', text: 'Colgó los botines y empezó su carrera de DT' });
  state.put('persons', person);
  if (teamId) {
    const stint = openStint(state, person, teamId, 'signing');
    recordTransfer(state, { personId: person.id, role: 'dt', fromTeamId: null, toTeamId: teamId, kind: 'signing' });
    if (interim) makeInterim(state, stint, seq);
  } else {
    publish(state, `dt-nuevo-${person.id}`, 'Banquillos', `${person.name} se pone el buzo de DT`,
      `Después de retirarse, ${person.name} arranca su carrera como entrenador. Su filosofía: ${PHILOSOPHIES[coach.philosophy].label}.`, null, person.id, { minor: !idol });
  }
  return person;
}

// Un DT nuevo, sin pasado (ayudantes de campo y técnicos de ascenso que llegan al mercado).
export function newCoach(state, rng, { teamId = null } = {}) {
  const person = createPerson(state, { name: youthName(state, rng), role: 'dt', teamId, coachElo: 460 + rng.int(61) });
  person.coachRep = 450 + rng.int(351);
  person.generatedCoach = true;
  const life = coachLifeOf(state, person);
  life.age = 32 + rng.int(16);
  state.put('persons', person);
  return person;
}

function makeInterim(state, stint, seq) {
  const c = stint.contract;
  c.interim = { since: seq, played: 0, pts: 0 };
  c.duration = 1; c.remaining = 1; c.confidence = 55;
  state.put('stints', stint);
  const person = state.persons.get(stint.personId), club = state.teams.get(stint.teamId);
  coachMilestone(state, person, { seq, kind: 'interim', teamId: club.id, text: `Asumió como DT interino de ${club.name}` });
  publish(state, `interino-${stint.id}`, 'Banquillos', `${person.name}, interino en ${club.name}`,
    `Tras la salida del DT, ${person.name} se hace cargo del equipo por ${INTERIM_MATCHES} partidos. Si le va bien, puede quedarse.`, club.id, person.id, { minor: 'fav' });
}

// Después de un despido o una renuncia: un ídolo retirado del club (si hay y acepta) o el ayudante.
export function appointInterim(state, teamId, seq, { force = false } = {}) {
  const team = state.teams.get(teamId);
  if (!team || team.archived || team.soloPlayerId || activeCoachOf(state, teamId)) return null;
  const rng = createRng(`${state.meta.seed}|interino|${teamId}|${seq}`);
  const idols = !exPlayerCoaches(state) ? [] : [...state.persons.values()].filter((p) => p.retired && !p.archived && isPlayerRole(p.role) && p.life
    && bondIndex(p.life.bonds?.[teamId] ?? 0) >= 6 && (p.life.age ?? 99) <= 62);
  if (idols.length && rng.next() < 0.5) {
    const idol = idols.sort((a, b) => (b.life.bonds[teamId] ?? 0) - (a.life.bonds[teamId] ?? 0))[0];
    becomeCoach(state, idol, { teamId, interim: true, seq });
    return idol;
  }
  // El ayudante inventado es el último recurso: solo si no queda ningún DT libre y el universo deja crear DT.
  // force: ya se probó con todos los libres y a este club no le sirve ninguno (por plata, por ejemplo).
  if (coachCreation(state) === 'never' || (!force && freeCoaches(state).length)) return null;
  const person = newCoach(state, rng);
  const stint = openStint(state, person, teamId, 'signing');
  recordTransfer(state, { personId: person.id, role: 'dt', fromTeamId: null, toTeamId: teamId, kind: 'signing' });
  coachMilestone(state, person, { seq, kind: 'debut', text: `Era ayudante de campo en ${team.name}` });
  makeInterim(state, stint, seq);
  stint.contract.interim.assistant = true;
  return person;
}

export function freeCoaches(state) {
  return [...state.persons.values()].filter((p) => isCoach(p) && !p.archived && !p.retired && !activeStintOf(state, p.id));
}

function activeCoachOf(state, teamId) {
  for (const s of state.stints.values()) if (s.teamId === teamId && s.toSeq == null && isCoach(s)) return s;
  return null;
}

// Cuenta un partido del interino. Devuelve 'confirmed', 'out' o null (sigue a prueba).
export function interimMatch(state, stint, margin, seq) {
  const c = stint.contract, it = c.interim;
  it.played++;
  it.pts += margin > 0 ? 3 : margin === 0 ? 1 : 0;
  state.put('stints', stint);
  if (it.played < INTERIM_MATCHES) return null;
  const person = state.persons.get(stint.personId), club = state.teams.get(stint.teamId);
  const ppg = it.pts / it.played;
  if (ppg >= INTERIM_PPG) {
    const d = 1 + createRng(`${state.meta.seed}|confirmado|${stint.id}`).int(2);
    c.interim = null; c.confirmed = seq; c.duration = d; c.remaining = d; c.confidence = 65;
    state.put('stints', stint);
    person.coachRep = (person.coachRep ?? 800) + 60;
    coachMilestone(state, person, { seq, kind: 'renewal', teamId: club.id, text: `Lo confirmaron como DT de ${club.name} (${it.pts} puntos en ${it.played} partidos)` });
    publish(state, `confirmado-${stint.id}`, 'Banquillos', `${club.name} confirma a ${person.name}`,
      `El interino se ganó el puesto: sumó ${it.pts} de ${it.played * 3} puntos y firma por ${d} ${d === 1 ? 'temporada' : 'temporadas'}.`, club.id, person.id, { minor: true });
    return 'confirmed';
  }
  c.exitReason = 'terminó su interinato';
  closeStint(state, stint, 'interim_end');
  recordTransfer(state, { personId: person.id, role: 'dt', fromTeamId: club.id, toTeamId: null, kind: 'release' });
  coachMilestone(state, person, { seq, kind: 'expired', teamId: club.id, text: `Terminó su interinato en ${club.name} (${it.pts} puntos en ${it.played} partidos)` });
  // El ayudante vuelve a su puesto: deja de estar en el mercado de DT (los ex jugadores siguen como DT libres).
  if (it.assistant) { person.retired = true; state.put('persons', person); }
  return 'out';
}

// Al cerrar una liga: algunos de los que se retiraron esa temporada se vuelven DT.
export function retiredToCoaches(state, match, season) {
  if (!exPlayerCoaches(state)) return [];
  if (season.status !== 'finished' || season.structure?.kind !== 'league' || lastPlayedId(state, season) !== match.id) return [];
  const out = [];
  // Freno: si ya sobran DT libres (tantos como clubes), solo se animan los ídolos y los líderes, y menos.
  const clubs = [...state.teams.values()].filter((t) => !t.archived && !t.soloPlayerId && !t.national).length;
  let free = [...state.persons.values()].filter((p) => isCoach(p) && !p.archived && !p.retired && !activeStintOf(state, p.id)).length;
  for (const person of state.persons.values()) {
    if (!person.retired || person.archived || person.coachChecked || !isPlayerRole(person.role) || !person.life) continue;
    const retiredAt = person.life.milestones?.find((m) => m.kind === 'retired');
    if (!retiredAt || retiredAt.seq < (season.startedSeq ?? 0)) continue;
    person.coachChecked = true;
    const life = person.life;
    const idol = Object.values(life.bonds ?? {}).some((b) => bondIndex(b) >= 6);
    const leader = life.traits.includes('lider');
    const crowded = free >= Math.max(4, clubs);
    const chance = crowded ? (idol || leader ? 0.15 : 0)
      : 0.12 + (leader ? 0.25 : 0) + (idol ? 0.2 : 0) + Math.min(0.2, (life.apps ?? 0) / 1500);
    if (createRng(`${state.meta.seed}|${person.id}|quiere-dirigir`).next() < chance) { out.push(becomeCoach(state, person, { seq: season.finishedSeq ?? state.meta.seq })); free++; }
    else state.put('persons', person);
  }
  return out;
}

// Si hay más vacantes que DT libres, llegan DT nuevos al mercado.
export function refillCoachMarket(state, vacancies, free) {
  const missing = vacancies - free;
  if (missing <= 0 || coachCreation(state) === 'never') return [];
  const rng = createRng(`${state.meta.seed}|nuevos-dt|${state.meta.seq}`);
  return Array.from({ length: missing }, () => newCoach(state, rng));
}
