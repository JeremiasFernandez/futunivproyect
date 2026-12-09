import { h, confirmDialog } from './dom.js';
import { app } from './app-context.js';
import { guard } from './actions.js';
import { crest, emptyState } from './components.js';
import { matchRivalry, rivalryIndex, setPrincipal } from '../core/rivalries.js';

export function derbyBadge(state,match) {
  const type=matchRivalry(state,match);
  return type?h('span',{class:'derby-badge '+type},'Clásico '+type):null;
}

const plural=(n,one,many)=>n+' '+(n===1?one:many);
// Diferencia con signo: +4, −6 o 0.
export const signed=n=>n>0?'+'+n:n<0?'−'+Math.abs(n):'0';
export const tone=n=>n>0?'is-up':n<0?'is-down':'is-even';
const OUTCOME={win:['G','Victoria'],draw:['E','Empate'],loss:['P','Derrota']};

// Historial contra cada rival, del mejor al peor balance.
export function headToHead(state,teamId) {
  const pairs=rivalryIndex(state).histories.get(teamId);
  return [...(pairs?.values()??[])].filter(p=>state.teams.has(p.id)).map(p=>({id:p.id,played:p.logs.length,wins:p.wins,draws:p.draws,losses:p.losses,diff:p.wins-p.losses}))
    .sort((a,b)=>b.diff-a.diff || b.played-a.played || state.teams.get(a.id).name.localeCompare(state.teams.get(b.id).name,'es'));
}

function streakText(p,team,rival) {
  if(p.last==='draw') return plural(p.streak,'empate','empates');
  return plural(p.streak,'victoria','victorias')+' de '+(p.last==='win'?team:rival).name;
}

export function duelDetail(state,team,rival,p) {
  const total=p.logs.length,diff=p.wins-p.losses,last=p.logs.at(-1);
  const pct=n=>(n/total*100).toFixed(2)+'%';
  const verdict=diff>0?team.name+' manda en el clásico':diff<0?rival.name+' manda en el clásico':'Clásico parejo';
  const where=l=>state.competitions.get(l.season.competitionId)?.name+' · '+l.season.label;
  const score=l=>l.gf+' – '+l.ga;
  const tile=(label,value,note,cls)=>h('div',{class:'duel-tile'+(cls?' '+cls:'')},h('small',null,label),h('strong',null,value),note?h('span',null,note):null);
  const big=p.biggest;
  const logs=p.logs.slice().reverse();
  const SHOWN=8;
  const row=l=>h('li',null,h('a',{class:'duel-match',href:'#/u/'+state.meta.id+'/match/'+l.match.id},
    h('span',{class:'duel-pill '+l.outcome,title:OUTCOME[l.outcome][1]},OUTCOME[l.outcome][0]),
    h('span',{class:'duel-where'},h('b',null,state.competitions.get(l.season.competitionId)?.name??'Competición'),h('small',null,l.season.label+' · Fecha '+l.match.matchday)),
    h('span',{class:'duel-score'},score(l))));
  const list=h('ol',{class:'duel-log'},logs.slice(0,SHOWN).map(row));
  const more=logs.length>SHOWN?h('button',{class:'btn btn-ghost duel-more',type:'button',onclick:e=>{list.replaceChildren(...logs.map(row));e.currentTarget.remove();}},'Ver los '+logs.length+' partidos'):null;
  return h('div',{class:'duel-body'},
    h('div',{class:'duel-board'},
      h('div',{class:'duel-side home'},h('strong',null,p.wins),h('span',null,'Victorias de '+team.name)),
      h('div',{class:'duel-side draw'},h('strong',null,p.draws),h('span',null,'Empates')),
      h('div',{class:'duel-side away'},h('strong',null,p.losses),h('span',null,'Victorias de '+rival.name))),
    h('div',{class:'duel-bar',role:'img','aria-label':p.wins+' victorias, '+p.draws+' empates, '+p.losses+' derrotas'},
      h('i',{class:'home',style:'width:'+pct(p.wins)}),h('i',{class:'draw',style:'width:'+pct(p.draws)}),h('i',{class:'away',style:'width:'+pct(p.losses)})),
    h('p',{class:'duel-verdict'},h('b',null,verdict),h('span',{class:'duel-diff '+tone(diff)},signed(diff)),h('small',null,plural(total,'partido jugado','partidos jugados'))),
    h('div',{class:'duel-tiles'},
      tile('Goles',p.gf+' – '+p.ga,'a favor – en contra'),
      tile('Diferencia de gol',signed(p.gf-p.ga),null,tone(p.gf-p.ga)),
      tile('Racha actual',streakText(p,team,rival),null,'is-text'),
      tile('Último resultado',score(last),where(last)),
      tile('Mayor goleada',big?score(big):'—',big?'Ganó '+(big.gf>big.ga?team:rival).name+' · '+where(big):'Sin goleadas'),
      tile('Finales',p.finals.size,plural(p.exits.size,'serie eliminatoria','series eliminatorias'))),
    h('div',{class:'duel-log-head'},h('h3',null,'Partidos'),h('small',null,'Marcadores desde la perspectiva de '+team.name)),
    list,more);
}

