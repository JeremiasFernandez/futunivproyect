import { historyIndex } from './statistics.js';
import { DomainError } from './errors.js';

export function setPrincipal(state,id,rivalId) {
  const team=state.teams.get(id), rival=state.teams.get(rivalId);
  if (!team || team.archived || (rivalId!==null && (!rival || rival.archived || id===rivalId)))
    throw new DomainError('Elegí otro club activo de este universo.','BAD_RIVAL');
  for (const club of [team,rival].filter(Boolean)) {
    const old=state.teams.get(club.principalId);
    if (old?.principalId===club.id) {old.principalId=null;state.put('teams',old);}
    club.principalId=null;
  }
  team.principalId=rivalId;
  if (rival) {rival.principalId=id;state.put('teams',rival);}
  state.put('teams',team);
}

const cache=new WeakMap();
const blankPair=id=>({id,logs:[],wins:0,losses:0,draws:0,gf:0,ga:0,finals:new Set(),exits:new Set(),editions:new Set(),base:0,score:0,streak:0,last:null,biggest:null,shared:0});

// Suma un partido (visto desde un equipo) a su historial contra ese rival.
function absorbLog(state,idx,log) {
  const id=log.teamId, other=log.opponentId, m=log.match, sid=log.season.id;
  let pairs=idx.histories.get(id);
  if (!pairs) { pairs=new Map(); idx.histories.set(id,pairs); }
  const played=(idx.played.get(id)??0)+1;
  idx.played.set(id,played);
  idx.dirty.add(id);
  // Temporadas compartidas: cuando un equipo juega su primer partido de una temporada, suma con todos los que ya la jugaron.
  let seasons=idx.seasonsOf.get(id);
  if (!seasons) { seasons=new Set(); idx.seasonsOf.set(id,seasons); }
  if (!seasons.has(sid)) {
    seasons.add(sid);
    let teams=idx.teamsOf.get(sid);
    if (!teams) { teams=new Set(); idx.teamsOf.set(sid,teams); }
    for (const t of teams) { const a=id+'|'+t, b=t+'|'+id; idx.shared.set(a,(idx.shared.get(a)??0)+1); idx.shared.set(b,(idx.shared.get(b)??0)+1); idx.dirty.add(t); }
    teams.add(id);
  }
  if (!pairs.has(other)) pairs.set(other,blankPair(other));
  const p=pairs.get(other);
  p.logs.push(log);p.editions.add(sid);
  p.gf+=log.gf;p.ga+=log.ga;
  if (log.outcome==='win') p.wins++; else if(log.outcome==='loss') p.losses++; else p.draws++;
  p.streak=p.last===log.outcome?p.streak+1:1;p.last=log.outcome;
  const margin=Math.abs(log.gf-log.ga);
  if(margin && (!p.biggest || margin>Math.abs(p.biggest.gf-p.biggest.ga))) p.biggest=log;
  const tie=state.ties.get(m.tieId);
  if(tie && tie.round===log.season.structure?.rounds?.length-1) p.finals.add(tie.id);
  if(tie?.winnerId) p.exits.add(tie.id);
  let lead=0,trailed=false,ahead=false;
  for(const event of m.report?.events??[]) {
    if(event.type!=='goal' && event.type!=='penaltyGoal') continue;
    lead+=event.teamId===id?1:-1;trailed ||= lead<0;ahead ||= lead>0;
  }
  const comeback=(trailed && log.gf>log.ga)||(ahead && log.ga>log.gf);
  const recent=p.lastMeeting && played-p.lastMeeting<=5;
  p.lastMeeting=played;
  p.base+=3+Number(!!recent)+Number(margin<=1)*2+Number(log.gf+log.ga>=5)*2+Number(comeback)*3+
    Number(log.outcome==='loss')*2+Number(p.streak>=3);
}

// Lo que de cada club importa para los clásicos, para comparar sin armar textos.
function shapeOf(state) {
  const out=[];
  for (const t of state.teams.values()) out.push(t.id,!!t.archived,t.principalId??null,(t.historicRivalIds??[]).join(','));
  return out;
}
function sameShape(state,shape) {
  if (shape.length!==state.teams.size*4) return false;
  let i=0;
  for (const t of state.teams.values()) {
    if (shape[i]!==t.id || shape[i+1]!==!!t.archived || shape[i+2]!==(t.principalId??null)) return false;
    const r=t.historicRivalIds;
    if (r?.length ? shape[i+3]!==r.join(',') : shape[i+3]!=='') return false;
    i+=4;
  }
  return true;
}

