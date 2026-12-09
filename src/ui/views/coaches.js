import { isCoach } from '../../core/constants.js';
import { h, replace, field, formModal } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { avatar, personLink, teamLink } from '../components.js';
import { openPersonForm } from '../forms.js';
import { activeStintOf, headCoachOf } from '../../core/selectors.js';
import { hireCoach } from '../../core/coaches.js';
import { coachCareers } from '../../core/coachCareer.js';
import { confidenceLabel } from '../../core/coachContracts.js';
import { reputationOf, reputationLevel, coachSalary } from '../../core/coachReputation.js';
import { money } from '../../core/economy.js';
import { PHILOSOPHIES, philosophyOf } from '../../core/coachStyle.js';
import { coachLifeOf } from '../../core/coachLife.js';
import { isCup, cupGoalText } from '../../core/coachGoals.js';
import { yearOf } from '../../core/years.js';
import { bondChip } from '../lifeParts.js';
import { deletePerson } from '../personDelete.js';
import { icon } from '../icons.js';

const repText=(state,p)=>{const r=reputationOf(state,p),l=reputationLevel(r);return l.emoji+' '+r.toLocaleString('es-AR')+' · '+l.label;};

const btn=(label,fn)=>h('button',{type:'button',class:'btn btn-primary',onclick:fn},label);
const allCoaches=state=>[...state.persons.values()].filter(p=>isCoach(p) && !p.archived);
const seasonName=(state,id)=>{
  const s=state.seasons.get(id);
  return s ? state.competitions.get(s.competitionId).name+' · '+s.label : 'Pretemporada';
};
const endNames={expired:'Contrato finalizado',dismissed:'Despedido',resigned:'Renuncia',replaced:'Reemplazado',release:'Liberado',transfer:'Transferido',role_change:'Cambio de rol',removed:'Baja',team_removed:'Club archivado',interim_end:'Fin del interinato',retired:'Se retiró'};
async function create(teamId=null) {
  if (await openPersonForm({teamId,defaultRole:'dt',coachOnly:true})) await app.refresh();
}
async function sign(state,coach,team) {
  const options=coach?[...state.teams.values()].filter(t=>!t.archived && !t.soloPlayerId && !headCoachOf(state,t.id)):
    allCoaches(state).filter(p=>!activeStintOf(state,p.id));
  const select=h('select',{required:true},options.map(o=>h('option',{value:o.id},coach?o.name+' · ELO '+Math.round(o.elo):o.name+' · '+repText(state,o)+' · pide '+money(coachSalary(reputationOf(state,o)))+' por temporada')));
  const result=await formModal({title:coach?'Contratar a '+coach.name:'Contratar DT para '+team.name,submitLabel:'Firmar contrato',
    body:[options.length?field(coach?'Club con vacante':'DT libre',select):h('p',null,'Sin opciones disponibles.')],
    onSubmit:()=>app.session.run(s=>hireCoach(s,coach?.id??select.value,team?.id??select.value))});
  if (result) await app.refresh();
}

export function coachesView() {
  const state=app.session.state, careers=coachCareers(state);
  const search=h('input',{type:'search',placeholder:'Nombre del DT','aria-label':'Buscar DT'});
  const filter=h('select',{'aria-label':'Estado'},[['all','Todos'],['free','Libres'],['signed','Contratados']].map(([v,n])=>h('option',{value:v},n)));
  const order=h('select',{'aria-label':'Ordenar DT'},[['rep','Reputación'],['elo','ELO'],['titles','Títulos'],['played','Partidos dirigidos']].map(([v,n])=>h('option',{value:v},n)));
  const grid=h('div',{class:'coach-grid'});
  function draw() {
    const score=(c,p)=>order.value==='rep'?reputationOf(state,p):order.value==='titles'?c.titles.length:c[order.value];
    const list=allCoaches(state).filter(p=>p.name.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()) &&
      (filter.value==='all' || !!activeStintOf(state,p.id)===(filter.value==='signed')))
      .sort((a,b)=>score(careers.get(b.id),b)-score(careers.get(a.id),a) || a.name.localeCompare(b.name,'es'));
    replace(grid,list.length?list.map(p=>{
      const c=careers.get(p.id),stint=activeStintOf(state,p.id);
      return h('article',{class:'panel coach-card'},h('a',{class:'coach-head',href:'#/u/'+state.meta.id+'/person/'+p.id},avatar(state,p,'lg'),
        h('div',null,h('small',null,stint?.contract?.interim?'Interino':stint?'Empleado':'Libre'),h('h2',null,p.name),h('strong',{class:'coach-rep'},repText(state,p)),h('small',{class:'muted'},PHILOSOPHIES[philosophyOf(state,p)].emoji+' '+PHILOSOPHIES[philosophyOf(state,p)].label+' · ELO '+Math.round(c.elo)))),
        stint?teamLink(state,stint.teamId):h('span',{class:'muted'},'Sin club'),
        h('p',null,c.played+' PJ · '+c.pct+' % de victorias · '+c.titles.length+' títulos'+(stint?.contract?.salary?' · cobra '+money(stint.contract.salary):' · pide '+money(coachSalary(reputationOf(state,p))))),
        h('div',{class:'actions actions-wrap'},stint?null:btn('Contratar',()=>sign(state,p,null)),
          h('button',{type:'button',class:'btn',onclick:()=>deletePerson(p,{stay:true})},icon('trash',16),'Eliminar')));
    }):h('p',{class:'muted'},'No hay DT que coincidan.'));
  }
  search.oninput=draw; filter.onchange=draw; order.onchange=draw; draw();
  return universeShell({active:'coaches',content:[h('div',{class:'page-head'},h('h1',null,'Directores técnicos'),btn('Crear DT',()=>create())),
    h('div',{class:'coach-controls'},field('Buscar DT',search),field('Estado',filter),field('Ordenar por',order)),grid]});
}

