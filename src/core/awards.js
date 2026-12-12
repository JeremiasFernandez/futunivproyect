// Premios individuales y resumen del año (el «Wrapped»).
// Cuando terminan todas las temporadas de un año, se calcula una sola vez lo que pasó: Balón de Oro (con sus
// 5 candidatos y las chances de cada uno), Bota de Oro, Guante de Oro, DT del año, Revelación y las tarjetas
// del resumen. Todo queda guardado en state.meta.awards[año], con los nombres de ese momento, para poder
// volver a verlo aunque después cambien los planteles. El ganador del Balón de Oro se sortea con la semilla
// del universo: la misma partida da siempre el mismo resultado.
import { createRng } from './prng.js';
import { isPlayerRole } from './constants.js';
import { historyIndex, statsByEntity, playerTotals } from './statistics.js';
import { countedTitles } from './titles.js';
import { importanceOf } from './importance.js';
import { shownTeamElo } from './elo.js';
import { lifeOf } from './lives.js';
import { yearOf, currentYear } from './years.js';
import { yearStatus, yearSummary } from './calendar.js';
import { universeRecords } from './records.js';

export const AWARD_KINDS = {
  ballon: { emoji: '🏆', label: 'Balón de Oro' },
  boot: { emoji: '👟', label: 'Bota de Oro' },
  glove: { emoji: '🧤', label: 'Guante de Oro' },
  coach: { emoji: '📋', label: 'DT del año' },
  rookie: { emoji: '🌱', label: 'Revelación del año' },
};
export const ROOKIE_AGE = 21;
// Peso de cada puesto en el Balón de Oro: el favorito (mejor nota) gana unas 7 u 8 de cada 10 veces, pero el 4.º
// o el 5.º todavía pueden dar el batacazo.
const RANK_WEIGHT = [1, 0.24, 0.12, 0.07, 0.05];

export const ballonName = (state) => `Balón de Oro de ${state.meta.name}`;
export const awardLabel = (state, kind) => (kind === 'ballon' ? ballonName(state) : AWARD_KINDS[kind].label);
export const awardsOf = (state) => state.meta.awards ?? {};

const round1 = (v) => Math.round(v * 10) / 10;
const sum = (list, read) => list.reduce((t, x) => t + read(x), 0);
const personName = (state, id, fallback = '—') => state.persons.get(id)?.name ?? fallback;
const teamName = (state, id) => state.teams.get(id)?.name ?? '—';

// ---------- ¿Terminó el año? ----------
function yearDone(state, Y) {
  const seasons = [...state.seasons.values()].filter((s) => yearOf(s) === Y);
  if (!seasons.some((s) => s.status === 'finished') || seasons.some((s) => s.status === 'active')) return false;
  const status = yearStatus(state);
  if (status.rows.length && status.year === Y) return status.done;
  return seasons.every((s) => s.status !== 'setup' || !s.participantIds?.length || Y < currentYear(state));
}

// Años terminados que todavía no tienen premios. Los universos que ya existían empiezan a premiar desde el año
// en el que estaban al llegar esta versión (no se inventan premios de años viejos).
export function pendingAwardYears(state) {
  const from = state.meta.awardsFrom ?? currentYear(state);
  const given = awardsOf(state);
  const out = [];
  for (let Y = from; Y <= currentYear(state); Y++) if (!given[Y] && yearDone(state, Y)) out.push(Y);
  return out;
}

// Marca desde qué año se premia (una sola vez por universo).
export function ensureAwardsStart(state) {
  if (state.meta.awardsFrom != null) return false;
  state.meta.awardsFrom = currentYear(state);
  state.meta.awards ??= {};
  state.touchMeta();
  return true;
}

// ---------- Datos del año ----------
function yearRange(state, Y) {
  const seasons = [...state.seasons.values()];
  const mine = seasons.filter((s) => yearOf(s) === Y);
  const before = seasons.filter((s) => yearOf(s) < Y && s.finishedSeq != null);
  return {
    from: before.length ? Math.max(...before.map((s) => s.finishedSeq)) : 0,
    to: Math.max(...mine.map((s) => s.finishedSeq ?? 0), 0),
    seasons: mine,
  };
}

