import { HOME_ADVANTAGE_ELO, isPlayerRole } from './constants.js';
import { expectedScore } from './elo.js';
import { rivalryType } from './rivalries.js';
import { seasonTitles, countedTitles } from './titles.js';
import { matchQuality } from './matchQuality.js';
import { divisionLevels } from './divisions.js';
import { lastPlayedId, bondIndex } from './lives.js';
import { publish } from './press.js';
import { importanceOf, titleImportance } from './importance.js';

// ---------- Hinchada viva ----------
// Cada club tiene el humor de su hinchada: un número de -100 a 100 que se mueve con los resultados
// comparados con lo que se esperaba (según el ELO), los clásicos, las finales, los títulos, los descensos,
// las rachas, el espectáculo y el mercado (vender a un ídolo, traer a alguien odiado).
// Se guarda en team.fans = { mood, notes, streak }. Los clubes sin registro arrancan Indiferentes.

export const FAN_LEVELS = [
  { id: 'crisis', label: 'Crisis', emoji: '🔥', min: -Infinity, crowd: 0.7, growth: 0.8, pressure: 1.6, bond: 0.65 },
  { id: 'harta', label: 'Harta', emoji: '😤', min: -70, crowd: 0.8, growth: 0.88, pressure: 1.35, bond: 0.8 },
  { id: 'enojada', label: 'Enojada', emoji: '😠', min: -45, crowd: 0.9, growth: 0.95, pressure: 1.15, bond: 0.9 },
  { id: 'indiferente', label: 'Indiferente', emoji: '😐', min: -15, crowd: 1, growth: 1, pressure: 1, bond: 1 },
  { id: 'feliz', label: 'Feliz', emoji: '😄', min: 20, crowd: 1.06, growth: 1.04, pressure: 0.9, bond: 1.1 },
  { id: 'euforica', label: 'Eufórica', emoji: '🥳', min: 50, crowd: 1.1, growth: 1.06, pressure: 0.85, bond: 1.18 },
  { id: 'extasiada', label: 'Extasiada', emoji: '🤩', min: 80, crowd: 1.15, growth: 1.08, pressure: 0.8, bond: 1.25 },
];
// Empuje de la tribuna en la cancha (fuerza del local), de Crisis a Extasiada.
const CROWD_EDGE = { crisis: -0.01, harta: -0.0066, enojada: -0.0033, indiferente: 0, feliz: 0.0033, euforica: 0.005, extasiada: 0.0066 };
// El Éxtasis no se alcanza con resultados sueltos: solo ganando una competición Máxima o títulos seguidos.
export const ECSTASY = 80;
const RUN_WINDOW = 45; // partidos entre un título y otro para que cuenten como "seguidos"
const REST = 10;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round1 = (n) => Math.round(n * 10) / 10 || 0;

export function fanLevelIndex(mood) {
  let index = 0;
  FAN_LEVELS.forEach((level, i) => { if (mood >= level.min) index = i; });
  return index;
}
export const fanLevel = (mood) => FAN_LEVELS[fanLevelIndex(mood)];
export const fansOf = (team) => team?.fans ?? { mood: REST, notes: [], streak: 0 };
export const teamFanLevel = (team) => fanLevel(fansOf(team).mood);
// Progreso dentro del rango total (0 a 1), solo para mostrar.
export const fanMeter = (mood) => (clamp(mood, -100, 100) + 100) / 200;

function note(fans, seq, text, delta) {
  // Una racha que sigue reemplaza a su motivo anterior ("4 derrotas seguidas" → "5 derrotas seguidas").
  const streak = /seguid[oa]s$/;
  if (streak.test(text) && streak.test(fans.notes[0]?.text ?? '')) fans.notes.shift();
  fans.notes.unshift({ seq, text, delta: round1(delta) });
  fans.notes.length = Math.min(fans.notes.length, 6);
}