// Historial de cada cruce y los dos clásicos secundarios de cada club.
// Es incremental: solo procesa los partidos nuevos del índice histórico. Si el índice se reconstruyó, arranca de cero.
export function rivalryIndex(state) {
  const cached=cache.get(state);
  if (cached?.version===state.version) return cached;
  const history=historyIndex(state);
  // La huella de los clásicos cargados solo se rearma si algún club cambió algo que la afecta (los clubes se
  // escriben en cada partido por el ELO o los hinchas: antes se armaba el texto en cada consulta).
  const tv=state.storeVer?.teams ?? -1;
  let teamsPrint=cached && cached.teamsVer===tv && tv>=0 ? cached.teamsPrint : '';
  if (!teamsPrint && cached?.teamsShape && sameShape(state,cached.teamsShape)) teamsPrint=cached.teamsPrint;
  if (!teamsPrint) for (const t of state.teams.values()) teamsPrint+=t.id+(t.archived?'x':'')+(t.principalId??'')+(t.historicRivalIds??[]).join(',')+';';
  if (cached?.built===history.built && cached.rev===history.rev && cached.teamsPrint===teamsPrint) { cached.version=state.version; cached.teamsVer=tv; return cached; }
  const idx=cached?.built===history.built ? cached
    : {done:0,histories:new Map(),played:new Map(),seasonsOf:new Map(),teamsOf:new Map(),shared:new Map(),auto:new Map(),dirty:new Set()};
  for (; idx.done<history.matches.length; idx.done++) for (const log of history.matches[idx.done].teams) absorbLog(state,idx,log);
  // Solo se recalculan los clubes que jugaron (o cuyos rivales comparten una temporada nueva); si cambió algún clásico cargado, todos.
  const ids=idx.teamsPrint===teamsPrint ? [...idx.dirty] : [...idx.histories.keys()];
  idx.dirty.clear();
  for (const id of ids) {
    const pairs=idx.histories.get(id);
    if (!pairs) continue;
    for(const p of pairs.values()) {
      p.shared=idx.shared.get(id+'|'+p.id)??0;
      p.score=p.base+p.editions.size+p.shared+6*p.finals.size+3*p.exits.size;
    }
    const team=state.teams.get(id);
    idx.auto.set(id,[...pairs.values()].filter(p=>!team?.archived && !state.teams.get(p.id)?.archived && p.id!==team?.principalId &&
      (p.logs.length>=3 || (p.logs.length>=2 && p.finals.size>0)))
      .sort((a,b)=>b.score-a.score || b.logs.length-a.logs.length || a.id.localeCompare(b.id)).slice(0,2).map(p=>p.id));
  }
  const secondaries=new Map(idx.auto);
  for (const team of state.teams.values()) {
    if (team.archived || !team.historicRivalIds?.length) continue;
    const fixed = team.historicRivalIds.filter(id=>{
      const rival=state.teams.get(id);
      return rival && !rival.archived && id!==team.principalId && id!==team.id;
    });
    secondaries.set(team.id,[...new Set([...fixed,...(secondaries.get(team.id) || [])])]);
  }
  Object.assign(idx,{version:state.version,built:history.built,rev:history.rev,teamsPrint,teamsVer:tv,teamsShape:shapeOf(state),secondaries});
  cache.set(state,idx);
  return idx;
}

export function rivalryType(state,a,b) {
  if(!a || !b || a===b) return null;
  if(state.teams.get(a)?.principalId===b) return 'principal';
  const {secondaries}=rivalryIndex(state);
  return secondaries.get(a)?.includes(b)||secondaries.get(b)?.includes(a)?'secundario':null;
}

export function matchRivalry(state,m) {
  return m.result ? m.report?.rivalry?.type??null : rivalryType(state,m.homeId,m.awayId);
}

export function derbyDelta(normal,type,home,away) {
  const factor=type==='principal'?1.75:type==='secundario'?1.35:1;
  const scaled=Math.round(normal*factor*100)/100;
  const delta=type?Math.max(-Math.min(15,home),Math.min(15,away,scaled)):normal;
  return {type,factor,base:normal,delta};
}