// Lo mínimo para competir por un premio: haber jugado la mitad de los partidos de su club en el año.
function regularFilter(players, teamPlayed) {
  return players.filter((p) => {
    const clubs = new Set(p.logs.map((l) => l.teamId));
    const games = Math.max(...[...clubs].map((id) => teamPlayed.get(id) ?? 0), 1);
    return p.played >= Math.max(1, Math.ceil(games / 2)) && Number.isFinite(p.rating);
  });
}

// Títulos del año que ganó el club de un jugador mientras él estaba (jugó esa temporada para el campeón).
function titlesOfPlayer(row, titles) {
  return titles.filter((t) => row.logs.some((l) => l.teamId === t.championId && l.season.id === t.id));
}

const lastTeam = (row) => row.logs.at(-1)?.teamId ?? null;

function playerPick(state, row, extra = {}) {
  return { id: row.id, name: personName(state, row.id), teamId: lastTeam(row), teamName: teamName(state, lastTeam(row)),
    played: row.played, goals: row.goals, assists: row.assists, rating: row.rating, ...extra };
}

// Balón de Oro: los 5 de mejor nota. El favorito arranca con ~70 % de chances y los títulos del año
// (según su importancia) suben las de cada uno, así un campeón puede pasar al de mejor nota.
function ballon(state, Y, regular, titles) {
  const top = [...regular].sort((a, b) => b.rating - a.rating || b.played - a.played).slice(0, 5);
  if (top.length < 2) return top.length ? { candidates: [{ ...playerPick(state, top[0]), chance: 100, titles: 0 }], winnerId: top[0].id, rank: 1 } : null;
  // Peso por puesto (el 1.º arranca con ~70 %) y, encima, cuánto le saca en nota: a más diferencia, menos chances.
  const gaps = top.map((r) => top[0].rating - r.rating);
  const k = 2.5;
  const won = top.map((r) => titlesOfPlayer(r, titles));
  const weight = top.map((r, i) => RANK_WEIGHT[i] * Math.exp(-k * gaps[i]) * Math.min(2.2, 1 + 0.3 * sum(won[i], (t) => importanceOf(state, t.competitionId).level)));
  const total = sum(weight, (w) => w);
  const rng = createRng(`${state.meta.seed}|balon|${Y}`);
  let roll = rng.next() * total, pick = 0;
  for (; pick < weight.length - 1; pick++) { roll -= weight[pick]; if (roll < 0) break; }
  return {
    candidates: top.map((r, i) => playerPick(state, r, { chance: Math.round(100 * weight[i] / total), titles: won[i].length,
      titleNames: won[i].map((t) => state.competitions.get(t.competitionId)?.name ?? '').filter(Boolean) })),
    winnerId: top[pick].id, rank: pick + 1,
  };
}

function boot(state, players) {
  const best = [...players].filter((p) => p.goals > 0).sort((a, b) => b.goals - a.goals || a.played - b.played || (b.rating ?? 0) - (a.rating ?? 0))[0];
  return best ? playerPick(state, best, { value: round1(best.goals) }) : null;
}

function glove(state, players, teamPlayed) {
  const keepers = players.filter((p) => p.goalkeepingMatches > 0 && Number.isFinite(p.rating)).filter((p) => {
    const games = Math.max(...[...new Set(p.logs.map((l) => l.teamId))].map((id) => teamPlayed.get(id) ?? 0), 1);
    return p.goalkeepingMatches >= Math.max(1, Math.ceil(games / 2));
  });
  const score = (p) => p.rating + 1.5 * p.cleanSheets / p.goalkeepingMatches;
  const best = keepers.sort((a, b) => score(b) - score(a))[0];
  return best ? playerPick(state, best, { cleanSheets: best.cleanSheets, saves: best.saves, value: best.cleanSheets }) : null;
}