// Cambia el humor y avisa si llegó a un extremo (Extasiada o Crisis).
export function shiftFans(state, team, delta, seq, text, { ecstasy = false } = {}) {
  const fans = team.fans ?? (team.fans = { mood: REST, notes: [], streak: 0 });
  const before = fanLevelIndex(fans.mood);
  if (ecstasy) fans.ecstasy = true;
  let mood = clamp(fans.mood + delta, -100, 100);
  if (ecstasy) mood = Math.max(mood, 88);
  if (mood < ECSTASY) fans.ecstasy = false;
  else if (!fans.ecstasy) mood = ECSTASY - 0.1; // sin una gesta, la alegría tiene techo: Eufórica
  fans.mood = round1(mood);
  if (text) note(fans, seq, text, delta);
  const after = fanLevelIndex(fans.mood);
  if (after !== before && (after === 0 || after === FAN_LEVELS.length - 1)) {
    const level = FAN_LEVELS[after];
    publish(state, `hinchada-${team.id}-${level.id}-${seq}`, 'Tribunas',
      after === 0 ? `Crisis en ${team.name}: la hinchada explotó` : `${team.name}: la hinchada está en éxtasis`,
      after === 0 ? `Los hinchas de ${team.name} están furiosos. ${text ?? ''}` : `Los hinchas de ${team.name} viven el momento más feliz de su vida. ${text ?? ''}`,
      team.id, null, after === 0 ? { minor: true } : null);
  }
  state.put('teams', team);
  return fans;
}

function isFinal(season, match) {
  const rounds = season?.structure?.rounds;
  return match.stage === 'knockout' && !!rounds?.length && match.round === rounds.length - 1;
}

// Cuánto cambia el humor de un club por un partido. Exportado para probarlo.
export function matchFanDelta(state, match, season, teamId) {
  const home = teamId === match.homeId;
  const team = state.teams.get(teamId), rival = state.teams.get(home ? match.awayId : match.homeId);
  const gf = home ? match.result.home : match.result.away, ga = home ? match.result.away : match.result.home;
  // Los penales definen quién avanza: para la hinchada cuenta como victoria o derrota a medias.
  const pens = match.result.pens ? (home ? match.result.pens.home - match.result.pens.away : match.result.pens.away - match.result.pens.home) : 0;
  const actual = gf > ga ? 1 : gf < ga ? 0 : pens > 0 ? 0.75 : pens < 0 ? 0.25 : 0.5;
  const eloOf = (t, isHome) => (t?.elo ?? 500) + (isHome && !match.neutral ? HOME_ADVANTAGE_ELO : 0);
  const expected = expectedScore(eloOf(team, home), eloOf(rival, !home));
  const surprise = actual - expected;
  const derby = match.report?.rivalry?.type ?? rivalryType(state, match.homeId, match.awayId);
  let delta = surprise * 22;
  if (derby) delta *= derby === 'principal' ? 2 : 1.4;
  if (isFinal(season, match)) delta *= 1.5;
  delta *= importanceOf(state, season.competitionId).match; // un partido de Libertadores pesa más que uno de una copita
  if (gf - ga >= 3) delta += 3;
  if (ga - gf >= 3) delta -= 4;
  const q = matchQuality(state, match);
  if (q?.score >= 8.5) delta += 2;
  else if (q && q.score < 4.5) delta -= 2;
  const rivalName = rival?.name ?? 'el rival';
  const reason = derby && actual > 0.5 ? `Ganamos el clásico contra ${rivalName}`
    : derby && actual < 0.5 ? `Perdimos el clásico contra ${rivalName}`
    : isFinal(season, match) && actual < 0.5 ? `Perdimos la final contra ${rivalName}`
    : gf - ga >= 3 ? `Goleada a ${rivalName}`
    : ga - gf >= 3 ? `Nos golearon: ${rivalName}`
    : surprise >= 0.45 ? `Batacazo ante ${rivalName}`
    : surprise <= -0.45 ? `Papelón ante ${rivalName}`
    : actual > 0.5 ? `Victoria ante ${rivalName}` : actual < 0.5 ? `Derrota ante ${rivalName}` : `Empate con ${rivalName}`;
  return { delta, reason, actual };
}

