import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession,fullTeam,throwsDomain } from './helpers.js';
import { createTeam,updateTeam } from '../src/core/teams.js';
import { createPerson,updatePerson } from '../src/core/people.js';
import { convertSolo,disableSolo } from '../src/core/soloTeams.js';
import { membersOf,headCoachOf,activeStintOf,completeness } from '../src/core/selectors.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason,startSeason,recordMatchResult } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { seasonMatches } from '../src/core/compQueries.js';
import { playerCareer } from '../src/core/history.js';
import { movePerson } from '../src/core/transfers.js';
import { createRng } from '../src/core/prng.js';
import { checkInvariants } from '../src/core/invariants.js';

const start=(s,c,teams)=>startSeason(s,createSeason(s,c.id,{participantIds:teams.map(t=>t.id)}).id);
test('jugador único conserva identidad, carrera y partidos archivados al convertir, competir y recargar',async()=>{
  const {session,library}=await newSession(),s=session.state;
  const a=fullTeam(s,'Alba'),b=fullTeam(s,'Sur');
  const p=membersOf(s,a.id).find(p=>p.role==='delantero');
  const league=createCompetition(s,{name:'Liga',kind:'league',config:{legs:1}});
  const cup=createCompetition(s,{name:'Copa',kind:'knockout',config:{groups:0}});
  const old=start(s,league,[a,b]);simulateMatchday(s,old.id);
  const archived=structuredClone(seasonMatches(s,old.id));
  const count=s.persons.size;
  convertSolo(s,a.id,p.id);convertSolo(s,a.id,p.id);
  assert.equal(s.persons.size,count);assert.deepEqual(membersOf(s,a.id),[p]);
  assert.equal(p.name,a.name);updateTeam(s,a.id,{name:'Alba FC'});assert.equal(p.name,a.name);
  throwsDomain(()=>movePerson(s,p.id,b.id),'SOLO_TEAM');
  throwsDomain(()=>createPerson(s,{name:'Otro',role:'arquero',teamId:a.id}),'SOLO_TEAM');
  updatePerson(s,p.id,{secondRole:'dt'});
  assert.equal(headCoachOf(s,a.id).id,p.id);
  for(const comp of [league,cup]){
    const season=start(s,comp,[a,b]);while(season.status==='active') simulateMatchday(s,season.id);
    for(const m of seasonMatches(s,season.id)){
      const side=m.report.sides.find(side=>side.teamId===a.id);
      assert.equal(side.players.length,1);assert.equal(side.players[0].id,p.id);
      assert.equal(side.coach.id,p.id);assert.ok(Number.isFinite(side.players[0].rating));
    }
  }
  assert.deepEqual(seasonMatches(s,old.id),archived);assert.deepEqual(checkInvariants(s),[]);
  await session.close();const reopened=await library.open(session.id),r=reopened.state;
  assert.equal(r.teams.get(a.id).soloPlayerId,p.id);assert.equal(headCoachOf(r,a.id).id,p.id);
  assert.equal(playerCareer(r,p.id).periods.length,3);
  disableSolo(r,a.id);assert.equal(completeness(r,a.id).complete,false);convertSolo(r,a.id);
  assert.equal(r.teams.get(a.id).soloPlayerId,p.id);
});

test('alta vacía, adaptación de un directivo y combinaciones de cargos',async()=>{
  const {session}=await newSession(),s=session.state;
  const a=createTeam(s,{name:'Solo'});convertSolo(s,a.id);assert.equal(membersOf(s,a.id)[0].name,'Solo');
  const b=createTeam(s,{name:'Otro'});
  const p=createPerson(s,{name:'Presidente',role:'presidente',secondRole:'dt',teamId:b.id});
  assert.equal(headCoachOf(s,b.id),p);convertSolo(s,b.id,p.id);
  assert.equal(headCoachOf(s,b.id),p);assert.equal(p.role,'delantero');
  for(const role of ['arquero','delantero']){
    const dual=createPerson(s,{role:'presidente',secondRole:role,name:'Dual'});
    assert.equal(dual.role,role);assert.equal(dual.secondRole,'presidente');
  }
  for(const [role,secondRole] of [['defensor','mediocampista'],['arquero','delantero'],['delantero','arquero']])
    throwsDomain(()=>createPerson(s,{name:'Inválido',role,secondRole}),'BAD_ROLE');
  assert.deepEqual(checkInvariants(s),[]);
});

