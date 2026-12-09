import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createPerson } from '../src/core/people.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason,startSeason,recordMatchResult } from '../src/core/seasons.js';
import { seasonMatches } from '../src/core/compQueries.js';
import { headCoachOf,activeStintOf } from '../src/core/selectors.js';
import { simulateMatch,simulateMatchday } from '../src/core/simulation.js';
import { fillVacancies,hireCoach,migrateCoaches,tacticalEdge } from '../src/core/coaches.js';
import { coachCareers } from '../src/core/coachCareer.js';
import { UniverseState,STORES } from '../src/core/state.js';

const edition=(s,c,teams)=>startSeason(s,createSeason(s,c.id,{participantIds:teams.map(t=>t.id)}).id);
const finish=(s,season)=>{while(season.status==='active') simulateMatchday(s,season.id);};
const dt=(s,name,coachElo)=>createPerson(s,{name,role:'dt',coachElo});

test('mercado por reputación, contrato exclusivo, firma manual y reapertura',async()=>{
  const {session,library,entry}=await newSession(), s=session.state;
  const clubs=[20,500,900].map(n=>fullTeam(s,'Club '+n,n));
  // El club más grande se queda con el de más reputación; el más chico, con el de menos.
  const people=[[500,700],[500,1600],[500,2500],[90,400]].map(([elo,rep],i)=>{const p=dt(s,'DT '+i,elo);p.coachRep=rep;return p;});
  throwsDomain(()=>dt(s,'Inválido',-5),'BAD_COACH_ELO');
  fillVacancies(s); fillVacancies(s);
  for(const [i,t] of clubs.entries()) assert.equal(headCoachOf(s,t.id).id,people[i].id);
  assert.equal(activeStintOf(s,people[3].id),null);
  const extra=fullTeam(s,'Extra',92);
  throwsDomain(()=>hireCoach(s,people[0].id,extra.id),'COACH_UNAVAILABLE');
  throwsDomain(()=>hireCoach(s,people[3].id,clubs[0].id),'COACH_VACANCY');
  const signed=hireCoach(s,people[3].id,extra.id);
  await session.close();
  const reopened=await library.open(entry.id);
  assert.deepEqual(activeStintOf(reopened.state,people[3].id),signed);
  assert.equal(reopened.state.persons.get(people[3].id).coachElo,90);
});

test('los contratos se cuentan en temporadas de liga: las copas no los consumen; al vencer, renueva o se va',async()=>{
  const {session}=await newSession(), s=session.state;
  s.meta.config.coachStability='off';
  s.meta.config.departures='off'; // sin pedidos: el juego decide solo
  const teams=Array.from({length:8},(_,i)=>fullTeam(s,'Club '+i));
  const first=teams.map((t,i)=>hireCoach(s,dt(s,'DT '+i,500).id,t.id));
  const initial=new Map(first.map(st=>[st.id,st.contract.duration]));
  assert.ok([...initial.values()].every(d=>d>=2 && d<=4));
  const league=createCompetition(s,{kind:'league',name:'Liga',config:{legs:1}});
  const cup=createCompetition(s,{kind:'knockout',name:'Copa',config:{groups:0}});
  for(let year=1;year<=4;year++){
    const season=edition(s,league,teams);
    const parallel=edition(s,cup,teams); finish(s,parallel); // la copa, sola, no descuenta nada
    for(const st of first) if(st.toSeq==null && !st.contract.renewals) assert.equal(st.contract.remaining,initial.get(st.id)-year+1);
    finish(s,season);
    for(const st of first){
      if(st.contract.renewals || st.toSeq!=null) continue;
      assert.equal(st.contract.remaining,initial.get(st.id)-year);
    }
  }
  for(const st of first){
    assert.ok(st.contract.renewals>=1 || st.endReason==='expired' || st.endReason==='dismissed' || st.endReason==='resigned' || st.endReason==='retired'); // un DT de 64+ puede retirarse (tabla nueva)
    if(st.endReason==='expired') assert.ok(st.contract.exitReason);
  }
  const careers=coachCareers(s);
  assert.ok(first.every(st=>careers.get(st.personId).played>0));
});

