import { DomainError } from './errors.js';
import { seasonsOf, seasonMatches, seasonTies } from './compQueries.js';
import { seasonTitles, countedTitles } from './titles.js';
import { divisionLevel, divisionLevels } from './divisions.js';
import { syncPreparingSeasons } from './seasons.js';
import { newsroom } from './press.js';
import { rivalryType } from './rivalries.js';

// ---------- Borrar una temporada finalizada ----------
// Borra la temporada, sus partidos y cruces, y su rastro: el título, el ELO que movieron sus partidos,
// los partidos, goles y títulos de jugadores y DT, sus hitos y sus noticias. Lo demás que pasó mientras
// se jugaba (pases, edades, plata, hinchadas, retiros, elecciones) se conserva.
// Solo la última finalizada de cada competición, y solo si nada que dependa de ella arrancó después.

// Competiciones que arrancan con datos de esta temporada (clasificados, descensos, recopas, divisiones).
function linkedCompetitions(state, season) {
  const comp = state.competitions.get(season.competitionId);
  const ids = new Set();
  for (const a of season.qualificationAwards ?? []) ids.add(a.targetId);
  for (const key of ['relegateTargetId', 'qualifyTargetId', 'secondaryTargetId']) if (season.config?.[key]) ids.add(season.config[key]);
  for (const other of state.competitions.values()) if (other.recopa?.sourceIds?.includes(comp.id)) ids.add(other.id);
  if (divisionLevel(state, comp.id)) for (const level of divisionLevels(state)) ids.add(level.id);
  ids.delete(comp.id);
  return ids;
}

// Por qué no se puede borrar (o null si se puede).
export function finishedSeasonBlocker(state, seasonId) {
  const season = state.seasons.get(seasonId);
  if (!season) return 'La temporada no existe.';
  if (season.status !== 'finished') return 'La temporada no está finalizada.';
  const later = seasonsOf(state, season.competitionId).filter((s) => s.id !== season.id && s.status !== 'setup' && (s.startedSeq ?? 0) > (season.finishedSeq ?? 0));
  if (later.length) return `Solo se puede borrar la última temporada finalizada: después se jugó ${later[0].label}.`;
  for (const compId of linkedCompetitions(state, season)) {
    const next = seasonsOf(state, compId).find((s) => s.status !== 'setup' && (s.startedSeq ?? 0) > (season.finishedSeq ?? 0));
    if (next) return `${state.competitions.get(compId)?.name ?? 'Otra competición'} · ${next.label} ya arrancó con los clasificados o los descensos de esta temporada.`;
  }
  return null;
}

const undoElo = (rec, delta) => { if (rec && typeof rec.elo === 'number' && Number.isFinite(delta)) rec.elo = Math.max(0, Math.round((rec.elo - delta) * 100) / 100); };

