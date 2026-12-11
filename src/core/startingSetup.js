import { DEFAULT_ELO } from './constants.js';
import { STORES } from './state.js';

// Retain editable configuration and current rosters. A prepared season carries
// only its entrants and rules, never a fixture or any competitive history.
export function startingSetup(raw) {
  const {initialSetup, newsroom, ...meta} = raw.meta;
  const data = structuredClone({...raw,meta});
  const progressed = data.matches.some(m=>m.result) || data.seasons.some(s=>s.status==='finished');
  if (progressed) data.meta.federationPrestige=1;
  data.meta.divisions=data.meta.divisions?.map(({id,up,down})=>({id,up,down,number:1})) ?? [];
  data.teams=data.teams.filter(t=>!t.archived);
  data.persons=data.persons.filter(p=>!p.archived);
  data.competitions=data.competitions.filter(c=>!c.archived);
  const teamIds=new Set(data.teams.map(t=>t.id));
  const people=new Set(data.persons.map(p=>p.id));
  const comps=new Set(data.competitions.map(c=>c.id));
  data.meta.divisions=data.meta.divisions.filter(l=>comps.has(l.id));
  for(const team of data.teams){
    if(progressed) team.elo=DEFAULT_ELO;
    delete team.superAyudin;delete team.supporters;delete team.captainStint;
  }
  for(const person of data.persons){
    if(progressed && person.elo!=null)person.elo=DEFAULT_ELO;
    if(person.initialCoachElo!=null)person.coachElo=person.initialCoachElo;
    if(person.life) resetLife(person.life);
  }
  data.stints=data.stints.filter(s=>s.toSeq==null && people.has(s.personId) && teamIds.has(s.teamId));
  for(const stint of data.stints){
    stint.reason='created';
    if(stint.contract){
      const {duration}=stint.contract;
      stint.contract={duration,remaining:duration,signedSeasonId:null,confidence:65,seasons:[],lastSeasonEnd:0,goals:{}};
    }
  }
  const seasons=[];
  for(const comp of data.competitions){
    const edition=data.seasons.filter(s=>s.competitionId===comp.id).sort((a,b)=>b.number-a.number)[0];
    if(!edition)continue;
    const ids=edition.participantIds.filter(id=>teamIds.has(id));
    seasons.push({id:edition.id,competitionId:comp.id,number:1,label:edition.number===1?edition.label:'Temporada 1',
      config:edition.config,participantIds:ids,selectionBase:[],...(edition.labelOnlyIds ? {labelOnlyIds:edition.labelOnlyIds.filter(id=>teamIds.has(id))} : {}),status:'setup',championId:null,drawNonce:0,
      structure:null,createdSeq:edition.createdSeq,startedSeq:null,finishedSeq:null});
  }
  data.seasons=seasons;
  data.matches=[];data.ties=[];data.transfers=[];
  return data;
}

// Sin partidos jugados, la vida del jugador arranca de cero: se conservan rasgos, edad, ánimo y vínculos,
// pero no los partidos, goles, hitos ni lesiones de la partida de la que salió la plantilla.
function resetLife(life){
  Object.assign(life,{notes:[],bench:0,apps:0,goals:0,assists:0,titles:0,derbyGoals:0,milestones:[],aged:[],lastSeq:-1});
  for(const key of ['agedYear','injury','spell','feud','debt']) delete life[key];
}

export function captureStartingSetup(state) {
  if(state.meta.initialSetup || [...state.seasons.values()].some(s=>s.status!=='setup'))return;
  const raw={meta:state.meta};
  for(const key of STORES)raw[key]=[...state[key].values()];
  state.meta.initialSetup=startingSetup(raw);
  state.touchMeta();
}
