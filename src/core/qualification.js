import { seasonsOf } from './compQueries.js';

export const QUALIFICATION_SCOPES = {opening:'Apertura', closing:'Clausura', annual:'Acumulada', both:'Ambos torneos'};

export function qualificationRoutes(config) {
  const routes = [];
  if (config.qualifyCount) routes.push({scope:'annual', first:1, count:config.qualifyCount, targetId:config.qualifyTargetId});
  if (config.secondaryEnabled && config.secondaryCount) routes.push({scope:'annual', first:config.qualifyCount+1, count:config.secondaryCount, targetId:config.secondaryTargetId});
  return [...routes,...(config.phaseRoutes || [])];
}

export function phaseRoutesFor(config,scope) {
  return (config.phaseRoutes || []).filter(r=>r.scope===scope || (scope!=='annual' && r.scope==='both'));
}

// Al cerrar una tabla, la plaza queda reservada para una edición concreta del destino.
export function awardQualifications(state, season, scope, order) {
  season.qualificationAwards ??= [];
  for (const route of qualificationRoutes(season.config)) {
    if (route.scope !== scope && !(route.scope === 'both' && scope !== 'annual')) continue;
    const target = state.competitions.get(route.targetId);
    if (!target || target.archived) continue;
    const editions = seasonsOf(state,target.id);
    const latest = editions.at(-1);
    const number = latest?.status === 'setup' ? latest.number : (latest?.number || 0) + 1;
    const eligible = scope === 'annual' ? order.slice(0,Math.max(0,order.length-season.config.relegateCount)) : order;
    for (const [offset,teamId] of eligible.slice(route.first-1,route.first-1+route.count).entries()) {
      const position = route.first+offset;
      if (season.qualificationAwards.some(a=>a.scope===scope && a.targetId===target.id && a.position===position)) continue;
      season.qualificationAwards.push({teamId,scope,position,targetId:target.id,targetNumber:number});
    }
  }
}
