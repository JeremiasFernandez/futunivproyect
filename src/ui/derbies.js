import { h, confirmDialog } from './dom.js';
import { app } from './app-context.js';
import { guard } from './actions.js';
import { crest, emptyState } from './components.js';
import { matchRivalry, rivalryIndex, setPrincipal } from '../core/rivalries.js';

export function derbyBadge(state,match) {
  const type=matchRivalry(state,match);
  return type?h('span',{class:'derby-badge '+type},'Clásico '+type):null;
}
export function derbies(state,team) {
  const index=rivalryIndex(state),id=team.id;
  const options=[...state.teams.values()].filter(t=>!t.archived && t.id!==id).sort((a,b)=>a.name.localeCompare(b.name,'es'));
  const name=k=>state.teams.get(k)?.name;
  const select=h('select',{'aria-label':'Clásico principal'},h('option',{value:''},'Sin clásico principal'),
    options.map(t=>h('option',{value:t.id,selected:t.id===team.principalId},t.name)));
  const save=h('button',{class:'btn btn-primary',type:'button',onclick:()=>guard(async()=>{
    const target=select.value||null;
    if(target===(team.principalId??null)) return;
    const replaced=[team,state.teams.get(target)].filter(t=>t?.principalId).map(t=>t.name+' — '+name(t.principalId));
    if(replaced.length && !await confirmDialog({title:'Cambiar clásico principal',message:'Se desarman estas parejas: '+replaced.join(' y ')+'. '+(target?'La nueva pareja será '+team.name+' — '+name(target)+'.':'El club quedará sin clásico principal.'),confirmLabel:'Confirmar cambio'})) return;
    await app.session.run(s=>setPrincipal(s,id,target));await app.refresh();
  })},'Guardar clásico');
  const secondary=index.secondaries.get(id)??[];
  const rivals=new Set([team.principalId,...secondary].filter(Boolean));
  const incoming=[...index.secondaries].filter(([key,others])=>others.includes(id)&&!rivals.has(key)).map(([key])=>key);
  function panel(other,type) {
    const rival=state.teams.get(other),p=index.histories.get(id)?.get(other);
    const summary=h('summary',null,h('span',{class:'derby-badge '+(type==='Principal'?'principal':'secundario')},type),
      h('span',{class:'duel-club'},crest(state,team),team.name),h('b',null,'VS'),h('span',{class:'duel-club'},crest(state,rival),rival.name));
    const node=h('details',{class:'duel'},summary);
    node.addEventListener('toggle',()=>{
      if(!node.open || node.children.length>1) return;
      if(!p){node.append(emptyState('El clásico espera su primer partido','El historial comenzará cuando se enfrenten.'));return;}
      const last=p.logs.at(-1);
      const entries=[['Partidos',p.logs.length],['Victorias de '+team.name,p.wins],['Empates',p.draws],['Victorias de '+rival.name,p.losses],
        ['Diferencia de victorias',p.wins-p.losses],['Goles de '+team.name,p.gf],['Goles de '+rival.name,p.ga],['Diferencia de gol',p.gf-p.ga],
        ['Finales',p.finals.size],['Series eliminatorias resueltas',p.exits.size],['Racha actual',p.streak+' '+({win:'victoria(s)',loss:'derrota(s)',draw:'empate(s)'}[p.last])],
        ['Último resultado',last.gf+' – '+last.ga],['Mayor goleada',p.biggest?p.biggest.gf+' – '+p.biggest.ga:'—']];
      node.append(h('p',{class:'field-hint'},'Marcadores desde la perspectiva de '+team.name+'.'),
        h('dl',{class:'desk-facts'},entries.map(([k,v])=>h('div',null,h('dt',null,k),h('dd',null,v)))),
        h('ol',{class:'duel-log'},p.logs.slice().reverse().map(l=>h('li',null,h('a',{href:'#/u/'+state.meta.id+'/match/'+l.match.id},
          state.competitions.get(l.season.competitionId).name+' · '+l.season.label+' · Fecha '+l.match.matchday+' · '+l.gf+' – '+l.ga)))));
    });
    return node;
  }
  return h('section',{class:'panel derby-hub'},h('h2',null,'Clásico principal'),h('div',{class:'actions'},select,save),
    team.principalId?panel(team.principalId,'Principal'):h('p',{class:'muted'},'Elegí el rival que define la historia de tu club.'),
    h('h2',null,'Clásicos secundarios'),secondary.length?secondary.map(k=>panel(k,'Secundario')):h('p',{class:'muted'},'Surgen después de tres enfrentamientos, o de dos si ya disputaron una final.'),
    incoming.length?[h('h3',null,'Clubes que te consideran clásico'),incoming.map(k=>panel(k,'Secundario del rival'))]:null);
}
