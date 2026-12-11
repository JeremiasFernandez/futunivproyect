import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createRecopa } from '../src/core/recopa.js';
import { setSeasonParticipants } from '../src/core/seasons.js';
import { openSeasonOf, seasonsOf } from '../src/core/compQueries.js';
import { yearOf } from '../src/core/years.js';
import { calendarRule, setCalendarRule, startNewYear, yearStatus, yearSummary, ruleText } from '../src/core/calendar.js';
import { playYearDate } from '../src/core/yearRun.js';
import { createFriendClubs } from '../src/core/universeStart.js';

async function universe() {
  const { session } = await newSession(), s = session.state;
  const teams = Array.from({ length: 8 }, (_, i) => fullTeam(s, 'Club ' + i, 500 + i * 20, 10));
  const segunda = createCompetition(s, { name: 'Segunda', kind: 'league', config: { legs: 1 } });
  const supercopa = createCompetition(s, { name: 'Supercopa', kind: 'knockout', config: { groups: 0, format: 'single', finalFormat: 'single', tieRule: 'pens', finalTieRule: 'pens' } });
  const primera = createCompetition(s, { name: 'Primera', kind: 'league', config: { splitSeason: true, relegateCount: 1, relegateTargetId: segunda.id,
    phaseRoutes: [{ scope: 'opening', first: 1, count: 2, targetId: supercopa.id }] } });
  const copa = createCompetition(s, { name: 'Copa Todos', kind: 'knockout', config: { groups: 0, format: 'single', finalFormat: 'single', tieRule: 'pens', finalTieRule: 'pens' } });
  setCalendarRule(s, copa.id, 'after:' + primera.id);
  const recopa = createRecopa(s, { name: 'Recopa', sourceIds: [supercopa.id, copa.id], format: 'final' });
  return { s, teams, primera, segunda, supercopa, copa, recopa };
}

const seasonOf = (s, comp, Y) => seasonsOf(s, comp.id).find((x) => yearOf(x) === Y);

function playYear(s) {
  for (let i = 0; i < 200 && !yearStatus(s).done; i++) {
    const out = playYearDate(s);
    if (!out.played && !out.started.length) break;
  }
  return yearStatus(s);
}

test('el calendario se deduce de cómo se clasifica a cada competición', async () => {
  const { s, primera, segunda, supercopa, copa, recopa } = await universe();
  assert.equal(calendarRule(s, primera).start, 'year');
  assert.equal(calendarRule(s, segunda).start, 'year');
  assert.deepEqual(calendarRule(s, supercopa).after, [{ id: primera.id, phase: 'opening' }]);
  assert.equal(ruleText(s, calendarRule(s, supercopa)), 'Cuando termina el Apertura de Primera');
  assert.equal(calendarRule(s, copa).auto, false);
  assert.deepEqual(calendarRule(s, recopa).after.map((t) => t.id).sort(), [supercopa.id, copa.id].sort());
  setCalendarRule(s, copa.id, 'manual');
  assert.equal(calendarRule(s, copa).start, 'manual');
  setCalendarRule(s, copa.id, 'auto');
  assert.equal(calendarRule(s, copa).start, 'year');
});

