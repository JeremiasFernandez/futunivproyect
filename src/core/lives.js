import { GOALKEEPER, isPlayerRole } from './constants.js';
import { createRng } from './prng.js';
import { rivalryType, rivalryIndex } from './rivalries.js';
import { historyIndex } from './statistics.js';
import { seasonTitles, countedTitles } from './titles.js';
import { seasonMatches } from './compQueries.js';
import { membersOf, activeStintOf, incompleteAfterLeaving, teamOf } from './selectors.js';
import { closeStint } from './stints.js';
import { publish } from './press.js';
import { titlesOf } from './history.js';
import { importanceOf, titleImportance } from './importance.js';
import { adjustElo } from './elo.js';
import { rollSpecial, withSpecial, chosenHolder, claimChosen, tierOf, CHOSEN, rarityOn } from './traitRarity.js';

// ---------- Jugadores vivos ----------
// Cada jugador tiene rasgos de nacimiento, ánimo, edad, un vínculo con cada club y una biografía de hitos.
// Todo se guarda en person.life y se actualiza después de cada resultado. Es reproducible: los rasgos
// y la edad inicial salen de la semilla del universo y del id del jugador.

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round1 = (n) => Math.round(n * 10) / 10 || 0;

export const TRAITS = {
  ambicioso: { label: 'Ambicioso', emoji: '🚀', text: 'Quiere jugar siempre. El banco lo come por dentro.' },
  leal: { label: 'Leal', emoji: '🤝', text: 'Se encariña rápido con la camiseta y nunca la olvida.' },
  calenton: { label: 'Calentón', emoji: '🌶️', text: 'Juega con el cuchillo entre los dientes: ve más tarjetas.' },
  mufa: { label: 'Mufa', emoji: '🐈‍⬛', text: 'Donde va, la suerte se esconde un poquito.' },
  cabulero: { label: 'Cabulero', emoji: '🧦', text: 'Los resultados le pegan el doble, para bien y para mal.' },
  lider: { label: 'Líder', emoji: '🎖️', text: 'Su ánimo no se derrumba nunca, ni para arriba ni para abajo.' },
  fiestero: { label: 'Fiestero', emoji: '🪩', text: 'Siempre de buen humor, pero eufórico rinde menos.' },
  pechoFrio: { label: 'Pecho frío', emoji: '🥶', text: 'En clásicos y finales se achica.' },
  muneco: { label: 'Partido grande', emoji: '🔥', text: 'Clásicos y finales lo agrandan.' },
  botinero: { label: 'Botinero', emoji: '💅', text: 'Vive del gol: si convierte la hinchada lo ama, si no, ni lo mira.' },
  lloron: { label: 'Llorón', emoji: '😭', text: 'Las derrotas le duelen el doble.' },
  hijoDelClub: { label: 'Hijo del club', emoji: '🏠', text: 'En su primer club lo quieren desde el primer día.' },
  mercenario: { label: 'Mercenario', emoji: '💰', text: 'Juega por la plata: ninguna hinchada lo quiere más que "Querido".' },
  vendeHumo: { label: 'Vende humo', emoji: '💨', text: 'Promete más de lo que rinde.' },
  guerrero: { label: 'Guerrero', emoji: '🛡️', text: 'De acero: casi no se lesiona.' },
  cristal: { label: 'De cristal', emoji: '🥚', text: 'Lo mirás y se rompe: se lesiona el doble.' },
  caballero: { label: 'Caballero', emoji: '😇', text: 'Juega limpio: casi nunca ve tarjetas.' },
  localista: { label: 'Localista', emoji: '🏟️', text: 'En su cancha es otro; de visitante se apaga.' },
  precoz: { label: 'Precoz', emoji: '🍼', text: 'Hasta los 21 rinde como un grande, pero se retira antes.' },
  anejo: { label: 'Añejo', emoji: '🍷', text: 'Siente la edad dos años más tarde que el resto.' },
  caprichoso: { label: 'Caprichoso', emoji: '😤', text: 'El banco le pega el triple.' },
  penalero: { label: 'Penalero', emoji: '🎯', text: 'Desde los doce pasos casi no falla.' },
  nostalgico: { label: 'Nostálgico', emoji: '🥲', text: 'Contra sus ex clubes deja todo.' },
  trotamundos: { label: 'Trotamundos', emoji: '🧳', text: 'No echa raíces: se encariña la mitad y pide irse seguido.' },
  facha: { label: 'Facha', emoji: '📸', text: 'La hinchada lo quiere aunque juegue mal, y vale más en el mercado.' },
  diesel: { label: 'Diesel', emoji: '🐌', text: 'Arranca cada temporada flojo y termina volando.' },
  declarador: { label: 'Declarador', emoji: '🎤', text: 'Habla de más: después de cada clásico, la hinchada rival lo odia un poco más.' },
  tempano: { label: 'Témpano', emoji: '🧊', text: 'Nada le mueve el ánimo, ni para arriba ni para abajo.' },
  comilon: { label: 'Comilón', emoji: '🍔', text: 'Cuando está bajoneado, se descuida y rinde mucho peor.' },
  // Rasgos especiales: no salen en el sorteo normal, solo en la tirada de rareza (traitRarity.js).
  pulpo: { tier: 'raro', label: 'Pulpo', emoji: '🐙', text: 'De arquero es una pared: le hacen muchos menos goles.' },
  talisman: { tier: 'raro', label: 'Talismán', emoji: '🍀', text: 'Lo contrario de un mufa: con él en cancha, la suerte cambia de lado.' },
  peterPan: { tier: 'raro', label: 'Peter Pan', emoji: '🧒', text: 'No quiere crecer: cumple años cada dos temporadas.' },
  dosCaras: { tier: 'raro', label: 'Dos caras', emoji: '🎭', text: 'Un partido genial, el siguiente un desastre, y así.' },
  imanRebotes: { tier: 'raro', label: 'Imán de rebotes', emoji: '🧲', text: 'Siempre está donde cae la pelota: hace más goles que lo que dice su nivel.' },
  pegador: { tier: 'raro', label: 'Pegador', emoji: '🦵', text: 'Ve más tarjetas, pero los rivales le tienen miedo y rinden menos.' },
  hijoProdigo: { tier: 'raro', label: 'Hijo pródigo', emoji: '🏡', text: 'Cuando pide irse, si puede, vuelve a su primer club.' },
  eterno: { tier: 'raro', label: 'Eterno', emoji: '🎂', text: 'Se retira tres años más tarde que el resto.' },
  cabuleroExtremo: { tier: 'raro', label: 'Cabulero extremo', emoji: '🎲', text: 'Si ganó su último partido, en el siguiente rinde mucho más.' },
  tapado: { tier: 'raro', label: 'Tapado', emoji: '🕶️', text: 'Nadie lo vio venir: hasta los 22 sube de nivel el doble de rápido.' },
  mago: { tier: 'extraordinario', label: 'Mago', emoji: '🪄', text: 'En clásicos y finales es otro jugador: mucho más que partido grande.' },
  inoxidable: { tier: 'extraordinario', label: 'Inoxidable', emoji: '🦾', text: 'Nunca se lesiona y puede jugar hasta los 45.' },
  caos: { tier: 'extraordinario', label: 'Caos', emoji: '🌪️', text: 'Cada partido suyo es una lotería: la rompe o es un desastre.' },
  asesino: { tier: 'extraordinario', label: 'Asesino silencioso', emoji: '🥷', text: 'Pasa desapercibido toda la temporada, pero en las finales se transforma.' },
  bumeran: { tier: 'extraordinario', label: 'Bumerán', emoji: '🪃', text: 'Los clubes donde jugó siempre lo reciben con cariño, aunque se haya ido al rival.' },
  cometa: { tier: 'legendario', label: 'Cometa', emoji: '☄️', text: 'Durante tres temporadas rinde como el mejor del universo. Después se apaga.' },
  otroPlaneta: { tier: 'legendario', label: 'De otro planeta', emoji: '🪐', text: 'Nunca se saca menos de 7.' },
  fantasma: { tier: 'legendario', label: 'Fantasma', emoji: '👻', text: 'Nadie lo marca y nadie lo toca: no se lesiona y hace goles de la nada.' },
  elegido: { tier: 'mitico', label: 'El elegido', emoji: '🌟', text: 'Uno solo en todo el universo. No se lesiona, no envejece en la cancha, rinde siempre al máximo y cualquier hinchada lo quiere.' },
};
export const TRAIT_CLASHES = [['leal', 'mercenario'], ['pechoFrio', 'muneco'], ['fiestero', 'lloron'], ['lider', 'lloron'], ['hijoDelClub', 'mercenario'],
  ['guerrero', 'cristal'], ['caballero', 'calenton'], ['leal', 'trotamundos'], ['hijoDelClub', 'trotamundos'], ['precoz', 'anejo'],
  ['inoxidable', 'cristal'], ['inoxidable', 'guerrero'], ['elegido', 'cristal'], ['elegido', 'guerrero'], ['elegido', 'mufa'], ['talisman', 'mufa'],
  ['mago', 'pechoFrio'], ['otroPlaneta', 'vendeHumo'], ['peterPan', 'precoz'], ['tempano', 'cabulero'], ['tempano', 'lloron'],
  ['pegador', 'caballero'], ['eterno', 'precoz'], ['hijoProdigo', 'mercenario'], ['hijoProdigo', 'trotamundos'], ['fantasma', 'cristal'],
  ['asesino', 'pechoFrio'], ['bumeran', 'mercenario']];