test('la directiva repasa la etapa: el que gana todo tiene renovación casi segura, el que fracasa no',async()=>{
  const {contractReview}=await import('../src/core/coaches.js');
  const {session}=await newSession(), s=session.state;
  s.meta.config.coachStability='off';
  const teams=Array.from({length:6},(_,i)=>fullTeam(s,'Club '+i,400+i*60));
  const stints=teams.map((t,i)=>hireCoach(s,dt(s,'DT '+i,500).id,t.id));
  const season=edition(s,createCompetition(s,{kind:'league',name:'Liga',config:{legs:2}}),teams);
  finish(s,season);
  const champ=stints.find(st=>st.teamId===season.championId), last=stints.find(st=>st.teamId===season.finalOrder.at(-1));
  champ.contract.confidence=100; last.contract.confidence=5;
  assert.ok(contractReview(s,champ).chance>=0.85, 'campeón y confianza total');
  assert.ok(contractReview(s,champ).titles>=1);
  assert.ok(contractReview(s,last).chance<=0.15, 'último y sin confianza');
});

test('con "Te piden permiso", la renovación queda pendiente y la decide el usuario',async()=>{
  const {pendingRenewals,answerRenewal}=await import('../src/core/coaches.js');
  const {session}=await newSession(), s=session.state;
  s.meta.config.coachStability='off';
  s.meta.config.departures='normal'; s.meta.config.departureMode='ask';
  const teams=Array.from({length:4},(_,i)=>fullTeam(s,'Club '+i,500,10));
  const stints=teams.map((t,i)=>hireCoach(s,dt(s,'DT '+i,500).id,t.id));
  for(const st of stints){st.contract.remaining=1;st.contract.duration=1;}
  const season=edition(s,createCompetition(s,{kind:'league',name:'Liga',config:{legs:1}}),teams);
  finish(s,season);
  const pending=pendingRenewals(s);
  assert.equal(pending.length,4,'todos quedan esperando tu decisión');
  assert.ok(stints.every(st=>st.toSeq==null),'mientras tanto siguen dirigiendo');
  const [yes,no]=pending;
  const duration=yes.contract.renewal.duration;
  answerRenewal(s,yes.id,true);
  assert.equal(yes.contract.remaining,duration); assert.equal(yes.contract.renewals,1); assert.equal(yes.toSeq,null);
  answerRenewal(s,no.id,false);
  assert.equal(no.endReason,'expired'); assert.equal(no.contract.exitReason,'no le renovaron');
  throwsDomain(()=>answerRenewal(s,no.id,true),'NO_RENEWAL');
  // Una temporada más no descuenta a los que siguen esperando.
  const next=edition(s,[...s.competitions.values()][0],teams); finish(s,next);
  assert.ok(pendingRenewals(s).every(st=>st.contract.remaining===0));
});

test('migración idempotente conserva el DT y los resultados antiguos',async()=>{
  const {session}=await newSession(),s=session.state;
  const team=fullTeam(s,'Viejo'), rival=fullTeam(s,'Otro');
  const p=createPerson(s,{name:'Legado',role:'dt',teamId:team.id});
  createPerson(s,{name:'Rival',role:'dt',teamId:rival.id}); // sin vacantes: nadie sale a buscar DT
  const season=edition(s,createCompetition(s,{name:'Liga',kind:'league',config:{legs:1}}),[team,rival]);
  finish(s,season);
  const results=structuredClone([...s.matches.values()]);
  delete season.celebrationPending;
  delete p.coachElo; delete activeStintOf(s,p.id).contract;
  assert.equal(migrateCoaches(s),true); assert.equal(migrateCoaches(s),false);
  assert.equal(p.coachElo,500); assert.equal(headCoachOf(s,team.id).id,p.id);
  assert.deepEqual([...s.matches.values()],results);
  assert.equal(season.celebrationPending,undefined);
});

