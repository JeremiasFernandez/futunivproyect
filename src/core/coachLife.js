import { isCoach, isPlayerRole } from './constants.js';
import { createRng } from './prng.js';
import { BOND_LEVELS, bondIndex, MOOD_LEVELS, bigMatch, lifeOf, shiftMood } from './lives.js';
import { rivalryType } from './rivalries.js';
import { activeStintOf, incompleteAfterLeaving } from './selectors.js';
import { closeStint } from './stints.js';
import { publish } from './press.js';
import { titleImportance } from './importance.js';
import { rollSpecial, withSpecial, tierOf, rarityOn } from './traitRarity.js';

// ---------- DT vivos: perfil ----------
// Cada DT tiene rasgos de nacimiento, edad, ánimo, un vínculo con cada hinchada (mucho más sensible a los
// resultados que el de los jugadores: al DT se le exige todo), hitos, sus jugadores (fetiche) y su historial
// contra otros DT (bestia negra). Se guarda en person.coachLife. Reproducible por semilla e id.

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round1 = (n) => Math.round(n * 10) / 10 || 0;

export const COACH_TRAITS = {
  motivador: { label: 'Motivador', emoji: '🗣️', text: 'El plantel lo sigue: cuando gana, el ánimo de sus jugadores sube más.' },
  estratega: { label: 'Estratega', emoji: '🧠', text: 'Lee los partidos como nadie: su táctica pesa un poco más.' },
  formador: { label: 'Formador', emoji: '🌱', text: 'Apuesta por los pibes: su club sube más juveniles.' },
  copero: { label: 'Copero', emoji: '🏆', text: 'En los mano a mano y las finales se agranda.' },
  sanguineo: { label: 'Sanguíneo', emoji: '🔥', text: 'Vive al límite: la confianza de la directiva le sube y le baja el doble.' },
  paciente: { label: 'Paciente', emoji: '🧘', text: 'Transmite calma: la directiva lo banca dos partidos más sin ganar.' },
  mercenario: { label: 'Mercenario', emoji: '💼', text: 'Va donde le paguen: pide más sueldo y ninguna hinchada lo quiere más que "Querido".' },
  hijoDelClub: { label: 'Hijo del club', emoji: '❤️', text: 'En su club de origen lo quieren desde el día uno y vuelve aunque sea chico.' },
  leal: { label: 'Leal', emoji: '🤝', text: 'Si lo quieren, renueva casi siempre.' },
  ambicioso: { label: 'Ambicioso', emoji: '🚀', text: 'Quiere dirigir un grande: en un club chico no renueva fácil y se va si lo llaman.' },
  amarrete: { label: 'Amarrete', emoji: '🧱', text: 'Prefiere un 0 a 0 a un 3 a 3: sus partidos tienen menos goles.' },
  kamikaze: { label: 'Kamikaze', emoji: '⚡', text: 'Todos al ataque: sus partidos tienen muchos más goles, a favor y en contra.' },
  tirano: { label: 'Tirano', emoji: '👹', text: 'Exige al máximo: el plantel rinde más, pero el ánimo de los jugadores baja.' },
  tribunero: { label: 'Tribunero', emoji: '📢', text: 'Sabe hablarle a la tribuna: la hinchada se encariña rápido con él.' },
  zorroViejo: { label: 'Zorro viejo', emoji: '🦊', text: 'Cuanto más grande, mejor dirige.' },
  libretero: { label: 'Libretero', emoji: '📋', text: 'Rinde más cuando su equipo es favorito y menos cuando es el chico.' },
  rotador: { label: 'Rotador', emoji: '🔄', text: 'Le da minutos a todos: sus suplentes no pierden ánimo por el banco.' },
  // Especiales (solo por la tirada de rareza, traitRarity.js).
  bombero: { tier: 'raro', label: 'Bombero', emoji: '🚒', text: 'Apaga incendios: en sus primeros partidos en un club nuevo, el equipo se agranda.' },
  milagrero: { tier: 'raro', label: 'Milagrero', emoji: '🎩', text: 'Después de tres derrotas seguidas saca un conejo de la galera.' },
  vendedor: { tier: 'raro', label: 'Vendedor de ilusiones', emoji: '🗣️', text: 'Habla tan lindo que la directiva lo banca mucho más, aunque pierda.' },
  descubridor: { tier: 'raro', label: 'Descubridor', emoji: '🧭', text: 'Tiene ojo: los juveniles que suben en su club llegan con mucho más nivel.' },
  brujo: { tier: 'extraordinario', label: 'Brujo', emoji: '🔮', text: 'Algo les hace: los jugadores rivales rinden menos contra su equipo.' },
  reyCopas: { tier: 'extraordinario', label: 'Rey de copas', emoji: '👑', text: 'En los cruces y las finales su equipo se agranda muchísimo.' },
  alquimista: { tier: 'legendario', label: 'Alquimista', emoji: '🧪', text: 'Convierte cualquier cosa en oro: sus jugadores suben de nivel el doble de rápido.' },
  clon: { tier: 'legendario', label: 'Clon', emoji: '🧬', text: 'Cuando se retira, aparece un DT nuevo igualito a él, con sus mismos rasgos.' },
};
export const COACH_TRAIT_CLASHES = [['leal', 'mercenario'], ['leal', 'ambicioso'], ['hijoDelClub', 'mercenario'], ['paciente', 'sanguineo'], ['amarrete', 'kamikaze'], ['tirano', 'motivador'], ['tirano', 'rotador']];
const NORMAL_COACH_TRAITS = Object.keys(COACH_TRAITS).filter((k) => tierOf(COACH_TRAITS[k]) === 'normal');
const CLASSIC_COACH_TRAITS = NORMAL_COACH_TRAITS.slice(0, NORMAL_COACH_TRAITS.indexOf('amarrete'));
const MERCENARY_CAP = 89; // justo debajo de "Amado" (BOND_LEVELS[5]; se escribe fijo por el import circular)
const REST_MOOD = 58;
const GAME_MARKS = [50, 100, 200, 300, 400, 500, 750, 1000];
const WIN_MARKS = [50, 100, 200, 300, 500];