const NORMAL_TRAITS = Object.keys(TRAITS).filter((k) => tierOf(TRAITS[k]) === 'normal');
const CLASSIC_TRAITS = NORMAL_TRAITS.slice(0, NORMAL_TRAITS.indexOf('guerrero'));
const hasT = (life, k) => !!life?.traits?.includes(k);

export const MOOD_LEVELS = [
  { min: 80, id: 'euforico', label: 'Eufórico', emoji: '🤩' },
  { min: 60, id: 'contento', label: 'Contento', emoji: '🙂' },
  { min: 40, id: 'tranquilo', label: 'Tranquilo', emoji: '😐' },
  { min: 20, id: 'bajoneado', label: 'Bajoneado', emoji: '😞' },
  { min: -Infinity, id: 'destruido', label: 'Destruido', emoji: '😭' },
];
export const moodLevel = (mood) => MOOD_LEVELS.find((level) => mood >= level.min);

// Vínculo con un club. De menor a mayor.
export const BOND_LEVELS = [
  { id: 'basura', label: 'Basura', emoji: '🗑️', min: -Infinity },
  { id: 'odiado', label: 'Odiado', emoji: '😡', min: -60 },
  { id: 'indiferente', label: 'Indiferente', emoji: '😶', min: -25 },
  { id: 'aceptado', label: 'Aceptado', emoji: '👍', min: 10 },
  { id: 'querido', label: 'Querido', emoji: '💛', min: 40 },
  { id: 'amado', label: 'Amado', emoji: '❤️', min: 90 },
  { id: 'idolo', label: 'Ídolo', emoji: '⭐', min: 160 },
  { id: 'leyenda', label: 'Leyenda', emoji: '👑', min: 280 },
];
export function bondIndex(score) {
  let index = 0;
  BOND_LEVELS.forEach((level, i) => { if (score >= level.min) index = i; });
  return index;
}
export const bondLevel = (score) => BOND_LEVELS[bondIndex(score)];
// Progreso dentro del nivel actual (0 a 1), solo para mostrar.
export function bondProgress(score) {
  const i = bondIndex(score);
  const low = i === 0 ? -100 : BOND_LEVELS[i].min;
  const high = BOND_LEVELS[i + 1]?.min ?? low + 200;
  return clamp((score - low) / (high - low), 0, 1);
}
const MERCENARY_CAP = BOND_LEVELS[5].min - 1;

const GOAL_MARKS = [10, 25, 50, 100, 150, 200, 250, 300, 400, 500];
const APP_MARKS = [50, 100, 200, 300, 400, 500, 750, 1000];
const HAUL = { 3: 'Hat-trick', 4: 'Póker', 5: 'Manito' };

function birthTraits(seed, id, pool = NORMAL_TRAITS) {
  const rng = createRng(`${seed}|${id}|rasgos`);
  const count = rng.next() < 0.35 ? 3 : 2;
  const out = [];
  for (const key of rng.shuffle(pool)) {
    if (out.length >= count) break;
    if (TRAIT_CLASHES.some(([a, b]) => (a === key && out.includes(b)) || (b === key && out.includes(a)))) continue;
    out.push(key);
  }
  return out;
}
function birthAge(seed, id) {
  const rng = createRng(`${seed}|${id}|edad`);
  return 17 + Math.floor(((rng.next() + rng.next()) / 2) * 16);
}
const restMood = (traits) => (traits.includes('fiestero') ? 68 : traits.includes('lloron') ? 48 : 56);

// El jugador de un club de jugador único es eterno: no envejece ni lo afecta la edad.
export function isEternal(state, person) {
  const team = teamOf(state, person.id);
  return !!team && team.soloPlayerId === person.id;
}

function originTeam(state, personId, index = state.index()) {
  return (index.stintsByPerson.get(personId) ?? []).find((s) => isPlayerRole(s.role))?.teamId ?? null;
}