test('un año completo: ligas juntas, supercopa tras el Apertura, copa tras la liga, recopa al final', async () => {
  const { s, teams, primera, segunda, supercopa, copa, recopa } = await universe();
  assert.equal(yearStatus(s).fresh, true);
  startNewYear(s);
  setSeasonParticipants(s, openSeasonOf(s, primera.id).id, teams.slice(0, 4).map((t) => t.id));
  setSeasonParticipants(s, openSeasonOf(s, segunda.id).id, teams.slice(4).map((t) => t.id));
  setSeasonParticipants(s, openSeasonOf(s, copa.id).id, teams.map((t) => t.id));
  // Las ligas no tenían equipos al armar el año: arrancan con la primera fecha del año.
  playYearDate(s);
  const status = yearStatus(s);
  assert.equal(status.year, 1);
  assert.equal(status.rows.find((r) => r.comp.id === primera.id).status, 'active');
  assert.equal(status.rows.find((r) => r.comp.id === supercopa.id).status, 'waiting');
  assert.equal(status.rows.find((r) => r.comp.id === copa.id).status, 'waiting');
  const end = playYear(s);
  assert.equal(end.done, true);
  const P = seasonOf(s, primera, 1), SC = seasonOf(s, supercopa, 1), C = seasonOf(s, copa, 1), R = seasonOf(s, recopa, 1);
  for (const x of [P, SC, C, R, seasonOf(s, segunda, 1)]) assert.equal(x.status, 'finished');
  const openingEnd = Math.max(...[...s.matches.values()].filter((m) => m.seasonId === P.id && m.matchday <= P.structure.phases[0].last).map((m) => m.playedSeq));
  assert.ok(SC.startedSeq > openingEnd, 'la supercopa arranca después del Apertura');
  assert.ok(SC.startedSeq < P.finishedSeq, 'y se juega mientras sigue la liga');
  assert.ok(C.startedSeq > P.finishedSeq, 'la copa arranca cuando termina la liga');
  assert.ok(R.startedSeq > Math.max(SC.finishedSeq, C.finishedSeq), 'la recopa va al final');
  assert.equal(R.participantIds.length, 2);
  const summary = yearSummary(s, 1);
  assert.ok(summary.titles.length >= 5);
  assert.equal(summary.moves.filter((m) => m.up).length, 1);
  assert.equal(summary.moves.filter((m) => !m.up).length, 1);

  // Año 2: ascensos y descensos aplicados, ligas en juego.
  const report = startNewYear(s);
  assert.equal(yearStatus(s).year, 2);
  const P2 = seasonOf(s, primera, 2);
  assert.equal(P2.status, 'active');
  const down = summary.moves.find((m) => !m.up).teamId, up = summary.moves.find((m) => m.up).teamId;
  assert.ok(!P2.participantIds.includes(down) && P2.participantIds.includes(up));
  assert.equal(seasonOf(s, segunda, 2).status, 'active');
  assert.equal(seasonOf(s, copa, 2).status, 'setup');
  assert.ok(report.started.length >= 2);
  assert.throws(() => startNewYear(s), /Todavía se está jugando/);
});

test('"Entre amigos" con Liga y Copa: la copa se juega cuando termina la liga', async () => {
  const { session } = await newSession(), s = session.state;
  createFriendClubs(s, ['Ana', 'Beto', 'Caro', 'Dani'], 'both');
  const [liga, copa] = [...s.competitions.values()];
  assert.equal(ruleText(s, calendarRule(s, copa)), 'Cuando termina ' + liga.name);
  const end = playYear(s);
  assert.equal(end.done, true);
  const L = seasonsOf(s, liga.id)[0], C = seasonsOf(s, copa.id)[0];
  assert.ok(C.startedSeq > L.finishedSeq);
});

test('una competición sin temporada (como en las plantillas) se suma al año cuando le toca', async () => {
  const { s, teams, primera, segunda, supercopa, copa, recopa } = await universe();
  const { createSeason } = await import('../src/core/seasons.js');
  createSeason(s, primera.id, { participantIds: teams.slice(0, 4).map((t) => t.id) });
  createSeason(s, segunda.id, { participantIds: teams.slice(4).map((t) => t.id) });
  setSeasonParticipants(s, createSeason(s, copa.id).id, teams.map((t) => t.id));
  const before = yearStatus(s);
  assert.equal(before.fresh, false);
  assert.equal(before.rows.find((r) => r.comp.id === supercopa.id).status, 'waiting');
  assert.equal(before.rows.find((r) => r.comp.id === recopa.id).status, 'waiting');
  assert.equal(playYear(s).done, true);
  for (const comp of [supercopa, recopa]) assert.equal(seasonOf(s, comp, 1)?.status, 'finished');
});

test('etapas del tablero: ligas al principio, supercopa después, recopa al final', async () => {
  const { s, primera, segunda, supercopa, copa, recopa } = await universe();
  const { calendarStages, wouldLoop } = await import('../src/core/calendar.js');
  const st = calendarStages(s);
  assert.equal(st.get(primera.id), 0); assert.equal(st.get(segunda.id), 0);
  assert.equal(st.get(supercopa.id), 1); assert.equal(st.get(copa.id), 1);
  assert.equal(st.get(recopa.id), 2);
  assert.equal(wouldLoop(s, primera.id, recopa.id), true);
  assert.throws(() => setCalendarRule(s, primera.id, 'after:' + recopa.id), /ya espera/);
  setCalendarRule(s, copa.id, 'manual');
  assert.equal(calendarStages(s).get(copa.id), null);
});