function rookie(state, regular) {
  const young = regular.filter((p) => {
    const person = state.persons.get(p.id);
    if (!person || !isPlayerRole(person.role)) return false;
    try { return lifeOf(state, person).age <= ROOKIE_AGE; } catch { return false; }
  });
  const best = young.sort((a, b) => b.rating - a.rating || b.played - a.played)[0];
  return best ? playerPick(state, best, { age: lifeOf(state, state.persons.get(best.id)).age }) : null;
}

// DT del año: rendimiento (puntos por partido sobre lo posible) más los títulos y el «DT de la temporada».
function coachOfYear(state, entries, titles, seasons) {
  const rows = new Map();
  for (const entry of entries) for (const log of entry.teams) {
    const coach = log.side?.coach;
    if (!coach?.id) continue;
    const row = rows.get(coach.id) ?? { id: coach.id, name: coach.name, teams: new Map(), played: 0, won: 0, drawn: 0 };
    row.played++;
    if (log.outcome === 'win') row.won++;
    if (log.outcome === 'draw') row.drawn++;
    row.teams.set(log.teamId, (row.teams.get(log.teamId) ?? 0) + 1);
    rows.set(coach.id, row);
  }
  const teamGames = new Map();
  for (const entry of entries) for (const log of entry.teams) teamGames.set(log.teamId, (teamGames.get(log.teamId) ?? 0) + 1);
  let best = null;
  for (const row of rows.values()) {
    const teamId = [...row.teams].sort((a, b) => b[1] - a[1])[0][0];
    if (row.played < Math.max(1, Math.ceil((teamGames.get(teamId) ?? 0) / 2))) continue;
    const won = titles.filter((t) => t.winningCoachId === row.id);
    const season = seasons.filter((s) => s.coachOfSeason?.id === row.id).length;
    const score = (3 * row.won + row.drawn) / (3 * row.played) + 0.18 * sum(won, (t) => importanceOf(state, t.competitionId).level) + 0.12 * season;
    if (!best || score > best.score) best = { score, row, teamId, won };
  }
  if (!best) return null;
  const { row, teamId, won } = best;
  return { id: row.id, name: personName(state, row.id, row.name), teamId, teamName: teamName(state, teamId), played: row.played, won: row.won,
    drawn: row.drawn, lost: row.played - row.won - row.drawn, titles: won.length };
}

// ---------- Tarjetas del resumen ----------
function numbers(entries, players) {
  const scores = new Map();
  let goals = 0, attendance = 0, attended = 0;
  for (const { match, teams } of entries) {
    const r = match.result;
    goals += r.home + r.away;
    const key = `${Math.max(r.home, r.away)}–${Math.min(r.home, r.away)}`;
    scores.set(key, (scores.get(key) ?? 0) + 1);
    const att = teams[0]?.attendance;
    if (Number.isFinite(att)) { attendance += att; attended++; }
  }
  const common = [...scores].sort((a, b) => b[1] - a[1])[0];
  return { matches: entries.length, goals, average: entries.length ? round1(goals / entries.length) : 0,
    yellows: Math.round(sum(players, (p) => p.yellows)), reds: Math.round(sum(players, (p) => p.reds)),
    commonScore: common?.[0] ?? null, commonCount: common?.[1] ?? 0, attendance: attended ? Math.round(attendance) : null };
}

function champions(state, titles, entries) {
  return titles.map((t) => {
    const logs = entries.filter((e) => e.season.id === t.id).flatMap((e) => e.players.filter((p) => p.teamId === t.championId));
    const rows = statsByEntity([{ players: logs }], 'players');
    const figure = rows.filter((r) => Number.isFinite(r.rating)).sort((a, b) => b.rating - a.rating || b.played - a.played)[0];
    return { teamId: t.championId, teamName: teamName(state, t.championId), compId: t.competitionId,
      compName: state.competitions.get(t.competitionId)?.name ?? '', label: t.tournament ?? null, third: !!t.third,
      coachId: t.winningCoachId ?? null, coachName: t.winningCoachId ? personName(state, t.winningCoachId) : null,
      figureId: figure?.id ?? null, figureName: figure ? personName(state, figure.id) : null, level: importanceOf(state, t.competitionId).level };
  }).sort((a, b) => b.level - a.level || Number(a.third) - Number(b.third));
}