function startingBond(life, isOrigin, elo, mateElos) {
  const avg = mateElos.length ? mateElos.reduce((a, b) => a + b, 0) / mateElos.length : null;
  // Si se lo considera mejor que el resto, lo aceptan; si no, le son indiferentes.
  let score = avg !== null && elo > avg ? 20 : 0;
  if (isOrigin && life.traits.includes('hijoDelClub')) score = Math.max(score, 50);
  if (life.traits.includes('elegido')) score = Math.max(score, 40); // cualquier hinchada lo arranca queriendo
  return score;
}

function initialBond(state, person, teamId, life) {
  const mates = membersOf(state, teamId).filter((p) => p.id !== person.id && isPlayerRole(p.role)).map((p) => p.elo ?? 500);
  return startingBond(life, originTeam(state, person.id) === teamId, person.elo ?? 500, mates);
}

// Devuelve la vida del jugador y la crea si falta. Para jugadores con historial, la reconstruye
// recorriendo sus partidos en orden. No guarda: quien modifica el estado llama a state.put.
export function lifeOf(state, person, { fresh = false } = {}) {
  if (person.life?.v === 1) return person.life;
  const traits = withRarity(state, person, birthTraits(state.meta.seed, person.id, rarityOn(state) ? NORMAL_TRAITS : CLASSIC_TRAITS));
  const life = {
    v: 1, traits, age: birthAge(state.meta.seed, person.id), mood: restMood(traits) + 4, notes: [], bonds: {},
    bench: 0, apps: 0, goals: 0, assists: 0, titles: 0, derbyGoals: 0, milestones: [], aged: [], lastSeq: -1, sr: 1,
  };
  person.life = life;
  if (!fresh) {
    const logs = historyIndex(state).byPlayer.get(person.id) ?? [];
    const titles = titlesOf(state, { playerId: person.id }).slice().sort((a, b) => (a.finishedSeq ?? 0) - (b.finishedSeq ?? 0));
    for (const log of logs) {
      const seq = log.match.playedSeq ?? log.match.report?.seq ?? 0;
      while (titles.length && (titles[0].finishedSeq ?? 0) < seq) awardTitle(state, person, life, titles.shift(), false);
      absorb(state, person, life, log, false);
    }
    for (const title of titles) awardTitle(state, person, life, title, false);
    const leagues = [...new Set(logs.filter((l) => l.season.status === 'finished' && l.season.structure?.kind === 'league').map((l) => l.season))];
    life.aged = leagues.map((l) => l.id).slice(-40);
    // Un año de edad por cada año del universo en el que jugó una liga terminada (no uno por liga).
    const years = new Set(leagues.map((l) => (Number.isInteger(l.year) ? l.year : `s:${l.id}`)));
    const numeric = leagues.map((l) => l.year).filter(Number.isInteger);
    if (numeric.length) life.agedYear = Math.max(...numeric);
    if (!isEternal(state, person)) life.age += years.size;
  }
  const stint = activeStintOf(state, person.id);
  if (stint && life.bonds[stint.teamId] === undefined) life.bonds[stint.teamId] = initialBond(state, person, stint.teamId, life);
  return life;
}

// Tirada de rareza de un jugador (una sola vez en su vida: life.sr). Devuelve los rasgos con el especial sumado.
function withRarity(state, person, traits) {
  if (!rarityOn(state)) return traits;
  const key = rollSpecial(`${state.meta.seed}|${person.id}`, TRAITS, { canChosen: !chosenHolder(state) });
  if (key === CHOSEN) claimChosen(state, person.id);
  return withSpecial(traits, key, TRAIT_CLASHES);
}
// Universos de antes de las rarezas: tira a los que ya tenían vida. Devuelve true si le tocó algo.
export function rollPlayerRarity(state, person) {
  const life = person.life;
  if (!life || life.sr) return false;
  life.traits = withRarity(state, person, life.traits);
  life.sr = 1;
  return true;
}

// Prepara la vida de todos los jugadores (universos creados antes de esta función). Devuelve cuántos cambió.
export function ensureLives(state) {
  let changed = 0;
  const players = historyIndex(state).byPlayer;
  for (const person of state.persons.values()) {
    if (person.life?.v === 1 || !(isPlayerRole(person.role) || players.has(person.id))) continue;
    lifeOf(state, person);
    state.put('persons', person);
    changed++;
  }
  return changed;
}

export function lastPlayedId(state, season) {
  let best = null;
  for (const m of seasonMatches(state, season.id)) if (m.result && (!best || (m.playedSeq ?? 0) > (best.playedSeq ?? 0))) best = m;
  return best?.id ?? null;
}

// Títulos que se definieron con este partido.
function titlesDecidedBy(state, season, match) {
  return countedTitles(state, season).filter((title) => title.championId
    && (title.awardMatchId ? title.awardMatchId === match.id : lastPlayedId(state, season) === match.id));
}

const titleKey = (title) => title.id + '|' + (title.titleScope ?? '');

function awardTitle(state, person, life, title, live) {
  const key = titleKey(title);
  if (life.milestones.some((m) => m.titleKey === key)) return;
  const club = state.teams.get(title.championId)?.name ?? 'su club';
  const competition = state.competitions.get(title.competitionId)?.name;
  life.titles++;
  milestone(life, { seq: title.finishedSeq ?? 0, kind: 'title', titleKey: key, seasonId: title.id, teamId: title.championId, text: title.third
    ? `🥉 Tercer puesto de ${competition ? competition + ' · ' : ''}${title.label.replace(' · Tercer puesto', '')} con ${club}`
    : `¡Campeón de ${competition ? competition + ' · ' : ''}${title.label} con ${club}!` });
  const imp = titleImportance(state, title);
  shiftMood(life, 25 * imp.mood, title.finishedSeq ?? 0, `Salió campeón con ${club}`);
  moveBond(state, person, life, title.championId, (life.traits.includes('leal') ? 28 : 20) * imp.bond, title.finishedSeq ?? 0, live);
}

export function bigMatch(state, match, season) {
  if (rivalryType(state, match.homeId, match.awayId)) return true;
  const rounds = season?.structure?.rounds;
  return match.stage === 'knockout' && !!rounds?.length && match.round === rounds.length - 1;
}

function note(life, seq, text, delta) {
  life.notes.unshift({ seq, text, delta: round1(delta) });
  life.notes.length = Math.min(life.notes.length, 5);
}

export function addMilestone(life, item) {
  milestone(life, item);
}

function milestone(life, item) {
  life.milestones.unshift(item);
  life.milestones.length = Math.min(life.milestones.length, 120);
}

export function shiftMood(life, delta, seq, text) {
  life.mood = clamp(life.mood + delta, 0, 100);
  life.mood = round1(life.mood + (restMood(life.traits) - life.mood) * 0.08);
  if (text) note(life, seq, text, delta);
}

