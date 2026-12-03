import { DomainError } from './errors.js';
import { seasonsOf, seasonStandings } from './compQueries.js';

// Una temporada que ya arrancó nunca puede ser destino de una nueva selección.
export const divisionLevels = state => (state.meta.divisions ?? []).map(level => {
  const played = seasonsOf(state,level.id).filter(s=>s.status !== 'setup').at(-1);
  return played && played.number > level.number
    ? {...level, number:played.number, confirmed:undefined} : level;
});
export const divisionLevel = (state, id) => divisionLevels(state).find(level => level.id === id);
const fail = message => { throw new DomainError(message, 'DIVISIONS'); };

export function saveDivisions(state, rows) {
  if (rows.length === 1) fail('Elegí al menos dos ligas.');
  if (new Set(rows.map(r => r.id)).size !== rows.length) fail('Cada liga puede ocupar un solo nivel.');
  const levels = rows.map(({id, up, down, number}, index) => {
    const competition = state.competitions.get(id);
    if (competition?.kind !== 'league' || competition.archived) fail('Elegí una liga disponible en cada nivel.');
    if (![up,down].every(n => Number.isSafeInteger(n) && n >= 0)) fail('Los cupos deben ser enteros desde cero.');
    const editions = seasonsOf(state,id);
    const latest = editions.at(-1);
    const source = latest?.status === 'setup' ? editions.at(-2) ?? latest : latest;
    const earliest = editions.filter(s=>s.status !== 'setup').at(-1)?.number ?? 1;
    const chosen = number ?? divisionLevel(state,id)?.number ?? source?.number ?? 1;
    if (!Number.isInteger(chosen) || chosen < earliest || chosen > (latest?.number ?? 1))
      fail('Elegí una edición vigente de ' + competition.name + '.');
    const previous = divisionLevel(state,id);
    return {confirmed:previous?.number === chosen ? previous.confirmed : undefined, id, up:index ? up : 0, down:index === rows.length-1 ? 0 : down,
      number:chosen};
  });
  state.meta.divisions = levels;
  state.touchMeta();
}

export function divisionPreview(state) {
  const rows = divisionLevels(state).map(level => {
    const editions = seasonsOf(state, level.id);
    const source = editions.find(s => s.number === level.number);
    const draft = editions.find(s => s.number === level.number + 1);
    return {...level, name:state.competitions.get(level.id)?.name ?? 'Liga eliminada',
      source, draft, capacity:source?.participantIds.length ?? 0, reasons:{}, ids:[]};
  });
  const pending = rows.filter(r => r.source?.status !== 'finished').map(r => r.name);
  const errors = [];
  if (!pending.length) {
    rows.forEach((row,index) => {
      if (row.up + row.down > row.capacity) errors.push(row.name + ': los cupos de salida superan los participantes.');
      const order = row.source.finalOrder ?? seasonStandings(state,row.source).map(r => r.teamId);
      order.forEach((id,pos) => {
        const destination = pos < row.up ? index-1 : pos >= order.length-row.down ? index+1 : index;
        const target = rows[destination];
        if (!target) return;
        target.reasons[id] = (destination === index ? 'Permanece en ' : destination < index ? 'Asciende desde ' : 'Desciende desde ') + row.name;
        if (!target.ids.includes(id) && state.teams.has(id) && !state.teams.get(id).archived) target.ids.push(id);
      });
    });
  }
  return {rows,pending,errors};
}

export function selectionIssues(state, rows, selections) {
  const issues = [], owners = new Map();
  rows.forEach((row,i) => {
    const ids = selections[i];
    if (ids.length < 2) issues.push(row.name + ': se necesitan al menos 2 equipos para jugar.');
    for (const id of ids) {
      const team = state.teams.get(id);
      if (!team || team.archived) issues.push(row.name + ': equipo no disponible.');
      if (owners.has(id)) issues.push((team?.name ?? id) + ' figura en ' + owners.get(id) + ' y ' + row.name + '.');
      owners.set(id,row.name);
    }
  });
  return issues;
}
