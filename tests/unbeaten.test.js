import test from 'node:test';
import assert from 'node:assert/strict';
import { preMatchUnbeatenRuns } from '../src/core/compQueries.js';

test('Rachas de entrada por equipo y edición, en orden de disputa', () => {
  const matches = new Map();
  function add(id, playedSeq, homeId, awayId, score, seasonId = 'actual') {
    matches.set(id, { id, seasonId, matchday: 20 - playedSeq, playedSeq, homeId, awayId,
      result: score && {home:score[0], away:score[1]} });
  }
  add('otra',1,'B','A',[0,2],'anterior');
  add('derrota',2,'A','B',[0,1]);
  add('victoria',3,'B','A',[1,3]);
  add('empate',4,'C','A',[0,0]);
  add('triunfo',5,'A','D',[2,0]);
  add('pendiente',6,'A','C',null);
  add('siguiente',7,'C','A',[1,0]);
  add('reinicio',8,'A','C',[2,2]);
  const runs = preMatchUnbeatenRuns({matches},'actual');
  assert.deepEqual([...runs], [
    ['derrota',[0,0]], ['victoria',[1,0]], ['empate',[0,1]],
    ['triunfo',[2,0]], ['siguiente',[1,3]], ['reinicio',[0,2]]
  ]);
});