function moveBond(state, person, life, teamId, delta, seq, live, matchId = null) {
  const before = life.bonds[teamId] ?? 0;
  let after = before + delta;
  if (life.traits.includes('mercenario')) after = Math.min(after, Math.max(before, MERCENARY_CAP));
  after = round1(after);
  life.bonds[teamId] = after;
  const from = bondIndex(before), to = bondIndex(after);
  if (from === to) return;
  const club = state.teams.get(teamId)?.name ?? 'su club';
  const level = BOND_LEVELS[to];
  if (to > from && to >= 4) {
    milestone(life, { seq, kind: 'bond', teamId, matchId, text: `${level.emoji} Pasó a ser ${level.label} en ${club}` });
    if (live && to >= 6) publish(state, `vida-${person.id}-${teamId}-${level.id}`, 'Figuras', `${person.name} ya es ${level.label} de ${club}`,
      `La hinchada de ${club} lo eligió para siempre: ${person.name} alcanzó la categoría de ${level.label}.`, teamId, person.id, { minor: to < 7 });
  } else if (to < from && to <= 1) {
    milestone(life, { seq, kind: 'bond', teamId, matchId, text: `${level.emoji} La hinchada de ${club} lo considera ${level.label}` });
  }
}

function crossed(marks, before, after) {
  return marks.filter((m) => before < m && after >= m);
}

// Aplica un partido jugado a la vida del jugador. log: { match, season, teamId, opponentId, player, gf, ga }.
function absorb(state, person, life, log, live) {
  const { match, season, teamId, opponentId, player: row, gf, ga } = log;
  const seq = match.playedSeq ?? match.report?.seq ?? 0;
  if (seq <= life.lastSeq) return;
  life.lastSeq = seq;
  if (live && life.spell?.matches > 0 && --life.spell.matches <= 0) life.spell = null;
  const has = (k) => life.traits.includes(k);
  const rival = state.teams.get(opponentId)?.name ?? 'su rival';
  const club = state.teams.get(teamId)?.name ?? 'su club';
  // Se pueden pasar precalculados: consultar rivalidades después de modificar el estado reconstruye índices.
  const big = log.big ?? bigMatch(state, match, season);
  const derby = log.derby !== undefined ? log.derby : rivalryType(state, teamId, opponentId);
  const outcome = gf > ga ? 'W' : gf < ga ? 'L' : 'D';
  const goals = row.goals ?? 0, assists = row.assists ?? 0, rating = row.rating;
  const ref = { seq, teamId, matchId: match.id };
  const index = log.index ?? state.index();

  if (life.bonds[teamId] === undefined) {
    const side = match.report?.sides?.find((s) => s.teamId === teamId);
    const mates = (side?.players ?? []).filter((p) => p.id !== person.id).map((p) => p.eloBefore ?? 500);
    life.bonds[teamId] = startingBond(life, originTeam(state, person.id, index) === teamId, row.eloBefore ?? person.elo ?? 500, mates);
  }

  // Hitos
  if (life.apps === 0) milestone(life, { ...ref, kind: 'debut', text: `Debutó con ${club} ante ${rival}` });
  const goalsBefore = life.goals;
  life.apps++;
  life.bench = 0;
  if (live && life.rusty > 0) life.rusty--;
  life.goals += goals;
  life.assists += assists;
  if (goals && goalsBefore === 0) milestone(life, { ...ref, kind: 'goal', text: `Primer gol oficial, ante ${rival}` });
  if (goals >= 3) {
    milestone(life, { ...ref, kind: 'haul', text: `${HAUL[Math.min(goals, 5)]} ante ${rival}` });
    if (live) publish(state, `vida-${person.id}-${match.id}-haul`, 'Figuras', `${HAUL[Math.min(goals, 5)]} de ${person.name}`,
      `${person.name} le hizo ${goals} goles a ${rival} con la camiseta de ${club}.`, teamId, person.id, { matchId: match.id, minor: goals < 4 });
  }
  for (const mark of crossed(GOAL_MARKS, goalsBefore, life.goals)) milestone(life, { ...ref, kind: 'goal', text: `Llegó a los ${mark} goles` });
  for (const mark of crossed(APP_MARKS, life.apps - 1, life.apps)) milestone(life, { ...ref, kind: 'apps', text: `Cumplió ${mark} partidos` });
  if (goals && derby) {
    life.derbyGoals += goals;
    if (life.derbyGoals - goals === 0) milestone(life, { ...ref, kind: 'derby', text: `Primer gol en un clásico, ante ${rival}` });
  }
  if (goals) {
    const formerly = (index.stintsByPerson.get(person.id) ?? []).some((s) => s.teamId === opponentId && s.toSeq != null && s.toSeq < seq);
    if (formerly) {
      const old = bondIndex(life.bonds[opponentId] ?? 0);
      const how = old >= 4 ? ' y no lo gritó' : old <= 1 ? ' y se lo gritó en la cara' : '';
      milestone(life, { ...ref, kind: 'exclub', text: `Le convirtió a su ex club, ${rival}${how}` });
    }
  }
  if (row.red && big) milestone(life, { ...ref, kind: 'red', text: `Expulsado en un partido clave ante ${rival}` });

  // Ánimo
  let mood = outcome === 'W' ? 6 : outcome === 'D' ? 1 : -5;
  if (big) mood *= 1.6;
  if (has('cabulero')) mood *= 1.5;
  if (mood < 0 && has('lloron')) mood *= 1.8;
  mood += Math.min(goals, 3) * 5 + Math.min(assists, 3) * 3;
  if (Number.isFinite(rating)) mood += rating >= 8 ? 4 : rating < 5.5 ? -4 : 0;
  if (row.red) mood -= 6;
  if (mood > 0 && has('fiestero')) mood *= 1.3;
  if (has('lider')) mood *= 0.7;
  if (has('tempano')) mood *= 0.4;
  life.lastWin = outcome === 'W';
  const bigName = derby ? 'el clásico' : 'la final';
  const reason = goals >= 3 ? `${HAUL[Math.min(goals, 5)]} ante ${rival}`
    : row.red ? `Lo expulsaron ante ${rival}`
    : big && outcome === 'W' ? `Ganó ${bigName} ante ${rival}`
    : big && outcome === 'L' ? `Perdió ${bigName} ante ${rival}`
    : goals ? `Hizo ${goals === 1 ? 'un gol' : goals + ' goles'} ante ${rival}`
    : outcome === 'W' ? `Victoria ante ${rival}` : outcome === 'L' ? `Derrota ante ${rival}` : `Empate ante ${rival}`;
  shiftMood(life, mood, seq, reason);

  // Vínculo con el club
  let base = 0.3 + (outcome === 'W' ? 0.25 : outcome === 'L' ? -0.15 : 0);
  if (Number.isFinite(rating)) base += rating >= 8 ? 0.8 : rating < 5 && !has('facha') ? -0.8 : 0;
  if ((row.role === GOALKEEPER || row.role === 'defensor') && ga === 0) base += 0.5;
  if (big && outcome === 'W') base += 1;
  let scoring = goals * 1.2 + assists * 0.6 + (derby ? goals * 2 : 0);
  if (has('botinero')) { scoring *= 1.6; base *= 0.6; }
  let gain = base + scoring;
  if (gain > 0 && has('leal')) gain *= 1.4;
  if (gain > 0 && has('trotamundos')) gain *= 0.5;
  // Con la tribuna contenta los jugadores se encariñan más rápido; con la tribuna en contra, más lento.
  const fanMood = live ? state.teams.get(teamId)?.fans?.mood : undefined;
  if (gain > 0 && fanMood !== undefined) gain *= fanMood >= 80 ? 1.25 : fanMood >= 50 ? 1.18 : fanMood >= 20 ? 1.1 : fanMood >= -15 ? 1 : fanMood >= -45 ? 0.9 : fanMood >= -70 ? 0.8 : 0.65;
  if (gain > 0 && has('hijoDelClub') && originTeam(state, person.id, index) === teamId) gain *= 1.2;
  if (row.red) gain -= big ? 6 : 3;
  moveBond(state, person, life, teamId, gain, seq, live, match.id);
  // Declarador: cada clásico, la hinchada rival lo odia un poco más.
  if (derby && has('declarador')) moveBond(state, person, life, opponentId, -4, seq, false, match.id);
}