function eloSwings(state, entries) {
  const first = new Map(), last = new Map();
  for (const entry of entries) for (const log of entry.teams) {
    if (!Number.isFinite(log.side?.eloBefore) || !Number.isFinite(log.side?.eloAfter)) continue;
    if (!first.has(log.teamId)) first.set(log.teamId, log.side.eloBefore);
    last.set(log.teamId, log.side.eloAfter);
  }
  const rows = [...first].map(([id, from]) => ({ id, from: Math.round(shownTeamElo(from)), to: Math.round(shownTeamElo(last.get(id))) }))
    .map((r) => ({ ...r, delta: r.to - r.from, teamName: teamName(state, r.id) })).sort((a, b) => b.delta - a.delta);
  if (rows.length < 3) return null;
  return { up: rows[0].delta > 0 ? rows[0] : null, down: rows.at(-1).delta < 0 ? rows.at(-1) : null };
}

// Partido del año: muchos goles, un batacazo (ganó el de menos ELO por mucho) o una final.
function matchOfYear(state, entries) {
  let best = null;
  for (const entry of entries) {
    const { match, season } = entry;
    const r = match.result;
    const [home, away] = entry.teams;
    const winner = r.home > r.away ? home : r.away > r.home ? away : null;
    const loser = winner === home ? away : winner === away ? home : null;
    const upset = winner && Number.isFinite(winner.side?.eloBefore) && Number.isFinite(loser.side?.eloBefore) ? Math.max(0, loser.side.eloBefore - winner.side.eloBefore) : 0;
    const total = r.home + r.away;
    const score = total + Math.min(4, upset / 60) + (r.pens ? 1.5 : 0) + 0.6 * importanceOf(state, season.competitionId).level - (Math.abs(r.home - r.away) > 4 ? 1 : 0);
    if (!best || score > best.score) best = { score, entry, upset };
  }
  if (!best) return null;
  const { match, season } = best.entry;
  return { matchId: match.id, homeId: match.homeId, awayId: match.awayId, homeName: teamName(state, match.homeId), awayName: teamName(state, match.awayId),
    home: match.result.home, away: match.result.away, pens: match.result.pens ?? null, compName: state.competitions.get(season.competitionId)?.name ?? '',
    upset: best.upset >= 120 };
}

function transferOfYear(state, range) {
  const best = [...state.transfers.values()].filter((t) => t.fee > 0 && t.seq > range.from && t.seq <= range.to && isPlayerRole(t.role))
    .sort((a, b) => b.fee - a.fee)[0];
  return best ? { personId: best.personId, name: personName(state, best.personId), fee: best.fee, fromId: best.fromTeamId, toId: best.toTeamId,
    fromName: best.fromTeamId ? teamName(state, best.fromTeamId) : null, toName: best.toTeamId ? teamName(state, best.toTeamId) : null } : null;
}

function streakOfYear(state, entries) {
  const run = new Map(), best = new Map();
  for (const entry of entries) for (const log of entry.teams) {
    const n = log.outcome === 'loss' ? 0 : (run.get(log.teamId) ?? 0) + 1;
    run.set(log.teamId, n);
    if (n > (best.get(log.teamId) ?? 0)) best.set(log.teamId, n);
  }
  const top = [...best].sort((a, b) => b[1] - a[1])[0];
  return top && top[1] >= 3 ? { teamId: top[0], teamName: teamName(state, top[0]), value: top[1] } : null;
}

// Récords del universo que se rompieron (o se igualaron) este año.
function recordsOfYear(state, Y) {
  const index = historyIndex(state);
  const list = universeRecords(state, index.matches, [...state.seasons.values()]);
  const out = [];
  for (const rec of list) {
    if (/títulos|Mejor promedio|Más minutos|Más tarjetas|histórico/.test(rec.name)) continue;
    const holder = rec.holders.find((h) => h.season && yearOf(h.season) === Y);
    if (!holder) continue;
    const name = rec.kind === 'players' ? personName(state, holder.id) : teamName(state, holder.id);
    out.push({ name: rec.name, holder: name, holderId: holder.id, kind: rec.kind, value: round1(holder.value), unit: rec.unit });
    if (out.length >= 3) break;
  }
  return out;
}

