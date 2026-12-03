import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession,fullTeam} from './helpers.js';
import {createCompetition} from '../src/core/competitions.js';
import {createSeason,startSeason} from '../src/core/seasons.js';
import {simulateMatchday} from '../src/core/simulation.js';
import {saveDivisions} from '../src/core/divisions.js';
import {updateTeam} from '../src/core/teams.js';
import {encodeSeed} from '../src/storage/seeds.js';
import {loadTemplates} from '../src/templateCatalog.js';

test('Seed completa, backup y JSON recuperan todos los registros en copias independientes',async()=>{
  const {session,entry,library}=await newSession();
  const s=session.state;
  const ids=['Chacarita','Atlanta'].map(n=>fullTeam(s,n).id);
  const c=createCompetition(s,{name:'Primera',kind:'league'});
  const season=createSeason(s,c.id,{participantIds:ids});
  startSeason(s,season.id);
  simulateMatchday(s,season.id);
  await session.close();
  const original=await library.exportGame(entry.id);
  const seed=await library.shareSeed(entry.id,'full');
  const backup=await library.backup(entry.id);
  await library.remove(entry.id);
  for(const restored of [await library.restoreBackup(backup.id),await library.importSeed(seed),await library.importGame(JSON.parse(JSON.stringify(original)))]){
    const copy=await library.exportGame(restored.id);
    assert.notEqual(restored.id,entry.id);
    for(const key of Object.keys(copy.data).filter(k=>k!=='meta')) assert.deepEqual(copy.data[key],original.data[key]);
    const {id,createdAt,...meta}=copy.data.meta;
    assert.deepEqual({...meta,id:entry.id,createdAt:original.data.meta.createdAt},original.data.meta);
  }
  const before=(await library.list()).length;
  await assert.rejects(library.importSeed(seed.slice(0,-5)));
  const invalid=structuredClone(original);invalid.data.teams.push(invalid.data.teams[0]);
  await assert.rejects(library.importSeed(await encodeSeed(invalid,'full')));
  invalid.version=999;await assert.rejects(library.importGame(invalid));
  assert.equal((await library.list()).length,before);
});

test('Seed inicial conserva la configuración previa y una plantilla admite dos partidas editables',async()=>{
  const {session,entry,library}=await newSession(),s=session.state;
  const teams=['Chacarita','Atlanta','Ferro','Colón'].map(n=>fullTeam(s,n));
  updateTeam(s,teams[0].id,{image:'data:image/png;base64,AA=='});
  const cup=createCompetition(s,{name:'Copa',kind:'knockout'});
  const leagues=['Primera','Segunda'].map(name=>createCompetition(s,{name,kind:'league',config:{qualifyCount:1,qualifyTargetId:cup.id}}));
  const editions=leagues.map((c,i)=>createSeason(s,c.id,{participantIds:teams.slice(2*i,2*i+2).map(t=>t.id)}));
  saveDivisions(s,leagues.map(c=>({id:c.id,up:1,down:1})));
  startSeason(s,editions[0].id);simulateMatchday(s,editions[0].id);
  updateTeam(s,teams[0].id,{name:'Cambio posterior'});await session.close();
  const initial=await library.importSeed(await library.shareSeed(entry.id,'initial'));
  const original=await library.exportGame(entry.id);
  const a=await library.useTemplate(original,'Primera copia'),b=await library.useTemplate(original,'Segunda copia');
  assert.ok((await loadTemplates()).some(item=>item.title==='Horóscopo'));
  assert.notEqual((await library.backend.loadMeta(a.id)).seed,(await library.backend.loadMeta(b.id)).seed);
  assert.equal((await library.backend.loadMeta(initial.id)).seed,s.meta.seed);
  for(const e of [initial,a,b]){
    const game=await library.open(e.id),v=game.state;
    assert.equal(v.teams.get(teams[0].id).name,e===initial?'Chacarita':'Cambio posterior');
    assert.equal(v.assets.size,1);assert.equal(v.matches.size,0);assert.equal(v.transfers.size,0);
    assert.equal(v.meta.newsroom,undefined);assert.equal(v.meta.divisions.length,2);
    assert.equal(v.competitions.get(leagues[0].id).config.qualifyTargetId,cup.id);
    assert.ok([...v.seasons.values()].every(se=>se.status==='setup'&&se.number===1&&se.participantIds.length===2));
    if(e===a){updateTeam(v,teams[0].id,{name:'Solo en A'});startSeason(v,editions[0].id);simulateMatchday(v,editions[0].id);}
    await game.close();
  }
  assert.deepEqual(await library.exportGame(entry.id),original);
});