function birthTraits(seed, id, pool = NORMAL_COACH_TRAITS) {
  const rng = createRng(`${seed}|${id}|rasgos-dt`);
  const count = rng.next() < 0.3 ? 1 : 2;
  const out = [];
  for (const key of rng.shuffle(pool)) {
    if (out.length >= count) break;
    if (COACH_TRAIT_CLASHES.some(([a, b]) => (a === key && out.includes(b)) || (b === key && out.includes(a)))) continue;
    out.push(key);
  }
  return out;
}

// Devuelve el perfil del DT y lo crea si falta (no guarda: quien modifica llama a state.put).
export function coachLifeOf(state, person) {
  if (person.coachLife?.v === 1) return person.coachLife;
  const rng = createRng(`${state.meta.seed}|${person.id}|edad-dt`);
  person.coachLife = {
    v: 1, sr: 1, traits: withSpecial(birthTraits(state.meta.seed, person.id, rarityOn(state) ? NORMAL_COACH_TRAITS : CLASSIC_COACH_TRAITS), rarityOn(state) ? rollSpecial(`${state.meta.seed}|${person.id}|dt`, COACH_TRAITS) : null, COACH_TRAIT_CLASHES), age: 36 + Math.floor(((rng.next() + rng.next()) / 2) * 27),
    mood: REST_MOOD, bonds: {}, milestones: [], players: {}, vs: {}, played: 0, won: 0, titles: 0, lastSeq: -1, agedSeq: -1,
  };
  return person.coachLife;
}
// Universos de antes de las rarezas: el DT que ya tenía perfil tira una vez. Devuelve true si hay que guardarlo.
export function rollCoachRarity(state, person) {
  const life = person.coachLife;
  if (!life || life.v !== 1 || life.sr || !rarityOn(state)) return false;
  life.traits = withSpecial(life.traits, rollSpecial(`${state.meta.seed}|${person.id}|dt`, COACH_TRAITS), COACH_TRAIT_CLASHES);
  life.sr = 1;
  return true;
}
export const coachTrait = (state, person, trait) => !!person && isCoach(person) && coachLifeOf(state, person).traits.includes(trait);