function farewells(state, range) {
  const index = historyIndex(state);
  const out = [];
  for (const person of state.persons.values()) {
    if (!person.retired || !isPlayerRole(person.role)) continue;
    const m = person.life?.milestones?.find((x) => x.kind === 'retired');
    if (!m || m.seq <= range.from || m.seq > range.to + 400) continue;
    const logs = index.byPlayer.get(person.id) ?? [];
    if (!logs.length) continue;
    const t = playerTotals(logs);
    out.push({ id: person.id, name: person.name, age: person.life.age, played: t.played, goals: t.goals, assists: t.assists, rating: t.rating,
      teamId: logs.at(-1).teamId, teamName: teamName(state, logs.at(-1).teamId) });
  }
  return out.sort((a, b) => b.played - a.played).slice(0, 3);
}

// ---------- Entrega ----------
export function computeYearAwards(state, Y) {
  const range = yearRange(state, Y);
  const entries = historyIndex(state).matches.filter((e) => yearOf(e.season) === Y);
  const players = statsByEntity(entries, 'players');
  const teamPlayed = new Map(statsByEntity(entries, 'teams').map((t) => [t.id, t.played]));
  const regular = regularFilter(players, teamPlayed);
  const titles = range.seasons.flatMap((s) => countedTitles(state, s));
  const sum2 = yearSummary(state, Y);
  return {
    year: Y, seen: false, seq: state.meta.seq,
    awards: {
      ballon: ballon(state, Y, regular, titles),
      boot: boot(state, players),
      glove: glove(state, players, teamPlayed),
      coach: coachOfYear(state, entries, titles, range.seasons),
      rookie: rookie(state, regular),
    },
    numbers: numbers(entries, players),
    champions: champions(state, titles, entries),
    moves: sum2.moves.map((m) => ({ ...m, teamName: teamName(state, m.teamId), toName: m.toId ? state.competitions.get(m.toId)?.name ?? null : null })),
    swings: eloSwings(state, entries),
    match: matchOfYear(state, entries),
    transfer: transferOfYear(state, range),
    streak: streakOfYear(state, entries),
    records: recordsOfYear(state, Y),
    farewells: farewells(state, range),
  };
}

// Calcula y guarda los premios de los años terminados. Devuelve el último año entregado (o null).
export function giveYearAwards(state) {
  ensureAwardsStart(state);
  const years = pendingAwardYears(state);
  if (!years.length) return null;
  const awards = { ...awardsOf(state) };
  for (const Y of years) {
    const record = computeYearAwards(state, Y);
    if (!record.numbers.matches) continue;
    record.seen = Y !== years.at(-1);
    awards[Y] = record;
  }
  state.meta.awards = awards;
  state.touchMeta();
  return years.at(-1);
}

export function markAwardsSeen(state, Y) {
  const rec = awardsOf(state)[Y];
  if (!rec || rec.seen) return;
  state.meta.awards = { ...awardsOf(state), [Y]: { ...rec, seen: true } };
  state.touchMeta();
}

// Los premios de una persona (para su vitrina): [{ year, kind }].
export function awardsOfPerson(state, personId) {
  const out = [];
  for (const rec of Object.values(awardsOf(state))) {
    for (const [kind, a] of Object.entries(rec.awards)) {
      const id = kind === 'ballon' ? a?.winnerId : a?.id;
      if (id === personId) out.push({ year: rec.year, kind, award: a });
    }
  }
  return out.sort((a, b) => b.year - a.year);
}

// El ganador de un premio en un año (para tablas y ceremonias).
export function winnerOf(rec, kind) {
  const a = rec.awards[kind];
  if (!a) return null;
  return kind === 'ballon' ? a.candidates.find((c) => c.id === a.winnerId) : a;
}

