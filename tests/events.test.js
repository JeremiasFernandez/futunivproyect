import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession,fullTeam} from './helpers.js';
import {createCompetition} from '../src/core/competitions.js';
import {createSeason,startSeason} from '../src/core/seasons.js';
import {simulateMatchday} from '../src/core/simulation.js';
import {createPerson} from '../src/core/people.js';
import {fillVacancies} from '../src/core/coaches.js';
import {resolveEvent,coverMatch,pendingEvents} from '../src/core/universeEvents.js';
import {convertSolo} from '../src/core/soloTeams.js';
import {lifeOf} from '../src/core/lives.js';
import {activeStintOf,membersOf} from '../src/core/selectors.js';
import {setPrincipal} from '../src/core/rivalries.js';

test('una oferta firmada conserva identidad y una propuesta vencida deja constancia',async()=>{
  const {session}=await newSession(),s=session.state,a=fullTeam(s,'Alba'),b=fullTeam(s,'Sur');
  const p=[...s.persons.values()].find(x=>x.role==='delantero');
  const stint=activeStintOf(s,p.id);
  const event={key:'oferta',teamId:a.id,personId:p.id,stintId:stint.id,title:'Oferta',body:'Propuesta',choices:[{action:'move',value:b.id,label:'Firmar por Sur'}]};
  s.meta.newsroom={events:[event,{...event,key:'anterior'}],dates:{},articles:[],countdown:2};
  resolveEvent(s,event.key,0);assert.equal(activeStintOf(s,p.id).teamId,b.id);assert.deepEqual(event.outcome,{choice:"Firmar por Sur",applied:true,changes:[p.name+" dejó Alba.","Se incorporó a Sur."],how:null});
  const count=s.transfers.size;resolveEvent(s,event.key,0);resolveEvent(s,'anterior',0);
  assert.equal(s.transfers.size,count);assert.match(s.meta.newsroom.events[1].answer,/Sin efecto/);
});

test('redacción por fecha, hechos, pausa, historial y pase efectivo una sola vez',async()=>{
  const {session,library}=await newSession(),s=session.state;
  const teams=Array.from({length:8},(_,i)=>fullTeam(s,'Club '+i));
  setPrincipal(s,teams[0].id,teams[1].id);
  teams.forEach(t=>{t.favorite=true;s.put('teams',t);}); // las noticias chicas salen para los favoritos
  const coach=createPerson(s,{name:'DT',role:'dt'});fillVacancies(s);
  assert.ok(activeStintOf(s,coach.id));assert.ok(s.meta.newsroom.articles.some(x=>x.title.includes('DT firma')));
  const comp=createCompetition(s,{name:'Liga',kind:'league',config:{legs:2}});
  const season=startSeason(s,createSeason(s,comp.id,{participantIds:teams.map(t=>t.id)}).id);
  let gap=0,decisions=0,dates=0;
  while(season.status==='active'){
    const d=s.meta.newsroom,prior=d.events.length;
    simulateMatchday(s,season.id);dates++;gap++;
    assert.equal(Object.keys(d.dates).length,dates);
    if(d.events.length>prior){
      assert.ok(gap<=4);gap=0;
      const e=d.events.at(-1);assert.notEqual(e.personId,coach.id);
      const index=e.choices.findIndex(c=>c.action==='move');
      resolveEvent(s,e.key,Math.max(index,0));
      if(index>=0) assert.equal(activeStintOf(s,e.personId)?.teamId??null,e.choices[index].value);
      const count=d.articles.length;resolveEvent(s,e.key,0);assert.equal(d.articles.length,count);decisions++;
    }else assert.ok(gap<=3);
  }
  assert.ok(decisions>=3);
  const d=s.meta.newsroom;
  assert.ok(d.articles.some(x=>/clásico/i.test(x.title)));
  assert.ok(d.articles.some(x=>x.category==='Campeones'&&x.teamId===season.championId));
  const last=[...s.matches.values()].at(-1),before=JSON.stringify(d);
  coverMatch(s,season,last);assert.equal(JSON.stringify(d),before);
  s.meta.config.pressEnabled=false;s.touchMeta();
  const next=startSeason(s,createSeason(s,comp.id,{participantIds:teams.map(t=>t.id)}).id);
  while(next.status==='active')simulateMatchday(s,next.id);
  assert.equal(JSON.stringify(d),before);
  await session.close();const reopened=await library.open(session.id);
  assert.deepEqual(reopened.state.meta.newsroom,d);assert.equal(reopened.state.meta.config.pressEnabled,false);
  const r=reopened.state;r.meta.config.pressEnabled=true;r.touchMeta();
  const again=startSeason(r,createSeason(r,comp.id,{participantIds:teams.map(t=>t.id)}).id);
  simulateMatchday(r,again.id);
  assert.equal(Object.keys(r.meta.newsroom.dates).length,dates+1);
});