export function clubCoaches(state,team) {
  const stints=[...state.stints.values()].filter(s=>s.teamId===team.id && isCoach(s)).reverse();
  const coach=headCoachOf(state,team.id);
  const stint=coach&&activeStintOf(state,coach.id), life=coach&&coachLifeOf(state,coach);
  const philo=coach&&PHILOSOPHIES[philosophyOf(state,coach)];
  return [h('section',{class:'panel ct-current'},h('div',{class:'panel-head'},h('h2',null,'Dirección técnica'),stints.length?h('small',{class:'muted'},'Historial completo en Historia → Técnicos'):null),
    coach?h('a',{class:'ct-current-card',href:'#/u/'+state.meta.id+'/person/'+coach.id},avatar(state,coach,'md'),
      h('div',null,h('small',null,stint?.contract?.interim?'DT interino':'DT actual'),h('strong',null,coach.name),
        h('span',{class:'muted small'},repText(state,coach)+' · '+philo.emoji+' '+philo.label)),
      life?.bonds?.[team.id]!==undefined?bondChip(life.bonds[team.id]):null):h('p',null,'Puesto vacante'),
    !team.archived && !team.soloPlayerId && !coach?h('div',{class:'actions actions-wrap'},btn('Contratar DT libre',()=>sign(state,null,team)),btn('Crear y contratar DT',()=>create(team.id))):null,
    null)];
}

export function coachProfile(state,p) {
  const c=coachCareers(state).get(p.id);
  if (!c) return null;
  const stints=(state.index().stintsByPerson.get(p.id)??[]).filter(s=>isCoach(s)).slice().reverse();
  return h('section',{class:'panel coach-profile'},h('h2',null,'Carrera como DT'),
    h('div',{class:'coach-totals'},[['Reputación',reputationOf(state,p).toLocaleString('es-AR')],['Nivel',reputationLevel(reputationOf(state,p)).emoji+' '+reputationLevel(reputationOf(state,p)).label],['ELO',Math.round(c.elo)],['Partidos',c.played],['Victorias',c.won],['Empates',c.drawn],['Derrotas',c.lost],['Victorias (%)',c.pct],['Títulos',c.titles.length],['Años',new Set([...c.seasons.values()].map(r=>yearOf(state.seasons.get(r.seasonId)))).size]].map(([label,value])=>h('div',null,h('strong',null,value),h('small',null,label)))),
    c.best?h('p',null,'Mejor temporada · '+seasonName(state,c.best.seasonId)+' · ',teamLink(state,c.best.teamId),' · '+c.best.won+' victorias en '+c.best.played+' partidos'):null,
    c.titles.length?h('p',null,'Mayor logro · Campeón de '+seasonName(state,c.titles.at(-1).id)):
      c.best?.place?h('p',null,'Mejor puesto del club · '+c.best.place+'° en '+seasonName(state,c.best.seasonId)):null,
    c.titles.length?h('details',null,h('summary',null,'Palmarés'),h('ul',null,c.titles.map(s=>h('li',null,seasonName(state,s.id))))):null,
    stints.map(s=>{
      const ct=s.contract, rows=[...c.seasons.values()].filter(r=>r.stintId===s.id);
      return h('div',{class:'coach-stint'},h('h3',null,teamLink(state,s.teamId)),h('strong',null,endNames[s.endReason]??'Contrato vigente'),
        ct && s.secondRole && s.toSeq==null?h('p',null,'Continuidad por doble cargo · '+(ct.consecutiveLosses??0)+' derrotas consecutivas'):ct?h('p',null,'Firma · '+seasonName(state,ct.signedSeasonId)+' · Duración: '+ct.duration+' temporadas · Restantes: '+(s.toSeq==null?Math.max(0,ct.remaining):0)+(ct.salary?' · Sueldo: '+money(ct.salary)+' por temporada':'')+(ct.renewals?' · Renovó '+ct.renewals+(ct.renewals===1?' vez':' veces'):'')+(ct.renewal&&s.toSeq==null?' · Esperando tu decisión para renovar':'')+(ct.exitReason&&s.toSeq!=null?' · Se fue porque '+ct.exitReason:'')):null,
        ct?h('p',null,'Confianza · '+(s.endReason==='dismissed'?'Despedido':confidenceLabel(ct.confidence))+' ('+Math.round(ct.confidence)+'/100)'):null,
        rows.map(r=>h('p',null,seasonName(state,r.seasonId)+' · '+r.played+' PJ · '+r.won+' G / '+r.drawn+' E / '+r.lost+' P'+(isCup(state.seasons.get(r.seasonId))?(ct?.cupGoals?.[r.seasonId]?' · Objetivo: '+cupGoalText(state.seasons.get(r.seasonId),ct.cupGoals[r.seasonId]).toLowerCase():''):ct?.goals?.[r.seasonId]?' · Objetivo: '+(ct.goals[r.seasonId]===1?'pelear por el título':'terminar entre los primeros '+ct.goals[r.seasonId]):''))));
    }),
    h('details',null,h('summary',null,'Evolución del ELO'),h('p',null,'Inicial · '+(p.initialCoachElo??500)),h('ol',null,c.evolution.map(e=>h('li',null,e.matchId?h('a',{href:'#/u/'+state.meta.id+'/match/'+e.matchId},seasonName(state,e.seasonId)+' · Fecha '+state.matches.get(e.matchId).matchday):'Cierre de '+seasonName(state,e.seasonId),' · ELO '+e.elo)))));
}