// rotated: su DT es Rotador (el banco no le baja el ánimo).
function benched(life, seq, rotated = false) {
  life.bench++;
  if (rotated) return;
  const delta = (life.traits.includes('ambicioso') ? -5 : life.traits.includes('lider') ? -2 : -3) * (life.traits.includes('caprichoso') ? 3 : 1) * (life.traits.includes('tempano') ? 0.4 : 1);
  shiftMood(life, delta, seq, life.bench === 1 ? 'Se quedó afuera del equipo' : `${life.bench} partidos sin jugar`);
}

// Se llama después de cada resultado cargado (core/seasons.js).
export function livesAfterMatch(state, match, season) {
  const sides = match.report?.sides;
  const big = bigMatch(state, match, season);
  const derby = rivalryType(state, match.homeId, match.awayId);
  // Índices tomados antes de modificar el estado: cada cambio los invalida.
  const index = state.index();
  const squads = new Map((sides ?? []).map((side) => [side.teamId, membersOf(state, side.teamId)]));
  if (sides && match.result) {
    for (const side of sides) {
      const home = side.teamId === match.homeId;
      const base = { match, season, big, derby, index, teamId: side.teamId, opponentId: home ? match.awayId : match.homeId,
        gf: home ? match.result.home : match.result.away, ga: home ? match.result.away : match.result.home };
      const played = new Set();
      for (const row of side.players) {
        const person = state.persons.get(row.id);
        if (!person) continue;
        played.add(person.id);
        absorb(state, person, lifeOf(state, person), { ...base, player: row }, true);
        state.put('persons', person);
      }
      const seq = match.playedSeq ?? 0;
      for (const person of squads.get(side.teamId)) {
        if (!isPlayerRole(person.role)) continue;
        const life = lifeOf(state, person);
        const healing = healStep(person, life, seq);
        if (played.has(person.id) || seq <= life.lastSeq) { if (healing) state.put('persons', person); continue; }
        life.lastSeq = seq;
        if (!isInjured(person) && !healing) benched(life, seq, !!state.persons.get(side.coach?.id)?.coachLife?.traits?.includes('rotador'));
        state.put('persons', person);
      }
      for (const injury of (match.report.injuries ?? []).filter((i) => i.teamId === side.teamId)) {
        const person = state.persons.get(injury.playerId);
        if (!person) continue;
        applyInjury(state, person, lifeOf(state, person), injury, seq, match.id);
        state.put('persons', person);
      }
    }
  }
  for (const title of titlesDecidedBy(state, season, match)) {
    for (const person of membersOf(state, title.championId)) {
      if (!isPlayerRole(person.role)) continue;
      awardTitle(state, person, lifeOf(state, person), title, true);
      state.put('persons', person);
    }
  }
  if (season.status === 'finished' && season.structure?.kind === 'league' && lastPlayedId(state, season) === match.id) ageSeason(state, season);
}

// ---------- Envejecimiento, declive y retiro ----------
// Cambio del 08/12/2026: antes se cumplía un año por cada liga terminada (solo los que la jugaban) y el retiro
// venía apagado. Ahora se cumple un año por cada año del universo (season.year), también los libres; desde los
// 32 el ELO (y con él la media) baja; y el retiro sigue la tabla de abajo. Todo sin tiradas nuevas en los partidos.

// Probabilidad de retirarse en cada cumpleaños. 42 o más: seguro.
export const RETIRE_TABLE = { 34: 0.03, 35: 0.15, 36: 0.3, 37: 0.5, 38: 0.7, 39: 0.85, 40: 0.95, 41: 0.98 };
// La edad que siente para retirarse: el Precoz se cansa antes; el Inoxidable y el elegido aguantan hasta los 45.
export function retireAge(life) {
  if (hasT(life, 'inoxidable') || hasT(life, 'elegido')) return life.age - 4;
  if (hasT(life, 'eterno')) return life.age - 3;
  if (hasT(life, 'precoz')) return life.age + 2;
  return life.age;
}
// La edad que sienten las piernas (rendimiento y declive): el Añejo la siente dos años más tarde; el elegido no envejece en la cancha.
export function fieldAge(life) {
  if (!life) return undefined;
  if (hasT(life, 'elegido')) return Math.min(life.age, 29);
  if (hasT(life, 'anejo')) return life.age - 2;
  return life.age;
}
export function retireChance(age, mood = 55) {
  if (age < 34) return 0;
  const base = age >= 42 ? 1 : RETIRE_TABLE[age];
  return Math.min(1, base + (mood < 30 ? 0.1 : 0));
}

// ELO que pierde en cada cumpleaños (la media sale del ELO, así que baja junto).
const DECLINE = { 32: 10, 33: 15, 34: 20, 35: 30, 36: 40 };
export const birthdayEloLoss = (age) => (age < 32 ? 0 : DECLINE[age] ?? 50);

// En los partidos, desde los 32: lo que gana de ELO se achica y lo que pierde crece (8 % por año, tope 50 %).
export function agedEloChange(age, delta) {
  if (!Number.isFinite(age) || age < 32 || !delta) return delta;
  const f = 0.08 * (age - 31);
  return Math.round(delta * (delta > 0 ? Math.max(0.5, 1 - f) : Math.min(1.5, 1 + f)) * 100) / 100;
}