// Se llama después de cada resultado cargado (core/seasons.js).
export function fansAfterMatch(state, match, season) {
  if (!match.result) return;
  const seq = match.playedSeq ?? state.meta.seq;
  for (const teamId of [match.homeId, match.awayId]) {
    const team = state.teams.get(teamId);
    if (!team || team.archived) continue;
    const fans = team.fans ?? (team.fans = { mood: REST, notes: [], streak: 0 });
    const { delta, reason, actual } = matchFanDelta(state, match, season, teamId);
    fans.streak = actual > 0.5 ? Math.max(1, fans.streak + 1) : actual < 0.5 ? Math.min(-1, fans.streak - 1) : 0;
    if (fans.sinceTitle != null) fans.sinceTitle += 1; // partidos desde el último título (sin título, no se cuenta)
    let extra = 0, text = reason;
    if (fans.streak >= 3) { extra += 2; if (fans.streak >= 4) text = `${fans.streak} triunfos seguidos`; }
    if (fans.streak <= -3) { extra -= 3; if (fans.streak <= -4) text = `${-fans.streak} derrotas seguidas`; }
    // Con el tiempo la gente se calma: vuelve de a poco a su punto de reposo.
    const calm = (REST - fans.mood) * 0.05;
    shiftFans(state, team, delta + extra + calm, seq, text);
  }
  // Títulos definidos en este partido
  for (const title of countedTitles(state, season)) {
    if (!title.championId) continue;
    if (title.awardMatchId ? title.awardMatchId !== match.id : lastPlayedId(state, season) !== match.id) continue;
    const champion = state.teams.get(title.championId);
    if (!champion) continue;
    const imp = titleImportance(state, title);
    const fans = champion.fans ?? (champion.fans = { mood: REST, notes: [], streak: 0 });
    // Títulos seguidos: el segundo (o más) antes de que pase una temporada. Las copas Menores no cuentan.
    if (imp.level >= 2 && fans.titleMatch !== match.id) { // dos títulos en el mismo partido cuentan como uno
      fans.titleRun = fans.sinceTitle != null && fans.sinceTitle <= RUN_WINDOW ? (fans.titleRun ?? 1) + 1 : 1;
      fans.sinceTitle = 0;
      fans.titleMatch = match.id;
    }
    const run = imp.level >= 2 ? fans.titleRun : 1;
    const name = state.competitions.get(title.competitionId)?.name ?? 'la copa';
    const text = imp.ecstasy ? `¡Campeones de ${name}! ¡La gloria máxima!` : run >= 2 ? `¡Campeones de ${name}! ¡${run} títulos al hilo!` : `¡Campeones de ${name}!`;
    shiftFans(state, champion, imp.fans + (run >= 2 ? 10 : 0), title.finishedSeq ?? seq, text, { ecstasy: imp.ecstasy || run >= 2 });
  }
  // Eliminación en una serie
  const tie = match.tieId && state.ties.get(match.tieId);
  if (tie?.winnerId && !tie.fansDone && !tie.third) { // perder el tercer puesto no es quedar afuera: ya estaban eliminados
    const loserId = tie.a === tie.winnerId ? tie.b : tie.a;
    const loser = state.teams.get(loserId);
    const final = season.structure?.rounds && tie.round === season.structure.rounds.length - 1;
    const level = importanceOf(state, season.competitionId).level;
    if (loser) shiftFans(state, loser, final ? -(3 * level + 1) : -(1.5 * level + 0.5), seq, final ? 'Se nos escapó la copa en la final' : `Quedamos afuera de ${state.competitions.get(season.competitionId)?.name ?? 'la copa'}`);
    tie.fansDone = true;
    state.put('ties', tie);
  }
  // Cierre de una liga: descensos y ascensos
  if (season.status === 'finished' && season.structure?.kind === 'league' && lastPlayedId(state, season) === match.id) {
    const order = season.finalOrder ?? [];
    const down = season.config.relegateCount > 0 ? order.slice(-season.config.relegateCount) : [];
    for (const id of down) { const t = state.teams.get(id); if (t) shiftFans(state, t, -35, seq, 'Nos fuimos al descenso'); }
    const levels = divisionLevels(state);
    const at = levels.findIndex((l) => l.id === season.competitionId);
    if (at > 0 && levels[at].up > 0) {
      for (const id of order.slice(0, levels[at].up)) { const t = state.teams.get(id); if (t) shiftFans(state, t, 30, seq, '¡Ascendimos!'); }
    }
  }
}

// Mercado: vender a un ídolo duele; traer a alguien que la hinchada odia, también.
export function fansOnMove(state, person, fromTeamId, toTeamId) {
  if (!isPlayerRole(person.role)) return;
  const bonds = person.life?.bonds ?? {};
  const seq = state.meta.seq;
  const from = fromTeamId && state.teams.get(fromTeamId);
  if (from && bonds[fromTeamId] !== undefined && bondIndex(bonds[fromTeamId]) >= 6) {
    shiftFans(state, from, bondIndex(bonds[fromTeamId]) >= 7 ? -18 : -12, seq, `Se fue ${person.name}, nuestro ídolo`);
  }
  const to = toTeamId && state.teams.get(toTeamId);
  if (to && bonds[toTeamId] !== undefined && bondIndex(bonds[toTeamId]) <= 1) {
    shiftFans(state, to, -8, seq, `Trajeron a ${person.name}, a quien no queremos`);
  }
}

// Ventaja de local según el humor de la tribuna, entre -0,007 y +0,01 antes de aplicar el ajuste de nivel.
export function crowdEdge(team) {
  if (!team?.fans) return 0;
  return CROWD_EDGE[fanLevel(team.fans.mood).id] ?? 0;
}
