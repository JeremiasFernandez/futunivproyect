import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { setPrincipal, rivalryIndex, rivalryType, derbyDelta, matchRivalry } from '../src/core/rivalries.js';
import { automaticArt } from '../src/core/identityArt.js';
import { imageOf } from '../src/core/selectors.js';
import { createTeam,updateTeam,removeTeam } from '../src/core/teams.js';
import { updatePerson } from '../src/core/people.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason,startSeason,recordMatchResult } from '../src/core/seasons.js';
import { seasonMatches } from '../src/core/compQueries.js';
import { simulateMatch } from '../src/core/simulation.js';

test('parejas recíprocas, reemplazo de ambas y baja',async()=>{
  const {session}=await newSession(),s=session.state;
  const [a,b,c,d]=['A','B','C','D'].map(name=>createTeam(s,{name}));
  setPrincipal(s,a.id,b.id);setPrincipal(s,c.id,d.id);setPrincipal(s,b.id,c.id);
  assert.deepEqual([a.principalId,b.principalId,c.principalId,d.principalId],[null,c.id,b.id,null]);
  assert.throws(()=>setPrincipal(s,b.id,b.id));
  const foreign=createTeam((await newSession()).session.state,{name:'Otro'});
  assert.throws(()=>setPrincipal(s,b.id,foreign.id));removeTeam(s,c.id);assert.equal(b.principalId,null);
});

test('historial bilateral, dos secundarios por club, reconocimiento mutuo y partidos pendientes',async()=>{
  const {session}=await newSession(),s=session.state;
  const [a,...rivals]=['A','B','C','D'].map(n=>fullTeam(s,n));
  const comp=createCompetition(s,{name:'Liga',kind:'league',config:{legs:1}});
  for(const [i,other] of rivals.entries()) for(let j=0;j<3;j++) {
    const ed=startSeason(s,createSeason(s,comp.id,{participantIds:[a.id,other.id]}).id);
    const [m]=seasonMatches(s,ed.id);
    const home=m.homeId===a.id;
    const goals=i===0?[0,1]:i===1?[3,2]:[4,0];
    recordMatchResult(s,m.id,{home:goals[home?0:1],away:goals[home?1:0]});
  }
  const index=rivalryIndex(s),pair=index.histories.get(a.id).get(rivals[0].id),inverse=index.histories.get(rivals[0].id).get(a.id);
  assert.equal(pair.logs.length,3);assert.equal(pair.losses,inverse.wins);assert.equal(pair.ga,inverse.gf);
  assert.equal(index.secondaries.get(a.id).length,2);
  assert.equal(rivalryType(s,a.id,rivals[2].id),'secundario');
  assert.equal(rivalryType(s,rivals[2].id,a.id),'secundario');
  setPrincipal(s,a.id,rivals[0].id);
  assert.ok(!rivalryIndex(s).secondaries.get(a.id).includes(rivals[0].id));
  const ed=startSeason(s,createSeason(s,comp.id,{participantIds:[a.id,rivals[0].id]}).id);
  const [m]=seasonMatches(s,ed.id);assert.equal(matchRivalry(s,m),'principal');
  assert.equal(rivalryIndex(s).histories.get(a.id).get(rivals[0].id).logs.length,3);
  simulateMatch(s,m.id);setPrincipal(s,a.id,null);assert.equal(matchRivalry(s,m),'principal');
  const {delta,base,factor}=m.report.rivalry;assert.equal(factor,1.75);
  assert.ok(Math.abs(delta-base*factor)<.011);
  assert.ok(Math.abs(m.report.sides[0].eloAfter-m.report.sides[0].eloBefore-delta)<.011);
});

test('ELO simétrico acotado y recompensa según sorpresa',()=>{
  assert.equal(derbyDelta(4,null,500,500).delta,4);
  assert.equal(derbyDelta(4,'secundario',500,500).delta,5.4);
  assert.equal(derbyDelta(4,'principal',500,500).delta,7);
  assert.equal(derbyDelta(-10,'principal',500,500).delta,-15);
  assert.equal(derbyDelta(8,'principal',500,3).delta,3);
  assert.ok(derbyDelta(7,'principal',500,500).delta>derbyDelta(2,'principal',500,500).delta);
});

test('imágenes y clásicos sobreviven a guardar, exportar e importar de manera independiente',async()=>{
  const {session,library,entry}=await newSession(),s=session.state;
  const clubs=Array.from({length:14},(_,i)=>fullTeam(s,'Equipo '+i));
  const [a,b]=clubs,p=[...s.persons.values()][0];
  assert.equal(new Set(clubs.map(t=>t.artSeed)).size,clubs.length);
  assert.ok(new Set(clubs.map(t=>automaticArt(t,true))).size>7);
  assert.ok(new Set([...s.persons.values()].map(t=>automaticArt(t,false))).size>10);
  const art=automaticArt(p,false);
  setPrincipal(s,a.id,b.id);updateTeam(s,a.id,{image:'http://example.org/escudo.png'});
  updatePerson(s,p.id,{image:'https://example.org/retrato.webp'});
  assert.throws(()=>updateTeam(s,a.id,{image:'ftp://example.org/no'}));
  await session.flush();await session.close();
  const packet=JSON.parse(JSON.stringify(await library.exportGame(entry.id)));
  const copy=await library.importGame(packet), reopened=await library.open(copy.id);
  assert.notEqual(copy.id,entry.id);
  const cs=reopened.state, cp=cs.persons.get(p.id);assert.equal(cs.teams.get(b.id).principalId,a.id);
  assert.equal(imageOf(cs,cp),'https://example.org/retrato.webp');assert.equal(imageOf(cs,cs.teams.get(a.id)),'http://example.org/escudo.png');
  updatePerson(cs,cp.id,{image:null});assert.equal(automaticArt(cp,false),art);
  setPrincipal(cs,a.id,null);const original=await library.open(entry.id);assert.equal(original.state.teams.get(a.id).principalId,b.id);
  const old={id:'p_old'};assert.equal(automaticArt(old,false),automaticArt({...old},false));
});

test('una final de ida y vuelta cuenta como una sola final y una sola eliminación',async()=>{
  const {session}=await newSession(),s=session.state;
  const a=fullTeam(s,'Ferro'),b=fullTeam(s,'Puerto');
  const cup=createCompetition(s,{name:'Copa',kind:'knockout',config:{format:'two_legs',finalFormat:'two_legs'}});
  const ed=startSeason(s,createSeason(s,cup.id,{participantIds:[a.id,b.id]}).id);
  const fixtures=seasonMatches(s,ed.id);
  assert.equal(fixtures.length,2);
  for(const m of fixtures) recordMatchResult(s,m.id,{home:m.homeId===a.id?2:0,away:m.awayId===a.id?2:0});
  const history=rivalryIndex(s).histories.get(a.id).get(b.id);
  assert.equal(history.finals.size,1);assert.equal(history.exits.size,1);
  assert.equal(rivalryType(s,a.id,b.id),'secundario');
  setPrincipal(s,a.id,b.id);updateTeam(s,a.id,{name:'Ferro Sur'});
  assert.equal(s.teams.get(b.id).principalId,a.id);
  removeTeam(s,a.id);assert.ok(s.teams.get(a.id).archived);assert.equal(b.principalId,null);
  assert.equal(rivalryType(s,a.id,b.id),null);
  assert.equal(rivalryIndex(s).histories.get(b.id).get(a.id).logs.length,2);
});