export const coachMoodLevel = (mood) => MOOD_LEVELS.find((l) => mood >= l.min);

export function coachMilestone(state, person, item) {
  const life = coachLifeOf(state, person);
  life.milestones.unshift({ seq: item.seq ?? state.meta.seq, ...item });
  life.milestones.length = Math.min(life.milestones.length, 100);
  state.put('persons', person);
}

// El club donde nació futbolísticamente: el primero de su historia (como jugador o como DT).
export function originClub(state, personId) {
  return (state.index().stintsByPerson.get(personId) ?? [])[0]?.teamId ?? null;
}

function startingBond(state, person, life, teamId) {
  // Hijo del club, o hincha del club: la tribuna lo recibe con cariño.
  if (life.traits.includes('hijoDelClub') && originClub(state, person.id) === teamId) return 60;
  return person.fan?.teamId === teamId ? 40 : 0;
}

export function moveCoachBond(state, person, teamId, delta, seq, { live = true, matchId = null } = {}) {
  const life = coachLifeOf(state, person);
  const before = life.bonds[teamId] ?? startingBond(state, person, life, teamId);
  let after = before + (delta > 0 && life.traits.includes('tribunero') ? delta * 1.5 : delta);
  if (life.traits.includes('mercenario')) after = Math.min(after, Math.max(before, MERCENARY_CAP));
  after = round1(clamp(after, -200, 400));
  life.bonds[teamId] = after;
  const from = bondIndex(before), to = bondIndex(after);
  if (from === to) return;
  const club = state.teams.get(teamId)?.name ?? 'su club';
  const level = BOND_LEVELS[to];
  // Solo es noticia la primera vez que llega a un nivel (para arriba o para abajo) en ese club.
  const marks = life.marks ??= {};
  const [hi, lo] = marks[teamId] ?? [bondIndex(startingBond(state, person, life, teamId)), bondIndex(startingBond(state, person, life, teamId))];
  marks[teamId] = [Math.max(hi, to), Math.min(lo, to)];
  if ((to > from && to <= hi) || (to < from && to >= lo)) return;
  if (to > from && to >= 4) {
    life.milestones.unshift({ seq, kind: 'bond', teamId, matchId, text: `${level.emoji} La hinchada de ${club} lo considera ${level.label}` });
    if (live && to >= 6) publish(state, `dt-vinculo-${person.id}-${teamId}-${level.id}`, 'Banquillos', `${person.name} ya es ${level.label} en ${club}`,
      `La hinchada de ${club} se rinde ante su DT: ${person.name} alcanzó la categoría de ${level.label}.`, teamId, person.id, { minor: to < 7 });
  } else if (to < from && to <= 1) {
    life.milestones.unshift({ seq, kind: 'bond', teamId, matchId, text: `${level.emoji} La hinchada de ${club} lo considera ${level.label}` });
    if (live) publish(state, `dt-vinculo-${person.id}-${teamId}-${level.id}-${seq}`, 'Banquillos', `La hinchada de ${club} le soltó la mano a ${person.name}`,
      `Los hinchas de ${club} ya no lo quieren: para ellos, ${person.name} es ${level.label}.`, teamId, person.id, { minor: 'fav' });
  }
  life.milestones.length = Math.min(life.milestones.length, 100);
}

