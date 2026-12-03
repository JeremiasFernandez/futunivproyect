import { h,replace } from './dom.js';
import { crest,teamLink } from './components.js';
import { seasonLink } from './statsParts.js';

export function gradeColor(n){
  if(!Number.isFinite(n)) return 'missing';
  if(n<5) return 'violet';
  if(n<6) return 'red';
  if(n<7) return 'yellow';
  if(n<8) return 'green';
  return n<10?'forest':'sky';
}
const number=n=>Number.isFinite(n)?n.toLocaleString('es-AR',{maximumFractionDigits:2}):'—';
function grade(n){
  return h('strong',{class:'grade-square grade-'+gradeColor(n),title:'Nota media'},number(n));
}
export function seasonCards(state,career){
  if(!career.periods.length) return h('p',{class:'muted'},'Todavía no hay participaciones registradas.');
  return h('ol',{class:'career-periods'},career.periods.map(row=>{
    const {teamId,season}=row.logs[0],club=state.teams.get(teamId);
    return h('li',null,crest(state,club,'md'),h('div',null,teamLink(state,teamId),
      h('p',null,seasonLink(state,season)),h('small',null,row.played+' PJ')),
      h('div',null,grade(row.rating),h('small',null,'Media')));
  }));
}

function graph(title,values,color){
  const valid=values.filter(Number.isFinite);
  if(!valid.length) return h('section',{class:'trend-panel'},h('h3',null,title),h('p',null,'—'));
  const low=valid.reduce((a,b)=>Math.min(a,b)),high=valid.reduce((a,b)=>Math.max(a,b));
  const x=i=>6+i/Math.max(1,values.length-1)*288;
  const y=v=>high===low?44:78-(v-low)/(high-low)*66;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 300 90');svg.setAttribute('aria-label',title);svg.setAttribute('role','img');
  function shape(name,attributes){
    const el=document.createElementNS(svg.namespaceURI,name);
    for(const [k,v] of Object.entries(attributes)) el.setAttribute(k,v);
    svg.append(el);
  }
  let path='',connected=false;
  values.forEach((v,i)=>{
    if(!Number.isFinite(v)){connected=false;return;}
    path+=(connected?' L':' M')+x(i)+' '+y(v);connected=true;
    if(values.length<55 || !Number.isFinite(values[i-1]) && !Number.isFinite(values[i+1])) shape('circle',{cx:x(i),cy:y(v),r:2.8,fill:color});
  });
  shape('path',{d:path,stroke:color,'stroke-width':2.7,fill:'none'});
  return h('section',{class:'trend-panel'},h('h3',null,title),svg,h('small',null,'Mín. '+number(low)+' · Máx. '+number(high)));
}

export function evolutionView(state,career,id){
  const logs=career.evolution.slice().reverse();
  const history=(state.index().stintsByPerson.get(id)??[]);
  const clubs=h('p',null,'Clubes · ',history.map((s,i)=>[i?' → ':'',teamLink(state,s.teamId)]));
  if(!logs.length) return h('section',{class:'panel'},clubs,h('p',null,'La evolución comienza con el primer partido registrado.'));
  const detail=h('div',{class:'match-snapshot','aria-live':'polite'});
  const slider=h('input',{type:'range',min:0,max:logs.length-1,value:logs.length-1,'aria-label':'Consultar actuación'});
  function draw(){
    const log=logs[Number(slider.value)];
    replace(detail,crest(state,state.teams.get(log.teamId),'md'),h('div',null,teamLink(state,log.teamId),h('p',null,seasonLink(state,log.season),' · Fecha '+log.match.matchday),
      h('strong',null,'ELO '+number(log.player.eloAfter))),h('div',null,grade(log.player.rating),h('small',null,'Nota')));
  }
  slider.oninput=draw;draw();
  const rated=career.periods.filter(r=>Number.isFinite(r.rating)).sort((a,b)=>b.rating-a.rating);
  const highlight=(label,r)=>r?h('div',{class:'trend-panel'},h('small',null,label),h('p',null,seasonLink(state,r.logs[0].season),' · ',teamLink(state,r.logs[0].teamId)),grade(r.rating)):null;
  return h('section',{class:'career-trends'},h('div',{class:'trend-grid'},
    graph('ELO por partido',[logs[0].player.eloBefore,...logs.map(l=>l.player.eloAfter)],'#68ceff'),
    graph('Nota media · últimos 10 partidos',logs.map(l=>l.rollingRating),'#78e5a9')),
    h('div',{class:'trend-panel'},h('h3',null,'Recorrido por partido'),slider,detail,clubs),
    h('div',{class:'trend-grid'},highlight('Mejor período',rated[0]),rated.length>1?highlight('Menor media',rated.at(-1)):null));
}
