import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession, fullTeam} from './helpers.js';
import {createCompetition} from '../src/core/competitions.js';
import {createSeason, startSeason} from '../src/core/seasons.js';
import {runLeagueBatch} from '../src/core/leagueBatch.js';

test('Avisos de ligas vacías, fechas agotadas y exclusión de copas', async () => {
  const {session}=await newSession(),state=session.state;
  const teams=['Uno','Dos'].map(n=>fullTeam(state,n).id);
  const cup=createCompetition(state,{name:'Copa',kind:'knockout'});
  createSeason(state,cup.id,{participantIds:teams});
  assert.equal((await runLeagueBatch(session,'start')).message,'No hay ligas inactivas para comenzar');
  assert.equal((await runLeagueBatch(session,'simulate')).message,'No hay ligas activas para simular');
  const league=createCompetition(state,{name:'Liga',kind:'league'});
  const edition=startSeason(state,createSeason(state,league.id,{participantIds:teams}).id);
  for(const m of state.matches.values()) if(m.seasonId===edition.id) state.remove('matches',m.id);
  assert.equal((await runLeagueBatch(session,'simulate')).message,'No hay fechas pendientes para simular');
});