// Un partido dirigido. Los hinchas son mucho más exigentes con el DT que con los jugadores.
function absorb(state, person, log, live) {
  const life = coachLifeOf(state, person);
  const { match, teamId, opponentId, gf, ga, players, oppCoachId, big, derby, style } = log;
  const seq = match.playedSeq ?? 0;
  if (seq <= life.lastSeq) return false;
  life.lastSeq = seq;
  const outcome = gf > ga ? 'W' : gf < ga ? 'L' : 'D';
  const club = state.teams.get(teamId)?.name ?? 'su club', rival = state.teams.get(opponentId)?.name ?? 'su rival';
  const ref = { seq, teamId, matchId: match.id };
  if (life.played === 0) life.milestones.unshift({ ...ref, kind: 'debut', text: `Debutó como DT con ${club} ante ${rival}` });
  life.played++;
  // Para el Bombero (partidos en el club actual) y el Milagrero (derrotas seguidas).
  life.club = life.club?.teamId === teamId ? { teamId, games: life.club.games + 1 } : { teamId, games: 1 };
  life.lossStreak = outcome === 'L' ? (life.lossStreak ?? 0) + 1 : 0;
  if (outcome === 'W') {
    life.won++;
    if (life.won === 1) life.milestones.unshift({ ...ref, kind: 'win', text: `Primera victoria como DT, ante ${rival}` });
    if (WIN_MARKS.includes(life.won)) life.milestones.unshift({ ...ref, kind: 'apps', text: `Llegó a ${life.won} victorias como DT` });
  }
  if (GAME_MARKS.includes(life.played)) life.milestones.unshift({ ...ref, kind: 'apps', text: `Cumplió ${life.played} partidos como DT` });
  // Ánimo
  let mood = outcome === 'W' ? 5 : outcome === 'L' ? -5 : 0;
  if (big) mood *= 1.5;
  life.mood = clamp(life.mood + mood, 0, 100);
  life.mood = round1(life.mood + (REST_MOOD - life.mood) * 0.08);
  const text = (big && outcome !== 'D' ? (outcome === 'W' ? 'Ganó un partidazo ante ' : 'Perdió un partido clave ante ') : outcome === 'W' ? 'Victoria ante ' : outcome === 'L' ? 'Derrota ante ' : 'Empate ante ') + rival;
  life.notes = [{ seq, text, delta: mood }, ...(life.notes ?? [])].slice(0, 6);
  // Vínculo con la hinchada: se mueve muchísimo más que el de un jugador.
  let bond = outcome === 'W' ? 6 : outcome === 'L' ? -7 : -1;
  // Silla caliente (poder): la hinchada lo mira con lupa, cada resultado pega el triple.
  if (log.hotSeat) bond *= 3;
  if (big) bond *= 1.8;
  if (derby) bond += outcome === 'W' ? 6 : outcome === 'L' ? -8 : 0;
  moveCoachBond(state, person, teamId, bond, seq, { live, matchId: match.id });
  // Jugadores dirigidos (para el fetiche) y DT rivales (para la bestia negra).
  for (const id of players) life.players[id] = (life.players[id] ?? 0) + 1;
  const keys = Object.keys(life.players);
  if (keys.length > 120) life.players = Object.fromEntries(Object.entries(life.players).sort((a, b) => b[1] - a[1]).slice(0, 60));
  if (style) {
    const styles = life.styles ??= {};
    const row = styles[style] ?? [0, 0, 0];
    row[outcome === 'W' ? 0 : outcome === 'D' ? 1 : 2]++;
    styles[style] = row;
  }
  if (oppCoachId) {
    const row = life.vs[oppCoachId] ?? [0, 0, 0];
    row[outcome === 'W' ? 0 : outcome === 'D' ? 1 : 2]++;
    life.vs[oppCoachId] = row;
  }
  life.milestones.length = Math.min(life.milestones.length, 100);
  return outcome;
}

function sidesOf(match) {
  return [0, 1].map((i) => {
    const coach = match.coaches?.[i] ?? match.report?.sides?.[i]?.coach;
    const players = (match.report?.sides?.[i]?.players ?? []).map((p) => p.id);
    return { coach, players, teamId: i === 0 ? match.homeId : match.awayId, style: match.report?.sides?.[i]?.style ?? null };
  });
}