function ageSeason(state, season) {
  const year = Number.isInteger(season.year) ? season.year : null;
  // Sin año (universos muy viejos): como antes, solo los que jugaron esta liga.
  const people = year === null
    ? season.participantIds.flatMap((teamId) => (state.teams.get(teamId) ? membersOf(state, teamId) : []))
    : [...state.persons.values()];
  for (const person of people) {
    if (!isPlayerRole(person.role) || person.retired || person.archived || isEternal(state, person)) continue;
    const life = lifeOf(state, person);
    const done = year === null ? life.aged.includes(season.id) : (life.agedYear ?? -Infinity) >= year || life.aged.includes(season.id);
    if (done) {
      if (life.retirePending) maybeRetire(state, person, life);
      continue;
    }
    if (year !== null) life.agedYear = year;
    life.aged = [...life.aged, season.id].slice(-40);
    if (hasT(life, 'cometa') && (life.comet ?? 3) > 0) life.comet = (life.comet ?? 3) - 1;
    // Peter Pan: cumple años cada dos temporadas.
    const skip = hasT(life, 'peterPan') && (life.pp = !life.pp);
    if (skip) { state.put('persons', person); continue; }
    life.age++;
    state.put('persons', person);
    const loss = birthdayEloLoss(fieldAge(life));
    if (loss && typeof person.elo === 'number') adjustElo(state, 'player', person.id, -loss);
    maybeRetire(state, person, life);
  }
}

function maybeRetire(state, person, life) {
  if (state.meta.config.retirement !== true || person.retired || isEternal(state, person)) return;
  if (!life.retirePending) {
    const chance = retireChance(retireAge(life), life.mood);
    if (!chance) return;
    const rng = createRng(`${state.meta.seed}|${person.id}|retiro|${life.age}`);
    if (rng.next() >= chance) return;
  }
  // Si el club quedaría incompleto (es su único arquero o su único jugador de campo), el retiro queda decidido.
  // Al cerrar la liga, core/decisions.js (replaceRetiring) sube un juvenil para ese puesto y lo retira.
  if (incompleteAfterLeaving(state, person.id)) {
    if (!life.retirePending) { life.retirePending = true; state.put('persons', person); }
    return;
  }
  retireNow(state, person, life);
}

// Cuelga los botines ya (con club o libre). No mira la probabilidad: eso lo decide maybeRetire.
export function retireNow(state, person, life = lifeOf(state, person)) {
  delete life.retirePending;
  const stint = activeStintOf(state, person.id);
  const club = stint ? state.teams.get(stint.teamId)?.name ?? 'su club' : null;
  if (stint) closeStint(state, stint, 'retired');
  person.retired = true;
  milestone(life, { seq: stint?.toSeq ?? state.meta.seq, kind: 'retired', teamId: stint?.teamId ?? null, text: club ? `Se retiró a los ${life.age} años, en ${club}` : `Se retiró a los ${life.age} años, sin club` });
  state.put('persons', person);
  publish(state, `vida-${person.id}-retiro`, 'Figuras', `${person.name} cuelga los botines`,
    club ? `A los ${life.age} años, ${person.name} se despide del fútbol. Su último club fue ${club}.` : `A los ${life.age} años y sin club, ${person.name} anuncia que deja el fútbol.`,
    stint?.teamId ?? null, person.id, { minor: !Object.values(life.bonds).some((b) => bondIndex(b) >= 6) });
}

// Universos viejos con el retiro sin configurar: cuántos veteranos (38 o más) siguen en carrera.
export function veteransWaiting(state) {
  if (state.meta.config.retirement !== undefined) return 0;
  let n = 0;
  for (const p of state.persons.values()) if (isPlayerRole(p.role) && !p.retired && !p.archived && (p.life?.age ?? 0) >= 38) n++;
  return n;
}

// Se llama cuando un jugador llega a un club (alta o fichaje).
export function noteJoin(state, person, teamId, { fresh = false } = {}) {
  if (!isPlayerRole(person.role)) return;
  const life = lifeOf(state, person, { fresh });
  if (life.bonds[teamId] === undefined) life.bonds[teamId] = initialBond(state, person, teamId, life);
  state.put('persons', person);
}

// Se llama antes de mover a un jugador de club: irse al rival rompe el vínculo con la hinchada.
export function noteMove(state, person, fromTeamId, toTeamId) {
  if (!isPlayerRole(person.role) || !fromTeamId || !toTeamId) return;
  const life = lifeOf(state, person);
  life.request = null;
  life.feud = null;
  const type = rivalryType(state, fromTeamId, toTeamId);
  const seq = state.meta.seq;
  const from = state.teams.get(fromTeamId)?.name ?? 'su ex club', to = state.teams.get(toTeamId)?.name ?? 'su nuevo club';
  const boomerang = life.traits.includes('bumeran');
  if (type && boomerang) {
    milestone(life, { seq, kind: 'move', teamId: toTeamId, text: `Dejó ${from} y llegó a ${to}, el rival… y en ${from} lo siguen queriendo` });
  } else if (type) {
    const hit = (type === 'principal' ? 120 : 70) * (life.traits.includes('leal') ? 1.3 : 1);
    milestone(life, { seq, kind: 'traitor', teamId: fromTeamId, text: `Se fue de ${from} al rival ${to}` });
    moveBond(state, person, life, fromTeamId, -hit, seq, true);
    if (life.traits.includes('mercenario')) {
      // El mercenario que se va al rival por plata: para su ex hinchada pasa a ser basura, sin vuelta atrás.
      moveBond(state, person, life, fromTeamId, Math.min(0, -100 - (life.bonds[fromTeamId] ?? 0)), seq, true);
      const fromTeam = state.teams.get(fromTeamId);
      if (fromTeam?.fans) { fromTeam.fans.mood = Math.max(-100, fromTeam.fans.mood - 6); state.put('teams', fromTeam); }
      publish(state, `vida-${person.id}-${fromTeamId}-${toTeamId}-basura`, 'Tribunas', `"${person.name} es basura": furia en ${from}`,
        `Se fue a ${to}, el rival, detrás de la plata. En la tribuna de ${from} colgaron una bandera: su nombre tachado.`, fromTeamId, person.id);
    } else publish(state, `vida-${person.id}-${fromTeamId}-${toTeamId}-traicion`, 'Mercado', `${person.name} cruza la vereda`,
      `${person.name} deja ${from} y firma con ${to}, su rival. En ${from} no se lo van a perdonar.`, toTeamId, person.id);
  } else {
    milestone(life, { seq, kind: 'move', teamId: toTeamId, text: `Dejó ${from} y llegó a ${to}` });
  }
  // Bumerán: si vuelve a un club donde ya jugó, lo reciben como mínimo Querido.
  if (boomerang && life.bonds[toTeamId] !== undefined) life.bonds[toTeamId] = Math.max(life.bonds[toTeamId], BOND_LEVELS[4].min);
  const bigger = (state.teams.get(toTeamId)?.elo ?? 0) > (state.teams.get(fromTeamId)?.elo ?? 0);
  if (life.traits.includes('ambicioso')) shiftMood(life, bigger ? 12 : -6, seq, bigger ? `Cumplió el sueño de llegar a ${to}` : `No le gustó bajar de nivel en ${to}`);
  state.put('persons', person);
}