test('dos cargos protegen nueve derrotas, reinician con empate y habilitan salida desde diez',async()=>{
  const {session}=await newSession(),s=session.state;
  s.meta.config.coachStability='volatile';
  const teams=Array.from({length:14},(_,i)=>fullTeam(s,'Equipo '+i));
  const a=teams[0],p=createPerson(s,{teamId:a.id,role:'presidente',secondRole:'dt',name:'Técnico'});
  const stint=activeStintOf(s,p.id);
  const comp=createCompetition(s,{name:'Liga',kind:'league',config:{legs:2}}),season=start(s,comp,teams);
  const fixtures=seasonMatches(s,season.id).filter(m=>m.homeId===a.id||m.awayId===a.id);
  for(let i=0;i<fixtures.length;i++){
    const m=fixtures[i],home=m.homeId===a.id;
    // Elegir una tirada de despido para poner a prueba exactamente el umbral.
    for(let seed=1;;seed++){
      if(createRng(seed+'|directiva|'+(s.meta.seq+1)+'|'+a.id).next()<0.01){
        s.meta.seed=seed;break;
      }
    }
    recordMatchResult(s,m.id,i===9?{home:1,away:1}:{home:home?0:2,away:home?2:0});
    if(i<=18) assert.equal(activeStintOf(s,p.id)?.id,stint.id);
    if(i===9) assert.equal(stint.contract.consecutiveLosses,0);
    if(stint.toSeq!=null) break;
  }
  assert.equal(stint.contract.consecutiveLosses,10);assert.ok(stint.toSeq!=null);
});
test('el cargo doble persiste tras el plazo original del contrato',async()=>{
  const {session}=await newSession(),s=session.state,teams=[fullTeam(s,'A'),fullTeam(s,'B')];
  const p=createPerson(s,{name:'DT',role:'delantero',secondRole:'dt',teamId:teams[0].id});
  const stint=activeStintOf(s,p.id);
  const c=createCompetition(s,{kind:'league',name:'Liga',config:{legs:1}});
  for(let i=0;i<4;i++){
    const season=start(s,c,teams);
    recordMatchResult(s,seasonMatches(s,season.id)[0].id,{home:1,away:1});
  }
  assert.equal(stint.toSeq,null);assert.equal(headCoachOf(s,teams[0].id),p);
});

test('la media separa dos clubes en la misma temporada y omite notas ausentes',async()=>{
  const {session}=await newSession(),s=session.state;
  const teams=[fullTeam(s,'Este'),fullTeam(s,'Oeste')];
  const p=membersOf(s,teams[0].id).find(p=>p.role==='delantero');
  const comp=createCompetition(s,{name:'Ida y vuelta',kind:'league',config:{legs:2}});
  const season=start(s,comp,teams);
  simulateMatchday(s,season.id);movePerson(s,p.id,teams[1].id);simulateMatchday(s,season.id);
  const rows=playerCareer(s,p.id).periods;
  assert.deepEqual(rows.map(r=>r.logs[0].teamId),teams.map(t=>t.id));
  for(const row of rows) assert.equal(row.rating,row.logs[0].player.rating);
  const match=seasonMatches(s,season.id).find(m=>m.id===rows[1].logs[0].match.id);
  const line=match.report.sides.flatMap(side=>side.players).find(line=>line.id===p.id);
  delete line.rating;s.put('matches',match);
  assert.equal(playerCareer(s,p.id).periods[1].rating,null);
});
