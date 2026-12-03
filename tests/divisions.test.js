import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession,fullTeam} from './helpers.js';
import {createCompetition} from '../src/core/competitions.js';
import {createSeason,startSeason,recordMatchResult,confirmDivisions,setSeasonParticipants} from '../src/core/seasons.js';
import {divisionPreview,saveDivisions,selectionIssues} from '../src/core/divisions.js';
import {seasonMatches,openSeasonOf} from '../src/core/compQueries.js';

test('Tres niveles intercambian equipos simultáneamente y conservan solo el cierre del ciclo',async()=>{
  const {session,library,entry}=await newSession(),s=session.state;
  const comps=['Primera','Segunda','Tercera'].map(name=>createCompetition(s,{kind:'league',name,config:{legs:1}}));
  const rosters=comps.map(c=>Array.from({length:6},(_,i)=>fullTeam(s,c.name+i).id));
  const seasons=comps.map((c,i)=>startSeason(s,createSeason(s,c.id,{participantIds:rosters[i]}).id));
  const rules=comps.map(c=>({id:c.id,up:2,down:2}));
  assert.throws(()=>saveDivisions(s,[rules[0],rules[0]]));
  saveDivisions(s,rules);
  const finish=edition=>{for(const m of seasonMatches(s,edition.id))recordMatchResult(s,m.id,{home:0,away:0});};
  finish(seasons[0]);finish(seasons[1]);
  const draft=createSeason(s,comps[0].id);
  assert.deepEqual(divisionPreview(s).pending,['Tercera']);
  assert.throws(()=>startSeason(s,draft.id),/divisiones/);
  finish(seasons[2]);
  const plan=divisionPreview(s), selections=plan.rows.map(r=>r.ids),sources=seasons.map(e=>e.id);
  const [a,b,c]=seasons.map(e=>e.finalOrder);
  assert.deepEqual(new Set(selections[1]),new Set([...a.slice(-2),...b.slice(2,4),...c.slice(0,2)]));
  assert.deepEqual(new Set(draft.participantIds),new Set([...a.slice(0,4),...b.slice(0,2)]));
  assert.equal(plan.rows[1].reasons[a.at(-1)],'Desciende desde Primera');
  assert.equal(plan.rows[1].reasons[c[0]],'Asciende desde Tercera');
  const bad=selections.map(ids=>ids.slice());bad[2].push(b[0]);
  assert.ok(selectionIssues(s,plan.rows,bad).length>=1);
  assert.throws(()=>confirmDivisions(s,bad,sources));
  assert.equal(openSeasonOf(s,comps[2].id),null);
  confirmDivisions(s,selections,sources);
  assert.throws(()=>confirmDivisions(s,selections,sources));
  const next=comps.map(c=>openSeasonOf(s,c.id));
  setSeasonParticipants(s,next[2].id,bad[2]);
  assert.throws(()=>startSeason(s,next[0].id),/figura en/);
  setSeasonParticipants(s,next[2].id,selections[2]);
  for(const n of next){startSeason(s,n.id);finish(n);}
  const later=divisionPreview(s);
  assert.deepEqual(new Set(later.rows[0].ids),new Set([...next[0].finalOrder.slice(0,4),...next[1].finalOrder.slice(0,2)]));
  await session.close();
  const restored=await library.open(entry.id);
  assert.deepEqual(divisionPreview(restored.state).rows.map(r=>r.ids),later.rows.map(r=>r.ids));
  await restored.close();
});

test('A cerrada espera la edición elegida de B y nunca usa la tabla vieja si B ya empezó',async()=>{
  const {session}=await newSession(),s=session.state;
  const comps=['SuperLIGA','Liga B'].map(name=>createCompetition(s,{kind:'league',name,config:{legs:1}}));
  const ids=comps.map(c=>[1,2,3,4].map(n=>fullTeam(s,c.name+n).id));
  const editions=comps.map((c,i)=>startSeason(s,createSeason(s,c.id,{participantIds:ids[i]}).id));
  const finish=e=>seasonMatches(s,e.id).forEach(m=>recordMatchResult(s,m.id,{home:0,away:0}));
  editions.forEach(finish);
  const b2=createSeason(s,comps[1].id,{participantIds:ids[1]});
  const rules=comps.map(c=>({id:c.id,up:1,down:1}));
  saveDivisions(s,[rules[0],{...rules[1],number:2}]);
  assert.deepEqual(divisionPreview(s).pending,['Liga B']);
  startSeason(s,b2.id);
  s.meta.divisions[1].number=1; // Configuración guardada por la versión anterior.
  assert.deepEqual(divisionPreview(s).pending,['Liga B']);
  assert.throws(()=>saveDivisions(s,[rules[0],{...rules[1],number:1}]));
  finish(b2);
  const plan=divisionPreview(s);
  assert.deepEqual(plan.rows.map(r=>r.source.id),[editions[0].id,b2.id]);
  assert.deepEqual(plan.pending,[]);
  const picks=plan.rows.map(r=>r.ids.slice());
  picks[1].push(picks[0].pop());
  assert.equal(picks[0].length,3);
  assert.equal(picks[1].length,5);
  confirmDivisions(s,picks,plan.rows.map(r=>r.source.id));
  for(let i=0;i<comps.length;i++){
    const season=openSeasonOf(s,comps[i].id);
    assert.deepEqual(season.participantIds,picks[i]);
    startSeason(s,season.id);
  }
  assert.equal(openSeasonOf(s,comps[1].id).number,3);
});