// Se llama después de cada resultado (core/seasons.js).
export function coachLivesAfterMatch(state, match, season) {
  if (!match.result) return;
  const sides = sidesOf(match);
  if (!sides.some((s) => s.coach?.id)) return;
  const big = bigMatch(state, match, season);
  const derby = rivalryType(state, match.homeId, match.awayId);
  for (const [i, side] of sides.entries()) {
    const person = side.coach?.id && state.persons.get(side.coach.id);
    if (!person) continue;
    const other = sides[1 - i];
    const gf = i === 0 ? match.result.home : match.result.away, ga = i === 0 ? match.result.away : match.result.home;
    const outcome = absorb(state, person, { match, teamId: side.teamId, opponentId: other.teamId, gf, ga, players: side.players,
      oppCoachId: other.coach?.id ?? null, big, derby, style: side.style, hotSeat: !!state.stints.get(side.coach.stintId)?.contract?.hotSeat }, true);
    state.put('persons', person);
    // Tirano: el vestuario lo sufre.
    if (person.coachLife.traits.includes('tirano')) {
      for (const id of side.players) {
        const p = state.persons.get(id);
        if (!p || !isPlayerRole(p.role)) continue;
        shiftMood(lifeOf(state, p), -1.5, match.playedSeq ?? 0, null);
        state.put('persons', p);
      }
    }
    // Motivador: sus jugadores festejan más.
    if (outcome === 'W' && person.coachLife.traits.includes('motivador')) {
      for (const id of side.players) {
        const p = state.persons.get(id);
        if (!p || !isPlayerRole(p.role)) continue;
        shiftMood(lifeOf(state, p), 2, match.playedSeq ?? 0, null);
        state.put('persons', p);
      }
    }
  }
}

// Títulos: la hinchada lo adora y queda en su biografía.
export function coachTitle(state, person, title, seq) {
  const life = coachLifeOf(state, person);
  const imp = titleImportance(state, title);
  life.titles++;
  const comp = state.competitions.get(title.competitionId)?.name ?? 'el torneo';
  life.milestones.unshift({ seq, kind: 'title', teamId: title.championId, text: title.third
    ? `🥉 Tercer puesto en ${comp} con ${state.teams.get(title.championId)?.name ?? 'su club'}`
    : `${imp.level >= 4 ? '🏆' : '🥇'} Campeón de ${comp} con ${state.teams.get(title.championId)?.name ?? 'su club'}` });
  moveCoachBond(state, person, title.championId, 30 * imp.bond, seq);
  life.mood = clamp(life.mood + 15 * imp.mood, 0, 100);
  state.put('persons', person);
}

// Envejecen una vez por año (cuando termina una liga que empezó después de su último cumpleaños).
// Devuelve los DT que se retiraron.
export function ageCoaches(state, season) {
  const retired = [];
  if (season.structure?.kind !== 'league') return retired;
  for (const person of state.persons.values()) {
    if (!isCoach(person) || person.archived || person.retired || person.secondRole || isPlayerRole(person.role)) continue;
    const life = coachLifeOf(state, person);
    if ((season.startedSeq ?? 0) < life.agedSeq) continue;
    life.agedSeq = season.finishedSeq ?? state.meta.seq;
    life.age++;
    state.put('persons', person);
    if (maybeRetire(state, person, life)) retired.push(person);
  }
  return retired;
}

// Probabilidad de retiro de un DT en cada cumpleaños (cambio del 08/12/2026: antes topaba en 80 % y se
// bloqueaba con menos de 4 DT libres; ahora llega a 100 % y el mercado se repone con DT nuevos).
export const COACH_RETIRE_TABLE = { 64: 0.15, 65: 0.25, 66: 0.35, 67: 0.5, 68: 0.65, 69: 0.8, 70: 0.9, 71: 0.95 };
export const coachRetireChance = (age) => (age < 64 ? 0 : age >= 72 ? 1 : COACH_RETIRE_TABLE[age]);

// Retiro de los DT: tiene su propia opción (coachRetirement). Sin configurar, sigue a la de los jugadores.
export const coachRetirementOn = (config) => (typeof config.coachRetirement === 'boolean' ? config.coachRetirement : config.retirement === true);

function maybeRetire(state, person, life) {
  if (!coachRetirementOn(state.meta.config)) return false;
  const chance = coachRetireChance(life.age);
  if (!chance) return false;
  const rng = createRng(`${state.meta.seed}|${person.id}|retiro-dt|${life.age}`);
  if (rng.next() >= chance) return false;
  const stint = activeStintOf(state, person.id);
  if (stint) closeStint(state, stint, 'retired');
  person.retired = true;
  const club = stint ? state.teams.get(stint.teamId)?.name : null;
  life.milestones.unshift({ seq: state.meta.seq, kind: 'retired', teamId: stint?.teamId ?? null, text: `Se retiró a los ${life.age} años${club ? ', dirigiendo a ' + club : ''}` });
  state.put('persons', person);
  publish(state, `dt-retiro-${person.id}`, 'Banquillos', `${person.name} se retira`,
    `A los ${life.age} años, ${person.name} deja la dirección técnica después de ${life.played} partidos y ${life.titles} títulos.`,
    stint?.teamId ?? null, person.id, { minor: life.titles < 3 });
  return true;
}

