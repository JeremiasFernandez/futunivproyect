import { phaseRoutesFor } from './qualification.js';
import { computeStandings, recentResults } from './standings.js';
import { pointsOf, seasonMatches, seasonStandings } from './compQueries.js';

function zone(position, total, rules) {
  if (position <= rules.qualifyCount) return 'principal';
  if (position > total - rules.relegateCount) return 'descenso';
  if (rules.secondaryEnabled && position <= rules.qualifyCount + rules.secondaryCount) return 'secundaria';
  return '';
}

export function leagueDateContext(state, season, date) {
  if (season.structure?.kind !== 'league') return null;
  const phase = season.structure.phases?.find(p => date >= p.first && date <= p.last);
  const scoped = phase && (phase.id === 'opening' || !season.config.carryPoints);
  const games = seasonMatches(state, season.id).filter(m => m.stage === 'league' && (!scoped || (m.matchday >= phase.first && m.matchday <= phase.last)));
  if (games.some(m => m.matchday < date && !m.result)) return null;
  const prior = games.filter(m => m.matchday < date && m.result);
  const today = games.filter(m => m.matchday === date);
  if (!today.length) return null;
  const names = new Map(season.participantIds.map(id => [id, state.teams.get(id)?.name || id]));
  const table = matches => computeStandings(season.participantIds, matches, pointsOf(season, 'league'), names);
  const initial = table(prior);
  let live = initial;
  const seen = [...prior];
  const cards = new Map();
  const rules = season.config;
  const routes = phaseRoutesFor(rules,scoped ? phase.id : 'annual');
  const bucket = row => {
    const route = routes.find(r=>row.position>=r.first && row.position<r.first+r.count);
    return route ? 'a '+(state.competitions.get(route.targetId)?.name || 'la copa') : scoped ? '' : zone(row.position,initial.length,rules);
  };
  const complete = today.every(m => m.result);
  const finished = season.status === 'finished' && date === Math.max(...games.map(m => m.matchday));
  for (const m of today.slice().sort((a,b) => (a.playedSeq ?? Infinity) - (b.playedSeq ?? Infinity))) {
    const ids = [m.homeId, m.awayId];
    const before = ids.map(id => initial.find(r => r.teamId === id));
    const useful = before.every(r => r.played > 0);
    const current = ids.map(id => live.find(r => r.teamId === id));
    let preview = '', effect = '';
    if (useful) {
      for (const [i, row] of current.entries()) {
        const result = i ? {home:0, away:1} : {home:1, away:0};
        const projected = table([...seen, {...m, result}]).find(r => r.teamId === row.teamId);
        if (projected.position >= row.position) continue;
        const dest = bucket(projected);
        const change = projected.position === 1 ? 'tomar la punta' :
          bucket(row) === 'descenso' && dest !== 'descenso' ? 'salir del descenso' :
          dest && bucket(row) !== dest ? 'entrar en clasificación ' + dest : '';
        if (change) { preview = names.get(row.teamId) + ' puede ' + change + ' si gana.'; break; }
      }
    }
    if (m.result) {
      seen.push(m);
      live = finished && seen.length === games.length ? seasonStandings(state, season, null, scoped ? phase.id : null) : table(seen);
      if (useful) {
        const moves = current.map(old => ({old, now:live.find(r => r.teamId === old.teamId)}))
          .sort((a,b) => (b.old.position-b.now.position) - (a.old.position-a.now.position));
        for (const {old, now} of moves) {
          const name = names.get(now.teamId);
          if (now.position === old.position) continue;
          if (now.position === 1) effect = name + ' toma la punta.';
          else if (bucket(old) === 'descenso' && bucket(now) !== 'descenso') effect = name + ' sale del descenso.';
          else if (bucket(now) && bucket(now) !== bucket(old)) effect = name + ' entra en ' + (bucket(now) === 'descenso' ? 'zona de descenso.' : 'clasificación ' + bucket(now) + '.');
          else if (old.position - now.position >= 2) effect = name + ' sube al ' + now.position + '.º puesto.';
          if (effect) break;
        }
      }
    }
    cards.set(m.id, {before: useful ? before : null, preview, effect});
  }
  const changedLeader = complete && prior.length && live[0].teamId !== initial[0].teamId;
  const form = complete ? recentResults(seen, 'global') : null;
  const previous = new Map(prior.length ? initial.map(row => [row.teamId, row.position]) : []);
  return {tableTitle:phase ? 'Tabla ' + (scoped ? 'del ' + phase.name : 'acumulada') + ' al cierre de la fecha' : 'Tabla al cierre de la fecha', routes, showZones:!scoped, cards, form, previous, rows:complete ? live : null, summary:changedLeader ? names.get(live[0].teamId) + ' cierra la fecha como nuevo líder.' : ''};
}
