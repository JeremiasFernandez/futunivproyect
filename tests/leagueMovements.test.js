import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason, recordMatchResult, confirmDivisions, suggestParticipants } from '../src/core/seasons.js';
import { divisionPreview, saveDivisions } from '../src/core/divisions.js';
import { seasonMatches, seasonsOf } from '../src/core/compQueries.js';
import { leagueMovements } from '../src/core/history.js';

// El equipo marcado pierde todo; el resto empata. Así sabemos quién baja.
function finish(state, season, loserId) {
  for (const m of seasonMatches(state, season.id)) {
    const home = m.homeId === loserId ? 0 : m.awayId === loserId ? 3 : 1;
    const away = m.awayId === loserId ? 0 : m.homeId === loserId ? 3 : 1;
    recordMatchResult(state, m.id, { home, away });
  }
}
// Movimientos reales de un equipo: cada vez que cambió de liga entre una temporada y la siguiente.
function realMoves(state, comps, id) {
  const seasons = comps.flatMap(c => seasonsOf(state, c.id)).filter(s => s.participantIds.includes(id)).sort((a, b) => a.startedSeq - b.startedSeq);
  return seasons.slice(1).filter((s, i) => s.competitionId !== seasons[i].competitionId).length;
}

test('con el sistema de divisiones, cada descenso y ascenso queda en el historial', async () => {
  const { session } = await newSession(), s = session.state;
  const comps = ['Primera', 'Segunda'].map(name => createCompetition(s, { kind: 'league', name, config: { legs: 1 } }));
  const rosters = comps.map(c => Array.from({ length: 4 }, (_, i) => fullTeam(s, c.name + i).id));
  let seasons = comps.map((c, i) => startSeason(s, createSeason(s, c.id, { participantIds: rosters[i] }).id));
  saveDivisions(s, comps.map(c => ({ id: c.id, up: 1, down: 1 })));
  const yoyo = rosters[0][0];
  for (let cycle = 0; cycle < 4; cycle++) {
    // Si está en Primera pierde todo y baja; si está en Segunda, pierde el resto y sube.
    const inTop = seasons[0].participantIds.includes(yoyo);
    finish(s, seasons[0], inTop ? yoyo : null);
    finish(s, seasons[1], inTop ? null : seasons[1].participantIds.find(id => id !== yoyo));
    const plan = divisionPreview(s);
    confirmDivisions(s, plan.rows.map(r => r.ids), plan.rows.map(r => r.source.id));
    seasons = comps.map(c => startSeason(s, seasonsOf(s, c.id).at(-1).id));
  }
  const moves = leagueMovements(s, yoyo);
  assert.equal(realMoves(s, comps, yoyo), 4);
  assert.deepEqual(moves.map(m => m.type), ['Ascenso', 'Descenso', 'Ascenso', 'Descenso']);
});

test('con descensos configurados en la liga, cada descenso queda en el historial', async () => {
  const { session } = await newSession(), s = session.state;
  const lower = createCompetition(s, { kind: 'league', name: 'Segunda', config: { legs: 1 } });
  const upper = createCompetition(s, { kind: 'league', name: 'Primera', config: { legs: 1, relegateCount: 1, relegateTargetId: lower.id } });
  const comps = [upper, lower];
  const rosters = comps.map(c => Array.from({ length: 4 }, (_, i) => fullTeam(s, c.name + i).id));
  let seasons = comps.map((c, i) => startSeason(s, createSeason(s, c.id, { participantIds: rosters[i] }).id));
  const yoyo = rosters[0][0];
  for (let cycle = 0; cycle < 4; cycle++) {
    const inTop = seasons[0].participantIds.includes(yoyo);
    finish(s, seasons[0], inTop ? yoyo : null);
    finish(s, seasons[1], inTop ? null : seasons[1].participantIds.find(id => id !== yoyo));
    const ids = comps.map(c => suggestParticipants(s, c.id).ids);
    seasons = comps.map((c, i) => startSeason(s, createSeason(s, c.id, { participantIds: ids[i] }).id));
  }
  assert.equal(realMoves(s, comps, yoyo), 4);
  assert.deepEqual(leagueMovements(s, yoyo).map(m => m.type), ['Ascenso', 'Descenso', 'Ascenso', 'Descenso']);
});