// Jugador fetiche: el que más dirigió (con al menos 15 partidos).
export function feticheOf(state, person) {
  const life = person.coachLife;
  if (!life) return null;
  const best = Object.entries(life.players).filter(([id]) => state.persons.get(id) && !state.persons.get(id).archived)
    .sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= 15 ? { id: best[0], n: best[1] } : null;
}

// Bestia negra: el DT contra el que peor le va (al menos 3 cruces y más derrotas que victorias).
// Víctima favorita: al revés.
export function coachRivals(state, person) {
  const rows = Object.entries(person.coachLife?.vs ?? {}).filter(([id, r]) => state.persons.get(id) && r[0] + r[1] + r[2] >= 3);
  const nemesis = rows.filter(([, r]) => r[2] > r[0]).sort((a, b) => (b[1][2] - b[1][0]) - (a[1][2] - a[1][0]) || b[1][2] - a[1][2])[0];
  const victim = rows.filter(([, r]) => r[0] > r[2]).sort((a, b) => (b[1][0] - b[1][2]) - (a[1][0] - a[1][2]) || b[1][0] - a[1][0])[0];
  const pack = (e) => e && { id: e[0], won: e[1][0], drawn: e[1][1], lost: e[1][2] };
  return { nemesis: pack(nemesis), victim: pack(victim) };
}

// Al firmar con un club nuevo, a veces se lleva a su jugador fetiche (si su club puede largarlo).
export function feticheFollows(state, person, teamId, moveFn) {
  const f = feticheOf(state, person);
  if (!f || f.n < 25) return null;
  const player = state.persons.get(f.id);
  const from = activeStintOf(state, f.id);
  const team = state.teams.get(teamId);
  if (!player || player.retired || !isPlayerRole(player.role) || from?.teamId === teamId || !team || team.soloPlayerId) return null;
  if (from && (state.teams.get(from.teamId)?.soloPlayerId === f.id || incompleteAfterLeaving(state, f.id))) return null;
  if (createRng(`${state.meta.seed}|fetiche|${person.id}|${teamId}|${state.meta.seq}`).next() >= 0.2) return null;
  try { moveFn(state, f.id, teamId); } catch { return null; }
  coachMilestone(state, person, { kind: 'fetiche', teamId, text: `Se llevó a su jugador fetiche, ${player.name}, a ${team.name}` });
  publish(state, `dt-fetiche-${person.id}-${f.id}-${teamId}`, 'Banquillos', `${player.name} sigue a ${person.name}`,
    `${person.name} llega a ${team.name} y se trae a su jugador de confianza: ${player.name}, al que dirigió ${f.n} partidos.`, teamId, player.id, { minor: true });
  return player;
}

// Universos anteriores: arma el perfil repasando los partidos que todavía están cargados.
export function migrateCoachLives(state) {
  const missing = new Set([...state.persons.values()].filter((p) => isCoach(p) && p.coachLife?.v !== 1).map((p) => p.id));
  if (!missing.size) return false;
  for (const id of missing) coachLifeOf(state, state.persons.get(id));
  const matches = [...state.matches.values()].filter((m) => m.result).sort((a, b) => (a.playedSeq ?? 0) - (b.playedSeq ?? 0));
  for (const match of matches) {
    const sides = sidesOf(match);
    for (const [i, side] of sides.entries()) {
      if (!missing.has(side.coach?.id)) continue;
      const person = state.persons.get(side.coach.id);
      const other = sides[1 - i];
      absorb(state, person, { match, teamId: side.teamId, opponentId: other.teamId, gf: i === 0 ? match.result.home : match.result.away,
        ga: i === 0 ? match.result.away : match.result.home, players: side.players, oppCoachId: other.coach?.id ?? null, big: false, derby: null, style: side.style }, false);
    }
  }
  for (const id of missing) state.put('persons', state.persons.get(id));
  return true;
}
