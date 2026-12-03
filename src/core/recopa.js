import { DomainError } from './errors.js';
import { createCompetition, updateCompetition } from './competitions.js';
import { activeCompetitions, latestFinishedSeason, seasonTies } from './compQueries.js';
import { seasonTitles } from './titles.js';
import { importanceOf } from './importance.js';

// ---------- Recopas ----------
// Una copa entre campeones. Se arma con los campeones de la última edición terminada de cada competición
// elegida. Si un club ganó varias, juega una sola vez y su lugar extra lo ocupa el subcampeón del torneo
// más importante de los que ganó (si ya está adentro, el del siguiente, y así).
// Por dentro es una liga (triangular, mini liga) o una eliminatoria (final, cuadro); comp.recopa guarda
// las competiciones de origen y el formato.

export const RECOPA_FORMATS = {
  final: { label: 'Final entre dos campeones', kind: 'knockout', min: 2, max: 2, hint: 'Partido único o ida y vuelta.' },
  triangular: { label: 'Triangular (3 campeones)', kind: 'league', min: 3, max: 3, hint: 'Todos contra todos: el que suma más puntos se lleva la recopa.' },
  liga: { label: 'Mini liga', kind: 'league', min: 3, max: 20, hint: 'Todos contra todos, con la cantidad de campeones que quieras.' },
  eliminatoria: { label: 'Eliminatoria', kind: 'knockout', min: 3, max: 32, hint: 'Cuadro de cruces; si no son potencia de 2, algunos pasan directo.' },
};

export const isRecopa = (comp) => !!comp?.recopa;

function recopaConfig(format, legs) {
  const two = Number(legs) === 2;
  if (RECOPA_FORMATS[format].kind === 'league') return { legs: two ? 2 : 1, qualifyCount: 0, relegateCount: 0 };
  return { groups: 0, format: two ? 'two_legs' : 'single', finalFormat: two ? 'two_legs' : 'single', tieRule: 'extra_pens', finalTieRule: 'extra_pens' };
}

function checkSources(state, selfId, sourceIds, format) {
  const f = RECOPA_FORMATS[format];
  if (!f) throw new DomainError('Elegí el formato de la recopa.', 'BAD_FORMAT');
  const ids = [...new Set(sourceIds || [])];
  for (const id of ids) {
    const c = state.competitions.get(id);
    if (!c || c.archived || id === selfId || c.recopa) throw new DomainError('Elegí competiciones activas (que no sean recopas).', 'BAD_SOURCE');
  }
  if (ids.length < f.min) throw new DomainError(`${f.label}: elegí al menos ${f.min} competiciones.`, 'FEW_SOURCES');
  if (ids.length > f.max) throw new DomainError(`${f.label}: elegí como máximo ${f.max} competiciones.`, 'MANY_SOURCES');
  return ids;
}

export function createRecopa(state, { name, image, sourceIds, format, legs = 1 }) {
  const ids = checkSources(state, null, sourceIds, format);
  const comp = createCompetition(state, { name, image, kind: RECOPA_FORMATS[format].kind, config: recopaConfig(format, legs) });
  comp.recopa = { sourceIds: ids, format, legs: Number(legs) === 2 ? 2 : 1 };
  return state.put('competitions', comp);
}

// Se puede cambiar de competiciones y de partidos; el formato solo entre los del mismo tipo (liga o eliminatoria).
export function updateRecopa(state, id, { name, image, sourceIds, format, legs = 1 }) {
  const comp = state.competitions.get(id);
  if (!comp?.recopa) throw new DomainError('No es una recopa.', 'NOT_RECOPA');
  if (RECOPA_FORMATS[format]?.kind !== comp.kind) throw new DomainError('Ese formato cambia el tipo de competición: creá una recopa nueva.', 'BAD_FORMAT');
  const ids = checkSources(state, id, sourceIds, format);
  updateCompetition(state, id, { name, image, config: recopaConfig(format, legs) });
  comp.recopa = { sourceIds: ids, format, legs: Number(legs) === 2 ? 2 : 1 };
  return state.put('competitions', comp);
}

// Segundo de un título: el subcampeón de la copa o el segundo de la tabla.
function runnerUpOf(state, season, title) {
  if (season.structure?.kind === 'knockout') {
    const last = (season.structure.rounds?.length ?? 0) - 1;
    const final = seasonTies(state, season.id).find((t) => t.round === last && t.winnerId);
    return final ? (final.a === final.winnerId ? final.b : final.a) : null;
  }
  const order = title.titleScope ? season.structure.phases?.find((p) => p.id === title.titleScope)?.finalOrder : season.finalOrder;
  return order?.find((id) => id !== title.championId) ?? null;
}

// Participantes de la próxima edición: { ids, notes, origins }.
export function recopaEntrants(state, comp) {
  const alive = (id) => state.teams.has(id) && !state.teams.get(id).archived;
  const titles = [];
  const notes = [];
  for (const id of comp.recopa.sourceIds) {
    const source = state.competitions.get(id);
    if (!source || source.archived) continue;
    const season = latestFinishedSeason(state, id);
    if (!season) { notes.push(`${source.name} todavía no tiene campeón.`); continue; }
    for (const t of seasonTitles(season)) {
      if (!t.championId) continue;
      titles.push({ source, season, title: t, level: importanceOf(state, source).level, runnerUp: runnerUpOf(state, season, t) });
    }
  }
  titles.sort((a, b) => b.level - a.level);
  const ids = [], origins = [];
  const both = (list) => { const names = [...new Set(list.map((x) => x.source.name))]; return names.length > 1 ? names.slice(0, -1).join(', ') + ' y ' + names.at(-1) : names[0]; };
  const put = (teamId, entry, via, extra = {}) => {
    ids.push(teamId);
    origins.push({ teamId, scope: 'recopa', via, position: 1, sourceId: entry.source.id, sourceSeasonId: entry.season.id, targetId: comp.id, ...extra });
  };
  for (const entry of titles) {
    const champ = entry.title.championId;
    if (!alive(champ)) continue;
    if (!ids.includes(champ)) { put(champ, entry, 'champion'); continue; }
    // Ganó más de una: entra el subcampeón del torneo más importante de los que ganó (o del siguiente).
    const won = titles.filter((x) => x.title.championId === champ);
    const sub = won.map((x) => ({ x, id: x.runnerUp })).find(({ id }) => id && alive(id) && !ids.includes(id));
    if (sub) {
      put(sub.id, sub.x, 'runnerUp', { championId: champ, freedBy: entry.source.id });
      notes.push(`${state.teams.get(champ).name} ganó ${both(won)}: juega una vez y entra ${state.teams.get(sub.id).name}, subcampeón de ${sub.x.source.name}.`);
    } else notes.push(`${state.teams.get(champ).name} ganó ${both(won)} y no hay subcampeón libre para el otro cupo.`);
  }
  if (ids.length) notes.unshift(`Campeones de ${[...new Set(titles.map((x) => x.source.name))].join(', ')}.`);
  return { ids, notes, origins };
}

export const recopaSources = (state, comp) => comp.recopa.sourceIds.map((id) => state.competitions.get(id)).filter((c) => c && !c.archived);
export const recopaCandidates = (state, selfId = null) => activeCompetitions(state).filter((c) => c.id !== selfId && !c.recopa);
