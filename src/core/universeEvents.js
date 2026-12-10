import { seasonTitles } from './titles.js';
import { newsroom,publish } from './press.js';
import { isPrincipalDerby, qualityLine } from './matchAlerts.js';
import { matchQuality } from './matchQuality.js';
import { createRng } from './prng.js';
import { membersOf,activeStintOf,incompleteAfterLeaving,squadFull } from './selectors.js';
import { isPlayerRole,isCoach } from './constants.js';
import { movePerson } from './transfers.js';
import { updatePerson } from './people.js';
import { DomainError } from './errors.js';

const stories=[
 ['market','Dos llamados al representante','quiere escuchar las propuestas que llegaron al club.'],
 ['release','Un lugar en el mercado','pide el pase libre para buscar otro proyecto.'],
 ['position','Una prueba por la banda','quiere probar otra posición en la cancha.'],
 ['captain','¿Quién lleva la cinta?','pide la capitanía antes de la próxima fecha.'],
 ['return','Una puerta que vuelve a abrirse','tiene la oportunidad de volver a un club de su carrera.'],
 ['voice','La voz del vestuario','se ofrece para hablar en nombre del plantel.'],
 ['academy','De la cancha al semillero','propone una jornada con las inferiores.'],
 ['press','La pregunta incómoda','quiere hablar en conferencia sobre el clima del vestuario.'],
 ['fans','Una práctica a puertas abiertas','propone invitar a la hinchada al entrenamiento.'],
 ['derby','Palabra de clásico','quiere enviar un mensaje a la hinchada sobre su clásico rival.']
];
const option=(label,action='story',value=null)=>({label,action,value});
const narrative={
 voice:['Darle la palabra','Elegir una vocería compartida'],academy:['Organizar una clínica','Armar una charla con los juveniles'],
 press:['Convocar a la prensa','Resolverlo en el vestuario'],fans:['Abrir la práctica','Organizar un encuentro después'],
 derby:['Respaldar un mensaje de confianza','Pedirle un saludo al rival']
};
function generate(state,desk,rng,key) {
  const pending=desk.events.filter(e=>!e.answer);
  if(pending.length>=3) return;
  const teams=[...state.teams.values()].filter(t=>!t.archived);
  const recent=desk.events.slice(-3);
  const shuffled=items=>items.map(item=>({item,n:rng.next()})).sort((a,b)=>a.n-b.n).map(x=>x.item);
  for(const team of shuffled(teams).sort((a,b)=>recent.filter(e=>e.teamId===a.id).length-recent.filter(e=>e.teamId===b.id).length)){
    const players=shuffled(membersOf(state,team.id).filter(p=>isPlayerRole(p.role)&&!isCoach(p)&&!pending.some(e=>e.personId===p.id)));
    for(const p of players){
      const mobile=!team.soloPlayerId&&!incompleteAfterLeaving(state,p.id);
      const targets=shuffled(teams.filter(t=>t!==team&&!t.soloPlayerId&&!squadFull(state,t.id))).slice(0,2);
      const priorClub=(state.index().stintsByPerson.get(p.id)??[]).slice().reverse()
        .map(st=>state.teams.get(st.teamId)).find(t=>t&&!t.archived&&!t.soloPlayerId&&t.id!==team.id&&!squadFull(state,t.id));
      const kinds=stories.filter(([k])=> k==='return'?mobile&&priorClub:k==='captain'?team.captainStint!==activeStintOf(state,p.id).id:k==='market'?mobile&&targets.length:k==='release'?mobile:k==='position'?p.role!=='arquero':k==='derby'?team.principalId:true);
      const [kind,title,lead]=shuffled(kinds).sort((a,b)=>recent.filter(e=>e.kind===a[0]).length-recent.filter(e=>e.kind===b[0]).length)[0];
      let choices;
      if(kind==='captain') choices=[option('Entregarle la cinta','captain'),option('Postergar la elección')];
      else if(kind==='return') choices=[option('Volver a '+priorClub.name,'move',priorClub.id),option('Seguir en '+team.name)];
      else if(kind==='market') choices=[...targets.map(t=>option('Fichar por '+t.name,'move',t.id)),option('Rechazar las ofertas')];
      else if(kind==='release') choices=[option('Conceder el pase libre','move'),option('Acordar su continuidad')];
      else if(kind==='position'){const role=p.role==='delantero'?'mediocampista':'delantero';choices=[option('Probar como '+role,'position',role),option('Mantener su posición')];}
      else choices=narrative[kind].map(label=>option(label));
      desk.events.push({key,teamId:team.id,personId:p.id,stintId:activeStintOf(state,p.id).id,kind,title,
        body:p.name+', de '+team.name+', '+lead,choices,date:Date.now()});return;
    }
  }
}