// ---------- Efecto en los partidos (mínimo) ----------
export function ageCurve(age) {
  if (age <= 20) return -0.5;
  if (age <= 23) return -0.2;
  if (age <= 30) return 0;
  if (age <= 32) return -0.2;
  if (age <= 34) return -0.45;
  if (age <= 36) return -0.75;
  return -1.1;
}

// Factor de forma entre -1,6 y 1,4 (los rasgos especiales y los poderes pueden pasarse). Los jugadores eternos dependen solo de su suerte.
// ctx: { big, home (true local · false visitante · undefined neutral), opponentId }.
const WILD = ['mago', 'caos', 'dosCaras', 'cometa', 'elegido', 'asesino'];
// ctx.progress: cuánto va de la temporada (0 a 1) · ctx.final: final o partido decisivo (no clásico).
export function formFactor(state, person, { big = false, home, opponentId, progress, final = false } = {}) {
  if (isEternal(state, person)) return 0;
  const life = lifeOf(state, person);
  const has = (k) => life.traits.includes(k);
  let traits = has('vendeHumo') ? -0.3 : 0;
  if (big && has('muneco')) traits += 0.8;
  if (big && has('pechoFrio')) traits -= 0.8;
  if (has('fiestero') && life.mood >= 80) traits -= 0.4;
  if (life.rusty > 0) traits -= 0.3; // falta de ritmo después de una lesión
  if (has('localista') && home !== undefined) traits += home ? 0.35 : -0.35;
  if (has('precoz') && life.age <= 21) traits += 0.5;
  if (has('pulpo') && person.role === GOALKEEPER) traits += 0.6;
  if (has('nostalgico') && opponentId && (state.index().stintsByPerson.get(person.id) ?? []).some((s) => s.teamId === opponentId && s.toSeq != null)) traits += 0.5;
  if (has('dosCaras')) traits += life.apps % 2 === 0 ? 1 : -1;
  if (big && has('mago')) traits += 1.6;
  if (has('caos')) traits += createRng(`${state.meta.seed}|${person.id}|caos|${life.apps}`).next() < 0.5 ? -1.5 : 1.7;
  if (has('cometa')) traits += (life.comet ?? 3) > 0 ? 1.6 : -0.2;
  if (has('diesel') && progress !== undefined) traits += progress < 0.34 ? -0.4 : progress > 0.66 ? 0.4 : 0;
  if (has('comilon') && life.mood < 40) traits -= 0.4;
  if (has('cabuleroExtremo') && life.lastWin) traits += 0.8;
  if (has('asesino') && final) traits += 1.8;
  const wild = WILD.some(has);
  let mood = 0.6 * (life.mood - 55) / 45;
  if (has('elegido')) { mood = Math.max(0, mood); traits += 1.4; }
  // Poderes: bendecido o maldito, el efecto es fuerte.
  const spell = life.spell?.matches > 0 ? life.spell.kind : null;
  if (spell === 'bless') traits += 1.4;
  if (spell === 'curse') traits -= 1.4;
  const loose = spell || wild;
  return round1(clamp(mood + ageCurve(fieldAge(life)) + traits, loose ? -3 : -1.6, loose ? 2.8 : 1.4));
}
export const cardFactor = (person) => (hasT(person.life, 'calenton') ? 1.6 : hasT(person.life, 'caballero') ? 0.35 : 1) * (hasT(person.life, 'pegador') ? 1.5 : 1);
export const isMufa = (person) => !!person.life?.traits?.includes('mufa') || (person.life?.spell?.kind === 'curse' && person.life.spell.matches > 0);
export const isTalisman = (person) => hasT(person.life, 'talisman');

// ---------- Favoritos ----------
export const favoritesOf = (state) => state.meta.favorites ?? [];
export const isFavorite = (state, id) => favoritesOf(state).includes(id);
export function toggleFavorite(state, id) {
  const list = favoritesOf(state);
  state.meta.favorites = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  state.touchMeta();
  return state.meta.favorites.includes(id);
}

// Novedades de los favoritos: sus hitos, de lo más reciente a lo más viejo.
export function favoritesFeed(state, limit = 40) {
  const items = [];
  for (const id of favoritesOf(state)) {
    const person = state.persons.get(id);
    for (const m of person?.life?.milestones ?? []) items.push({ ...m, personId: id, type: 'milestone' });
    for (const m of person?.coachLife?.milestones ?? []) items.push({ ...m, personId: id, type: 'milestone' });
  }
  return items.sort((a, b) => b.seq - a.seq).slice(0, limit);
}

// Némesis: un jugador del mismo puesto en el clásico rival de su club (o, si no hay, en un clásico
// secundario). Entre varios, el que más veces enfrentó; si empatan, el de más ELO.
export function nemesisOf(state, personId) {
  const person = state.persons.get(personId);
  const team = teamOf(state, personId);
  if (!person || !team || !isPlayerRole(person.role)) return null;
  const principal = team.principalId ?? [...state.teams.values()].find((t) => t.principalId === team.id)?.id ?? null;
  const secondaries = rivalryIndex(state).secondaries.get(team.id) ?? [];
  const rivals = [principal, ...secondaries].filter((id, i, all) => id && id !== team.id && all.indexOf(id) === i && !state.teams.get(id)?.archived);
  const logs = historyIndex(state).byPlayer.get(personId) ?? [];
  for (const rivalId of rivals) {
    const candidates = membersOf(state, rivalId).filter((p) => p.role === person.role);
    if (!candidates.length) continue;
    const duels = new Map();
    for (const log of logs) {
      if (log.opponentId !== rivalId) continue;
      const side = log.match.report?.sides?.find((s) => s.teamId === rivalId);
      for (const p of side?.players ?? []) {
        if (!candidates.some((c) => c.id === p.id)) continue;
        const d = duels.get(p.id) ?? { played: 0, won: 0, lost: 0 };
        d.played++;
        if (log.gf > log.ga) d.won++;
        else if (log.gf < log.ga) d.lost++;
        duels.set(p.id, d);
      }
    }
    const pick = candidates.slice().sort((a, b) => (duels.get(b.id)?.played ?? 0) - (duels.get(a.id)?.played ?? 0) || (b.elo ?? 0) - (a.elo ?? 0) || a.name.localeCompare(b.name, 'es'))[0];
    return { id: pick.id, teamId: rivalId, kind: rivalId === principal ? 'principal' : 'secundario', duels: duels.get(pick.id) ?? { played: 0, won: 0, lost: 0 } };
  }
  return null;
}

