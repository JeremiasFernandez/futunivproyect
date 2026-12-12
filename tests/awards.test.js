import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createPerson } from '../src/core/people.js';
import { createCompetition } from '../src/core/competitions.js';
import { openSeasonOf } from '../src/core/compQueries.js';
import { setSeasonParticipants } from '../src/core/seasons.js';
import { startNewYear, yearStatus } from '../src/core/calendar.js';
import { playYearDate } from '../src/core/yearRun.js';
import { giveYearAwards, awardsOf, pendingAwardYears, winnerOf, awardsOfPerson } from '../src/core/awards.js';

async function universe() {
  const { session } = await newSession(), s = session.state;
  const teams = Array.from({ length: 6 }, (_, i) => fullTeam(s, 'Club ' + i, 480 + i * 25, 10));
  teams.forEach((t, i) => createPerson(s, { name: 'DT ' + i, role: 'dt', teamId: t.id }));
  const liga = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const copa = createCompetition(s, { name: 'Copa', kind: 'knockout', config: { groups: 0, format: 'single', finalFormat: 'single', tieRule: 'pens', finalTieRule: 'pens' } });
  return { s, teams, liga, copa };
}

function playYear(s) {
  startNewYear(s);
  for (const id of [...s.competitions.keys()]) {
    const open = openSeasonOf(s, id);
    if (open?.status === 'setup' && !open.participantIds.length) setSeasonParticipants(s, open.id, [...s.teams.keys()]);
  }
  for (let i = 0; i < 300 && !yearStatus(s).done; i++) {
    const out = playYearDate(s);
    if (!out.played && !out.started.length) break;
  }
}

test('al terminar el año se entregan los premios una sola vez, con 5 candidatos y chances que suman 100', async () => {
  const { s } = await universe();
  assert.equal(giveYearAwards(s), null, 'sin año jugado no hay premios');
  playYear(s);
  assert.ok(yearStatus(s).done);
  assert.deepEqual(pendingAwardYears(s), [1]);
  assert.equal(giveYearAwards(s), 1);
  assert.equal(giveYearAwards(s), null, 'no se vuelve a entregar');
  const rec = awardsOf(s)[1];
  const b = rec.awards.ballon;
  assert.equal(b.candidates.length, 5);
  const total = b.candidates.reduce((t, c) => t + c.chance, 0);
  assert.ok(total >= 97 && total <= 103, `chances suman ${total}`);
  for (let i = 1; i < 5; i++) assert.ok(b.candidates[i - 1].rating >= b.candidates[i].rating, 'ordenados por nota');
  assert.ok(winnerOf(rec, 'ballon'));
  assert.ok(rec.awards.boot?.goals > 0);
  assert.ok(rec.awards.glove);
  assert.ok(rec.awards.coach);
  assert.ok(rec.numbers.matches > 0 && rec.champions.length >= 1);
  assert.ok(awardsOfPerson(s, b.winnerId).some((a) => a.kind === 'ballon' && a.year === 1));
  assert.equal(rec.seen, false);
});

test('el favorito gana la mayoría de las veces, pero hay batacazos', async () => {
  const { s } = await universe();
  playYear(s);
  giveYearAwards(s);
  const rec = awardsOf(s)[1];
  // Con la misma lista, cambiando la semilla, se reparte según las chances.
  const { computeYearAwards } = await import('../src/core/awards.js');
  const seed = s.meta.seed;
  let fav = 0, n = 60;
  for (let i = 0; i < n; i++) { s.meta.seed = seed + ':' + i; if (computeYearAwards(s, 1).awards.ballon.rank === 1) fav++; }
  s.meta.seed = seed;
  const favChance = rec.awards.ballon.candidates[0].chance;
  assert.ok(fav > n * 0.35 && fav < n, `el favorito ganó ${fav} de ${n} (chance ${favChance} %)`);
});