export function resolveEvent(state,key,index) {
  const e=newsroom(state).events.find(item=>item.key===key);
  if(!e || e.answer || !e.choices[index]) return;
  const choice=e.choices[index], person=state.persons.get(e.personId);
  try {
    if(!person || person.archived || isCoach(person) || activeStintOf(state,e.personId)?.id!==e.stintId)
      throw new DomainError('La situación del integrante cambió.');
    const club=state.teams.get(e.teamId);
    let changes=['Respuesta narrativa. Se registró la decisión sin cambios deportivos ni contractuales.'];
    if(choice.action==='move'){
      movePerson(state,person.id,choice.value);
      changes=[person.name+' dejó '+club.name+'.',choice.value?'Se incorporó a '+state.teams.get(choice.value).name+'.':'Ahora es agente libre.'];
    }
    if(choice.action==='captain'){
      const previous=state.stints.get(club.captainStint);
      changes=[person.name+' recibió la cinta de capitán de '+club.name+'.'];
      if(previous?.toSeq===null && previous.personId!==person.id) changes.push(state.persons.get(previous.personId).name+' dejó la capitanía.');
      const team=state.teams.get(e.teamId);team.captainStint=e.stintId;state.put('teams',team);
    }
    if(choice.action==='position'){
      const previous=person.role;
      updatePerson(state,person.id,{role:choice.value});
      changes=[person.name+' pasó de '+previous+' a '+person.role+' en '+club.name+'.'];
      if(club.captainStint===e.stintId) {
        club.captainStint=activeStintOf(state,person.id).id;state.put('teams',club);
      }
    }
    e.outcome={choice:choice.label,applied:true,changes};
    e.answer=choice.label;
    publish(state,'decision/'+key,'Vestuario',e.title,e.body+' La decisión del club fue «'+choice.label+'».',e.teamId);
  } catch(error){
    if(!(error instanceof DomainError)) throw error;
    e.answer='Sin efecto. '+error.message;
    e.outcome={choice:choice.label,applied:false,changes:[error.message]};
  }
  state.touchMeta();
  return e.outcome;
}

export function coverMatch(state,season,m) {
  if(state.meta.config.pressEnabled===false) return;
  const desk=newsroom(state),h=state.teams.get(m.homeId),a=state.teams.get(m.awayId);
  const comp=state.competitions.get(season.competitionId).name;
  const score=m.result.home+'–'+m.result.away;
  const line=h.name+' '+score+' '+a.name+'. '+comp+' · '+season.label+' · Fecha '+m.matchday+'.';
  const derby=isPrincipalDerby(state,m);
  const big=Math.abs(m.result.home-m.result.away)>=4;
  const winner=m.result.home>=m.result.away?h:a;
  const about={matchId:m.id};
  const partidazo=(matchQuality(state,m)?.score??0)>=9;
  const draw=m.result.home===m.result.away;
  // Solo lo que de verdad es noticia: el clásico principal, los partidazos y las goleadas históricas.
  if(derby||big||partidazo) publish(state,m.id,'Cancha',derby?(draw?'Clásico igualado: '+h.name+' '+score+' '+a.name:winner.name+' se quedó con el clásico'):partidazo?'¡Partidazo! '+h.name+' '+score+' '+a.name:winner.name+' gana por goleada',line+qualityLine(state,m),draw?h.id:winner.id,null,{...about,minor:!partidazo});
  const tie=state.ties.get(m.tieId);
  const rounds=season.structure?.rounds?.length??0;
  if(tie?.winnerId && !tie.third && season.status!=='finished' && tie.round>=rounds-2){ // solo semifinales: quién llega a la final
    const through=state.teams.get(tie.winnerId),out=state.teams.get(tie.a===through.id?tie.b:tie.a);
    const final=tie.round===rounds-2;
    publish(state,'round/'+tie.id,'Copas',final?through.name+' es finalista de '+comp:through.name+' sigue en carrera',line+' La serie dejó a '+out.name+' fuera de la competición.',through.id,null,{...about,minor:!final});
  }
  for (const title of seasonTitles(season)) {
    if (title.titleScope && title.awardMatchId !== m.id) continue;
    const club=state.teams.get(title.championId);
    publish(state,'title/'+season.id+(title.titleScope ? '/'+title.titleScope : ''),'Campeones','¡La copa es de '+club.name+'!',club.name+' se consagró en '+comp+' · '+title.label+'.',club.id);
  }
  const key=[season.id,m.stage,m.matchday].join('/');
  if(desk.dates[key]) return;
  const day=[...state.matches.values()].filter(x=>x.seasonId===season.id&&x.stage===m.stage&&x.matchday===m.matchday);
  if(day.some(x=>!x.result)) return;
  desk.dates[key]=true;
  const rng=createRng(state.meta.seed+'|redacción|'+key);
  if(!desk.countdown) desk.countdown=1+Math.floor(rng.next()*3);
  if(--desk.countdown===0) generate(state,desk,rng,key);
  state.touchMeta();
}