// ---------- Relaciones ----------
// Se calculan desde el historial: dupla (con quién más se combina en goles), víctima favorita
// (el club al que más le convirtió) y némesis (ver nemesisOf).
export function relationsOf(state, personId) {
  const logs = historyIndex(state).byPlayer.get(personId) ?? [];
  const partners = new Map(), victims = new Map();
  const bump = (map, key, n = 1) => map.set(key, (map.get(key) ?? 0) + n);
  for (const log of logs) {
    if (log.player.goals) bump(victims, log.opponentId, log.player.goals);
    for (const e of log.match.report?.events ?? []) {
      if (e.type !== 'goal' || !e.assistId) continue;
      if (e.playerId === personId) bump(partners, e.assistId);
      else if (e.assistId === personId) bump(partners, e.playerId);
    }
  }
  const top = (map, min) => {
    let best = null;
    for (const [id, n] of map) if (n >= min && (!best || n > best.n)) best = { id, n };
    return best;
  };
  const person = state.persons.get(personId);
  const bonds = Object.entries(person?.life?.bonds ?? {}).filter(([id]) => state.teams.get(id));
  return {
    duo: top(partners, 3), victim: top(victims, 3), nemesis: nemesisOf(state, personId),
    hatedAt: bonds.filter(([, v]) => bondIndex(v) <= 1).map(([id]) => id),
    feud: person?.life?.feud ?? null,
  };
}

// ---------- Lesiones ----------
// Después de cada partido, cada jugador que lo jugó puede quedar lesionado (sorteo aparte, sin tocar
// la secuencia del partido). Se pierde una cantidad de partidos de su club y vuelve sin ritmo.
// Los jugadores eternos (clubes de jugador único) no se lesionan.
export const injuriesEnabled = (state) => state.meta.config.injuries !== false;
const INJURY_BASE = 0.016;
export const INJURY_TYPES = [
  { severity: 'leve', name: 'Golpe en la rodilla', min: 1, max: 1 },
  { severity: 'leve', name: 'Contractura en el gemelo', min: 1, max: 2 },
  { severity: 'leve', name: 'Esguince leve de tobillo', min: 1, max: 2 },
  { severity: 'leve', name: 'Sobrecarga muscular', min: 1, max: 2 },
  { severity: 'media', name: 'Desgarro en el isquiotibial', min: 3, max: 6 },
  { severity: 'media', name: 'Distensión en el aductor', min: 2, max: 4 },
  { severity: 'media', name: 'Esguince de tobillo', min: 3, max: 5 },
  { severity: 'media', name: 'Pubalgia', min: 4, max: 7 },
  { severity: 'grave', name: 'Rotura de ligamentos cruzados', min: 15, max: 24 },
  { severity: 'grave', name: 'Fractura de peroné', min: 10, max: 16 },
  { severity: 'grave', name: 'Rotura del tendón de Aquiles', min: 14, max: 22 },
  { severity: 'grave', name: 'Lesión de menisco', min: 8, max: 12 },
];

export const isInjured = (person) => (person.life?.injury?.remaining ?? 0) > 0;

export function injuryRisk(state, person) {
  if (isEternal(state, person)) return 0;
  const life = lifeOf(state, person);
  let risk = INJURY_BASE;
  const age = fieldAge(life);
  if (age >= 34) risk *= 1.8;
  else if (age >= 31) risk *= 1.4;
  if (life.traits.includes('inoxidable') || life.traits.includes('elegido') || life.traits.includes('fantasma')) return 0;
  if (life.traits.includes('calenton')) risk *= 1.3;
  if (life.traits.includes('fiestero')) risk *= 1.2;
  if (life.traits.includes('guerrero')) risk *= 0.5;
  if (life.traits.includes('cristal')) risk *= 2;
  if (life.rusty > 0) risk *= 1.3; // recién vuelto de una lesión
  if (life.spell?.matches > 0) risk *= life.spell.kind === 'curse' ? 4 : 0.2;
  return risk;
}

// Sortea las lesiones de un partido. players: filas del informe; devuelve [{ playerId, teamId, minute, name, severity, matches }].
export function rollInjuries(state, match, sides) {
  if (!injuriesEnabled(state)) return [];
  // Misma semilla que el partido (no depende del identificador interno), con su propio sorteo.
  const rng = createRng([state.meta.seed, match.seasonId, match.stage, match.matchday, match.homeId, match.awayId, match.leg ?? '', 'lesiones'].join('|'));
  const out = [];
  for (const side of sides) {
    for (const row of side.players) {
      const person = state.persons.get(row.id);
      const share = (row.minutes ?? 90) / 90;
      if (!person || rng.next() >= injuryRisk(state, person) * share * (side.tune?.injury ?? 1)) continue;
      const roll = rng.next() + (lifeOf(state, person).age >= 32 ? 0.08 : 0);
      const severity = roll < 0.6 ? 'leve' : roll < 0.92 ? 'media' : 'grave';
      const options = INJURY_TYPES.filter((t) => t.severity === severity);
      const type = options[rng.int(options.length)];
      out.push({ playerId: row.id, teamId: side.teamId, minute: 1 + rng.int(row.minutes ?? 90), name: type.name, severity,
        matches: type.min + rng.int(type.max - type.min + 1) });
    }
  }
  return out;
}

export function applyInjury(state, person, life, injury, seq, matchId) {
  life.injury = { name: injury.name, severity: injury.severity, remaining: injury.matches, total: injury.matches, seq, matchId };
  const hit = (injury.severity === 'grave' ? -15 : injury.severity === 'media' ? -8 : -4) * (life.traits.includes('lloron') ? 1.5 : 1);
  shiftMood(life, hit, seq, `${injury.name}: ${injury.matches === 1 ? 'un partido' : injury.matches + ' partidos'} afuera`);
  if (injury.severity !== 'leve') milestone(life, { seq, kind: 'injury', teamId: injury.teamId, matchId, text: `${injury.name}: ${injury.matches} partidos afuera` });
  if (injury.severity === 'grave') {
    const club = state.teams.get(injury.teamId)?.name ?? 'su club';
    publish(state, `vida-${person.id}-lesion-${seq}`, 'Parte médico', `Golpe para ${club}: se lesionó ${person.name}`,
      `${person.name} sufrió una ${injury.name.toLowerCase()} y estará afuera alrededor de ${injury.matches} partidos.`, injury.teamId, person.id,
      { minor: true });
  }
}

function healStep(person, life, seq) {
  const injury = life.injury;
  if (!injury || injury.remaining <= 0 || injury.seq >= seq) return false;
  injury.remaining--;
  if (injury.remaining > 0) return true;
  life.rusty = injury.total >= 6 ? 3 : injury.total >= 3 ? 2 : 1;
  shiftMood(life, 6, seq, `Recuperado de ${injury.name.toLowerCase()}`);
  if (injury.severity !== 'leve') milestone(life, { seq, kind: 'recovered', text: `Volvió a estar disponible tras ${injury.total} partidos afuera` });
  life.injury = null;
  return true;
}
