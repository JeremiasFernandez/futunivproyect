import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession,fullTeam} from './helpers.js';
import {createCompetition} from '../src/core/competitions.js';
import {createSeason,startSeason} from '../src/core/seasons.js';
import {simulateMatchday} from '../src/core/simulation.js';
import {createPerson} from '../src/core/people.js';
import {fillVacancies} from '../src/core/coaches.js';
import {resolveEvent,coverMatch} from '../src/core/universeEvents.js';
import {activeStintOf} from '../src/core/selectors.js';
import {setPrincipal} from '../src/core/rivalries.js';

test('una oferta firmada conserva identidad y una propuesta vencida deja constancia',async()=>{
  const {session}=await newSession(),s=session.state,a=fullTeam(s,'Alba'),b=fullTeam(s,'Sur');
  const p=[...s.persons.values()].find(x=>x.role==='delantero');
  const stint=activeStintOf(s,p.id);
  const event={key:'oferta',teamId:a.id,personId:p.id,stintId:stint.id,title:'Oferta',body:'Propuesta',choices:[{action:'move',value:b.id,label:'Firmar por Sur'}]};
  s.meta.newsroom={events:[event,{...event,key:'anterior'}],dates:{},articles:[],countdown:2};
  resolveEvent(s,event.key,0);assert.equal(activeStintOf(s,p.id).teamId,b.id);assert.deepEqual(event.outcome,{choice:"Firmar por Sur",applied:true,changes:[p.name+" dejó Alba.","Se incorporó a Sur."]});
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
      assert.ok(gap<=3);gap=0;
      const e=d.events.at(-1);assert.notEqual(e.personId,coach.id);
      const index=e.choices.findIndex(c=>c.action==='move');
      resolveEvent(s,e.key,Math.max(index,0));
      if(index>=0) assert.equal(activeStintOf(s,e.personId)?.teamId??null,e.choices[index].value);
      const count=d.articles.length;resolveEvent(s,e.key,0);assert.equal(d.articles.length,count);decisions++;
    }else assert.ok(gap<=2);
  }
  assert.ok(decisions>=4);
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