export function deleteFinishedSeason(state, seasonId) {
  const blocker = finishedSeasonBlocker(state, seasonId);
  if (blocker) throw new DomainError(blocker, 'SEASON_LOCKED');
  const season = state.seasons.get(seasonId);
  const matches = seasonMatches(state, seasonId);
  const matchIds = new Set(matches.map((m) => m.id));
  const touched = new Set();
  const touch = (store, rec) => { if (rec) touched.add(store + '|' + rec.id); };

  // 1) Partidos: ELO, vidas de jugadores y DT.
  for (const m of matches) {
    const sides = m.report?.sides;
    if (!m.result || !sides) continue;
    const derby = !!rivalryType(state, m.homeId, m.awayId);
    sides.forEach((side, i) => {
      const team = state.teams.get(side.teamId);
      if (Number.isFinite(side.eloAfter) && Number.isFinite(side.eloBefore)) { undoElo(team, side.eloAfter - side.eloBefore); touch('teams', team); }
      for (const p of side.players ?? []) {
        const person = state.persons.get(p.id);
        if (!person) continue;
        if (Number.isFinite(p.eloAfter) && Number.isFinite(p.eloBefore)) undoElo(person, p.eloAfter - p.eloBefore);
        const life = person.life;
        if (life?.v === 1) {
          life.apps = Math.max(0, (life.apps ?? 0) - 1);
          life.goals = Math.max(0, (life.goals ?? 0) - (p.goals ?? 0));
          life.assists = Math.max(0, (life.assists ?? 0) - (p.assists ?? 0));
          if (derby) life.derbyGoals = Math.max(0, (life.derbyGoals ?? 0) - (p.goals ?? 0));
        }
        touch('persons', person);
      }
      const coachRef = m.coaches?.[i] ?? side.coach;
      const coach = coachRef?.id && state.persons.get(coachRef.id);
      const cl = coach?.coachLife;
      if (cl) {
        cl.played = Math.max(0, (cl.played ?? 0) - 1);
        if ((m.result.home - m.result.away) * (i === 0 ? 1 : -1) > 0) cl.won = Math.max(0, (cl.won ?? 0) - 1);
        touch('persons', coach);
      }
    });
  }

  // 2) Títulos: club, jugadores y DT.
  const titles = countedTitles(state, season).filter((t) => t.championId);
  for (const t of titles) {
    const club = state.teams.get(t.championId)?.club;
    if (club) { club.lastTitles = Math.max(0, (club.lastTitles ?? 0) - 1); touch('teams', state.teams.get(t.championId)); }
  }
  const champions = new Set(titles.map((t) => t.championId));
  for (const person of state.persons.values()) {
    let changed = false;
    const life = person.life;
    if (life?.milestones) {
      const before = life.milestones.length;
      const lostTitles = life.milestones.filter((x) => x.kind === 'title' && (x.seasonId === season.id || String(x.titleKey ?? '').startsWith(season.id + '|'))).length;
      life.milestones = life.milestones.filter((x) => !matchIds.has(x.matchId) && x.seasonId !== season.id && !String(x.titleKey ?? '').startsWith(season.id + '|'));
      if (lostTitles) life.titles = Math.max(0, (life.titles ?? 0) - lostTitles);
      if (life.aged?.includes(season.id)) life.aged = life.aged.filter((id) => id !== season.id);
      changed ||= life.milestones.length !== before;
    }
    const cl = person.coachLife;
    if (cl?.milestones) {
      const before = cl.milestones.length;
      const lostTitles = cl.milestones.filter((x) => x.kind === 'title' && x.seq === season.finishedSeq && champions.has(x.teamId)).length;
      cl.milestones = cl.milestones.filter((x) => !matchIds.has(x.matchId) && !(x.kind === 'title' && x.seq === season.finishedSeq && champions.has(x.teamId)));
      if (lostTitles) cl.titles = Math.max(0, (cl.titles ?? 0) - lostTitles);
      changed ||= cl.milestones.length !== before;
    }
    if (changed) touch('persons', person);
  }

  // 3) Noticias de la temporada y de sus partidos.
  const desk = newsroom(state);
  const ofSeason = (item) => matchIds.has(item.matchId) || item.seasonId === season.id || String(item.key ?? '').includes(season.id)
    || [...matchIds].some((id) => String(item.key ?? '').includes(id));
  const kept = desk.articles.filter((a) => !ofSeason(a));
  const removedNews = desk.articles.length - kept.length;
  desk.articles = kept;
  if (Array.isArray(desk.events)) desk.events = desk.events.filter((e) => !ofSeason(e));
  state.touchMeta();

  // 4) La temporada, sus partidos y cruces.
  for (const m of matches) state.remove('matches', m.id);
  for (const t of seasonTies(state, seasonId)) state.remove('ties', t.id);
  state.remove('seasons', seasonId);
  for (const key of touched) {
    const [store, id] = key.split('|');
    const rec = state[store].get(id);
    if (rec) state.put(store, rec);
  }
  syncPreparingSeasons(state);
  return { matches: matches.length, titles: titles.length, news: removedNews };
}
