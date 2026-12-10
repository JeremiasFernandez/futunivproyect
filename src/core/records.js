import { seasonTitles, countedTitles } from './titles.js';
import { isPlayerRole } from './constants.js';
import { groupHistory, playerTotals, statsByEntity, teamTotals, generalView } from './statistics.js';

function record(name, kind, candidates, { unit = '', minimum = 1 } = {}) {
  const eligible = candidates.filter((r) => Number.isFinite(r.value) && r.value >= minimum);
  const value = eligible.reduce((max, r) => Math.max(max, r.value), -Infinity);
  return { name, kind, unit, holders: eligible.filter((r) => r.value === value) };
}

const context = (log) => log ? { season: log.season, match: log.match } : {};

function progression(entries, kind, fields, valueOf) {
  const totals = new Map();
  const changes = [];
  let max = 0;
  for (const entry of entries) {
    for (const raw of entry[kind]) {
      const log = kind === 'players' ? generalView(raw) : raw;
      const id = kind === 'players' ? log.player.id : log.teamId;
      const previous = totals.get(id) ?? {};
      const delta = valueOf(log);
      const values = fields.map((key) => [key, (previous[key] ?? 0) + (delta[key] ?? 0)]);
      const next = Object.fromEntries(values);
      totals.set(id, next);
      const value = Object.values(next).reduce((total, amount) => total + amount, 0);
      if (value > max) {
        max = value;
        changes.push({ id, value, ...context(log) });
      }
    }
  }
  return changes.reverse();
}

function titleCandidates(state, seasons) {
  const team = new Map();
  const person = new Map();
  const stintsByTeam = new Map();
  for (const stint of state.stints.values()) {
    if (!stintsByTeam.has(stint.teamId)) stintsByTeam.set(stint.teamId, []);
    stintsByTeam.get(stint.teamId).push(stint);
  }
  for (const season of seasons.flatMap((s) => countedTitles(state, s)).sort((a, b) => a.finishedSeq - b.finishedSeq)) {
    const id = season.championId;
    team.set(id, { id, value: (team.get(id)?.value ?? 0) + 1, season });
    const holders = new Set((stintsByTeam.get(id) ?? []).filter((s) => isPlayerRole(s.role)
      && s.fromSeq <= season.finishedSeq && (s.toSeq == null || s.toSeq > season.finishedSeq)).map((s) => s.personId));
    for (const holder of holders) person.set(holder, { id: holder, value: (person.get(holder)?.value ?? 0) + 1, season });
  }
  return { teams: [...team.values()], players: [...person.values()] };
}

function seriesRecord(entries, qualifies) {
  const current = new Map();
  const all = new Map();
  const changes = [];
  let max = 0;
  for (const entry of entries) {
    for (const log of entry.teams) {
      const id = log.teamId;
      if (!qualifies(log)) { current.delete(id); continue; }
      const prev = current.get(id);
      const next = { id, value: (prev?.value ?? 0) + 1, from: prev?.from ?? log, ...context(log) };
      current.set(id, next);
      if (next.value > (all.get(id)?.value ?? 0)) all.set(id, next);
      if (next.value > max) { max = next.value; changes.push(next); }
    }
  }
  return { rows: [...all.values()], changes: changes.reverse() };
}

export function universeRecords(state, entries, seasons) {
  const teams = statsByEntity(entries, 'teams');
  const players = statsByEntity(entries, 'players');
  const titles = titleCandidates(state, seasons);
  const seasonsByPlayer = players.flatMap((row) => groupHistory(row.logs, (log) => log.season.id, playerTotals)
    .map((seasonRow) => ({ ...seasonRow, id: row.id })));
  const candidates = (rows, metric, condition = () => true, achieves = () => true) => rows.filter(condition).map((row) => ({
    id: row.id, value: row[metric], ...context(row.logs.findLast(achieves) ?? row.logs.at(-1)),
  }));
  const streaks = seriesRecord(entries, (log) => log.outcome === 'win');
  const undefeated = seriesRecord(entries, (log) => log.outcome !== 'loss');
  const blowouts = entries.flatMap((entry) => entry.teams.filter((log) => log.gf > log.ga).map((log) => ({
    id: log.teamId, value: log.gf - log.ga, score: `${log.gf}–${log.ga}`, ...context(log),
  })));
  let bestMargin = 0;
  const blowoutSteps = blowouts.filter((row) => {
    if (row.value <= bestMargin) return false;
    bestMargin = row.value;
    return true;
  }).reverse();
  const goalRecord = record('Máximo goleador histórico', 'players', candidates(players, 'goals', undefined, (log) => log.player.goals > 0));
  const assistRecord = record('Máximo asistidor histórico', 'players', candidates(players, 'assists', undefined, (log) => log.player.assists > 0));
  const wins = record('Mayor racha de victorias', 'teams', streaks.rows, { unit: 'partidos' });
  const inv = record('Mayor racha invicta', 'teams', undefeated.rows, { unit: 'partidos' });
  const blowout = record('Mayor goleada', 'teams', blowouts, { unit: 'de diferencia' });
  const seasonTeams = teams.flatMap((row) => groupHistory(row.logs, (log) => log.season.id, teamTotals)
    .map((seasonRow) => ({ id: row.id, value: seasonRow.gf, ...context(seasonRow.logs.at(-1)) })));
  return [
    ...[['goals','Más goles en un partido'],['assists','Más asistencias en un partido'],['rating','Mejor nota en un partido']].map(([key,name])=>
      record(name,'players',entries.flatMap(e=>e.players.map(generalView).map(log=>({id:log.player.id,value:log.player[key],...context(log)}))))),
    { ...goalRecord, changes: progression(entries, 'players', ['goals'], (log) => log.player) },
    { ...assistRecord, changes: progression(entries, 'players', ['assists'], (log) => log.player) },
    record('Más goles en una temporada', 'players', candidates(seasonsByPlayer, 'goals')),
    record('Más asistencias en una temporada', 'players', candidates(seasonsByPlayer, 'assists')),
    record('Más G+A en una temporada', 'players', candidates(seasonsByPlayer, 'involvement')),
    { ...blowout, changes: blowoutSteps },
    { ...wins, changes: streaks.changes },
    { ...inv, changes: undefeated.changes },
    record('Equipo con más títulos', 'teams', titles.teams),
    record('Jugador con más títulos', 'players', titles.players),
    record('Más tarjetas', 'players', candidates(players, 'cards', undefined, (log) => log.player.yellows || log.player.red)),
    record('Mejor promedio de calificación', 'players', candidates(players, 'rating', (row) => row.played >= Math.min(3, Math.max(1, ...players.map((p) => p.played))))),
    record('Más minutos jugados', 'players', candidates(players, 'minutes')),
    record('Más vallas invictas', 'players', candidates(players, 'cleanSheets')),
    record('Mejor porcentaje de atajadas', 'players', candidates(players, 'savePercentage'), { unit: '%' }),
    record('Más penales atajados', 'players', candidates(players, 'penaltiesSaved')),
    record('Más goles por un equipo en una temporada', 'teams', seasonTeams),
  ].filter((r) => r.holders.length);
}