function h2hTable(state,team) {
  const rows=headToHead(state,team.id);
  const uid=state.meta.id;
  const kind=id=>id===team.principalId?'principal':(rivalryIndex(state).secondaries.get(team.id)??[]).includes(id)?'secundario':null;
  const up=rows.filter(r=>r.diff>0).length,down=rows.filter(r=>r.diff<0).length;
  return h('section',{class:'h2h'},
    h('div',{class:'h2h-head'},h('h2',null,'Historial contra cada club'),
      rows.length?h('p',{class:'h2h-sum'},h('span',{class:'is-up'},plural(up,'a favor','a favor')),' · ',h('span',{class:'is-even'},plural(rows.length-up-down,'parejo','parejos')),' · ',h('span',{class:'is-down'},plural(down,'en contra','en contra'))):null),
    rows.length?h('ol',{class:'h2h-list'},rows.map(r=>{
      const rival=state.teams.get(r.id),type=kind(r.id);
      return h('li',null,h('a',{class:'h2h-row',href:'#/u/'+uid+'/team/'+r.id+'/derbies',title:r.wins+' G · '+r.draws+' E · '+r.losses+' P'},
        crest(state,rival,'sm'),
        h('span',{class:'h2h-names'},h('b',null,team.name+' – '+rival.name),h('small',null,plural(r.played,'partido','partidos'),type?h('em',{class:'h2h-tag '+type},type==='principal'?'Clásico':'Secundario'):null)),
        h('span',{class:'h2h-diff '+tone(r.diff)},signed(r.diff))));
    })):h('p',{class:'muted'},'Todavía no jugó partidos oficiales.'));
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
  function panel(other,type,open) {
    const rival=state.teams.get(other),p=index.histories.get(id)?.get(other);
    const cls=type==='Principal'?'principal':'secundario';
    const record=p?h('span',{class:'duel-record'},h('b',{class:'home'},p.wins),h('b',{class:'draw'},p.draws),h('b',{class:'away'},p.losses)):h('span',{class:'duel-record is-empty'},'Sin partidos');
    const summary=h('summary',null,h('span',{class:'derby-badge '+cls},type),
      h('span',{class:'duel-club'},crest(state,team),team.name),
      h('span',{class:'duel-mid'},h('b',null,'VS'),record,p?h('small',null,'G · E · P'):null),
      h('span',{class:'duel-club'},crest(state,rival),rival.name),
      h('span',{class:'duel-cta'},'Ver estadísticas'));
    const node=h('details',{class:'duel '+cls},summary);
    const fill=()=>{
      if(!node.open || node.children.length>1) return;
      node.append(p?duelDetail(state,team,rival,p):emptyState('El clásico espera su primer partido','El historial comenzará cuando se enfrenten.'));
    };
    node.addEventListener('toggle',fill);
    if(open && p) {node.open=true;fill();}
    return node;
  }
  return h('section',{class:'panel derby-hub'},h('h2',null,'Clásico principal'),h('div',{class:'actions'},select,save),
    team.principalId?panel(team.principalId,'Principal',true):h('p',{class:'muted'},'Elegí el rival que define la historia de tu club.'),
    h('h2',null,'Clásicos secundarios'),secondary.length?h('div',{class:'duel-grid'},secondary.map(k=>panel(k,'Secundario'))):h('p',{class:'muted'},'Surgen después de tres enfrentamientos, o de dos si ya disputaron una final.'),
    incoming.length?[h('h3',null,'Clubes que te consideran clásico'),h('div',{class:'duel-grid'},incoming.map(k=>panel(k,'Secundario del rival')))]:null,
    h2hTable(state,team));
}
