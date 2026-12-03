import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession } from './helpers.js';
import { createTeam, updateTeam } from '../src/core/teams.js';

test('favoritos y etiquetas se guardan por universo, incluso con clubes del mismo nombre',async()=>{
  const {session,library}=await newSession();
  const originalId=session.id;
  const club=await session.run(state=>{
    state.meta.config.clubLabels=[{id:'first',name:'Primera',color:'#447799'},{id:'old',name:'Histórico',color:'#112233'}];
    state.touchMeta();
    return createTeam(state,{name:'Racing',labelIds:['old','first','old']});
  });
  await session.run(s=>updateTeam(s,club.id,{favorite:true}));
  await session.close();
  const other=await library.open((await library.create('Otro universo')).id);
  const different=await other.run(s=>createTeam(s,{name:'Racing',labelIds:['first']}));
  assert.deepEqual(different.labelIds,[]);
  assert.ok(!different.favorite);
  await other.close();
  const restored=await library.open(originalId);
  assert.equal(restored.state.teams.get(club.id).favorite,true);
  assert.deepEqual(restored.state.teams.get(club.id).labelIds,['first','old']);
  assert.equal(restored.state.meta.config.clubLabels[1].color,'#112233');
  await restored.run(s=>updateTeam(s,club.id,{favorite:false,name:'Racing Club'}));
  assert.equal(restored.state.teams.get(club.id).favorite,false);
  assert.equal(restored.state.teams.get(club.id).elo,500);
  await restored.close();
});