test('el modificador táctico llega al motor y conserva el azar',async()=>{
  const {session}=await newSession(),s=session.state;
  const teams=[fullTeam(s,'A'),fullTeam(s,'B')], p=dt(s,'DT',500); hireCoach(s,p.id,teams[0].id);
  const season=edition(s,createCompetition(s,{name:'Liga',kind:'league',config:{legs:1}}),teams);
  const m=seasonMatches(s,season.id)[0], index=m.homeId===teams[0].id?0:1;
  const data=Object.fromEntries(STORES.map(k=>[k,[...s[k].values()]]));
  const shots=[0,0],wins=[0,0];
  for(let n=0;n<400;n++) for(const [i,elo] of [50,1500].entries()){
    const copy=new UniverseState({...s.meta,seed:'par-'+n},structuredClone(data));
    copy.persons.get(p.id).coachElo=elo;
    const played=simulateMatch(copy,m.id);
    const side=played.report.sides[index];
    shots[i]+=side.stats.shots;
    wins[i]+=Number(side.stats.goals>played.report.sides[1-index].stats.goals);
    assert.ok(Math.abs(side.coach.eloAfter-elo)<=3);
  }
  assert.ok(shots[1]>shots[0]); assert.ok(wins[0]>0 && wins[1]<400);
  assert.ok(Math.abs(tacticalEdge({eloBefore:10000},400))<0.024);
});

test('la misma victoria recompensa más al DT del club inferior',async()=>{
  async function upset(level){
    const {session}=await newSession(),s=session.state;
    const team=fullTeam(s,'A',level),rival=fullTeam(s,'B',500),p=dt(s,'DT',500);
    hireCoach(s,p.id,team.id);
    const season=edition(s,createCompetition(s,{name:'Liga',kind:'league',config:{legs:2}}),[team,rival]);
    const m=seasonMatches(s,season.id)[0],home=m.homeId===team.id;
    recordMatchResult(s,m.id,{home:home?2:0,away:home?0:2});
    assert.equal(activeStintOf(s,p.id).endReason,null);
    return p.coachElo;
  }
  assert.ok(await upset(250)>await upset(750));
});


test('la paciencia sin ganar depende de la grandeza: el más grande echa a los 5, el más chico a los 8', async () => {
  const { winlessLimit } = await import('../src/core/coaches.js');
  const { session } = await newSession(); const s = session.state;
  const teams = Array.from({ length: 20 }, (_, i) => fullTeam(s, 'Club ' + i, 300 + i * 20));
  assert.equal(winlessLimit(s, teams[19].id), 5);
  assert.equal(winlessLimit(s, teams[0].id), 8);
  assert.equal(winlessLimit(s, teams[19].id, 'steady'), 7);
  assert.equal(winlessLimit(s, teams[0].id, 'off'), null);
});

test('Ex jugadores como DT: con "No" ningún retirado se vuelve DT; con "Sí" sigue igual', async () => {
  const { appointInterim, retiredToCoaches } = await import('../src/core/coachOrigins.js');
  const { lifeOf, retireNow } = await import('../src/core/lives.js');
  const setup = async (value) => {
    const { session } = await newSession();
    const s = session.state;
    if (value !== undefined) s.meta.config.exPlayerCoaches = value;
    s.meta.config.coachCreation = 'never';
    const team = fullTeam(s, 'Club Ídolo', 500, 6);
    const idol = s.persons.get([...s.stints.values()].find((st) => st.teamId === team.id).personId);
    lifeOf(s, idol).age = 40;
    lifeOf(s, idol).bonds[team.id] = 1e6;
    retireNow(s, idol, lifeOf(s, idol));
    return { s, team, idol };
  };
  // "No": ni interino ídolo en ningún intento, ni conversión al cerrar la liga.
  const off = await setup(false);
  for (let seq = 0; seq < 40; seq++) assert.equal(appointInterim(off.s, off.team.id, seq), null);
  assert.equal(off.idol.retired, true);
  assert.notEqual(off.idol.role, 'dt');
  assert.deepEqual(retiredToCoaches(off.s, {}, {}), []);
  // "Sí" (o sin configurar): el ídolo agarra el club en algún intento.
  const on = await setup(undefined);
  let took = null;
  for (let seq = 0; seq < 40 && !took; seq++) took = appointInterim(on.s, on.team.id, seq);
  assert.equal(took?.id, on.idol.id);
  assert.equal(on.idol.role, 'dt');
  assert.equal(headCoachOf(on.s, on.team.id)?.id ?? activeStintOf(on.s, on.idol.id)?.personId, on.idol.id);
});