async function league(n=8,{solo=false,config={}}={}){
  const {session}=await newSession(),s=session.state;
  Object.assign(s.meta.config,config);
  const teams=Array.from({length:n},(_,i)=>fullTeam(s,'Club '+i));
  if(solo) for(const t of teams) convertSolo(s,t.id,membersOf(s,t.id).find(p=>p.role==='delantero').id);
  const comp=createCompetition(s,{name:'Liga',kind:'league',config:{legs:2}});
  const season=startSeason(s,createSeason(s,comp.id,{participantIds:teams.map(t=>t.id)}).id);
  return {s,season,teams};
}

test('cada evento tiene dos opciones con consecuencias anunciadas y vence a las 3 fechas con la prudente',async()=>{
  const {s,season}=await league();
  let checked=0;
  while(season.status==='active'){
    simulateMatchday(s,season.id);
    for(const e of s.meta.newsroom.events){
      assert.equal(e.choices.length,2);
      assert.ok(e.choices.every(c=>c.effects&&c.hint));
      assert.notEqual(e.kind,'position');
      if(e.answer&&e.outcome.how==='timeout'){assert.equal(e.outcome.choice,e.choices[1].label);checked++;}
    }
    assert.ok(pendingEvents(s).every(e=>e.waited<3));
  }
  assert.ok(checked>=1);
});

test('eventos automáticos: se deciden solos y salen las dos opciones',async()=>{
  const picks=new Set();let total=0;
  for(let round=0;round<3;round++){
    const {s,season}=await league(10,{config:{autoEvents:true}});
    while(season.status==='active'){simulateMatchday(s,season.id);assert.equal(pendingEvents(s).length,0);}
    for(const e of s.meta.newsroom.events){assert.equal(e.outcome.how,'auto');picks.add(e.choices.indexOf(e.choices.find(c=>c.label===e.outcome.choice)));total++;}
  }
  assert.ok(total>=6);assert.deepEqual([...picks].sort(),[0,1]);
});

test('sin eventos en equipos de un solo jugador ni con la frecuencia apagada',async()=>{
  for(const opts of [{solo:true},{config:{eventFrequency:'off'}}]){
    const {s,season}=await league(6,opts);
    while(season.status==='active')simulateMatchday(s,season.id);
    assert.equal(s.meta.newsroom.events.length,0);
  }
});

test('las opciones cambian ánimo, hinchada, plata y suben juveniles',async()=>{
  const {session}=await newSession(),s=session.state,a=fullTeam(s,'Alba'),b=fullTeam(s,'Sur');
  const p=membersOf(s,a.id).find(x=>x.role==='delantero'),stint=activeStintOf(s,p.id);
  const mood=lifeOf(s,p).mood,fans=a.fans?.mood??10,size=membersOf(s,a.id).length;
  const base={teamId:a.id,personId:p.id,stintId:stint.id,title:'Prueba',body:'x',kind:'press'};
  s.meta.newsroom={events:[
    {...base,key:'uno',choices:[{label:'Bancarlo',effects:{mood:10,fans:-6}},{label:'No',effects:{}}]},
    {...base,key:'dos',kind:'academy',choices:[{label:'Subirlo',effects:{youth:true}},{label:'No',effects:{}}]},
    {...base,key:'tres',kind:'raise',choices:[{label:'Pagar',effects:{money:-50000}},{label:'No',effects:{}}]},
  ],dates:{},articles:[],countdown:2};
  resolveEvent(s,'uno',0);
  assert.ok(lifeOf(s,p).mood>mood);assert.ok(s.teams.get(a.id).fans.mood<fans);
  resolveEvent(s,'dos',0);assert.equal(membersOf(s,a.id).length,size+1);
  const before=s.teams.get(a.id).economy?.money;
  const out=resolveEvent(s,'tres',0);
  assert.ok(out.applied);
  if(before!==undefined) assert.equal(s.teams.get(a.id).economy.money,before-50000);
  void b;
});
