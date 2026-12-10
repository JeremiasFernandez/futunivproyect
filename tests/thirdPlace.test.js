import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason, recordMatchResult, suggestParticipants } from '../src/core/seasons.js';
import { seasonMatches, seasonTies } from '../src/core/compQueries.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { setImportance, thirdPlaceLevel, importanceOf } from '../src/core/importance.js';
import { titlesOf } from '../src/core/history.js';
import { countedTitles, seasonTitles } from '../src/core/titles.js';
import { checkInvariants } from '../src/core/invariants.js';

async function world(n) {
  const { session } = await newSession();
  const s = session.state;
  const teams = Array.from({ length: n }, (_, i) => fullTeam(s, `Club ${i + 1}`, 500 + i * 10));
  return { s, ids: teams.map((t) => t.id) };
}
// Gana siempre el de mayor ELO (2-1).
const byElo = (s) => (m) => (s.teams.get(m.homeId).elo >= s.teams.get(m.awayId).elo ? { home: 2, away: 1 } : { home: 1, away: 2 });
function playAll(s, seasonId) {
  for (let guard = 0; guard < 500; guard++) {
    const pending = seasonMatches(s, seasonId).filter((m) => !m.result);
    if (!pending.length) return;
    recordMatchResult(s, pending[0].id, byElo(s)(pending[0]));
  }
  throw new Error('demasiados partidos');
}
function cupSeason(s, ids, config, level = 3) {
  const comp = createCompetition(s, { name: 'Copa ' + Math.random(), kind: 'knockout', config });
  setImportance(s, comp.id, level);
  const season = createSeason(s, comp.id, { participantIds: ids });
  startSeason(s, season.id);
  return { comp, season: s.seasons.get(season.id) };
}

test('tercer puesto: lo juegan los perdedores de semis, en cancha neutral, la fecha antes de la final', async () => {
  const { s, ids } = await world(8);
  const { season } = cupSeason(s, ids, { thirdPlace: true, thirdPlaceLevel: 2 }, 4);
  const st = season.structure;
  assert.equal(st.third.baseMatchday, st.rounds.at(-1).baseMatchday - 1);
  playAll(s, season.id);
  assert.equal(season.status, 'finished');
  const third = seasonTies(s, season.id).find((t) => t.third);
  const semis = seasonTies(s, season.id).filter((t) => t.round === st.rounds.length - 2);
  const losers = semis.map((t) => (t.a === t.winnerId ? t.b : t.a));
  assert.deepEqual([third.a, third.b].sort(), losers.sort());
  const match = seasonMatches(s, season.id).find((m) => m.tieId === third.id);
  assert.ok(match.neutral);
  assert.equal(season.thirdId, third.winnerId);
  assert.equal(season.championId, ids[7]);
  // El tercero recibe un título de 2 estrellas; el campeón, el de la copa.
  const titles = countedTitles(s, season);
  assert.equal(titles.length, 2);
  assert.equal(titles[1].championId, season.thirdId);
  assert.equal(titles[1].level, 2);
  assert.equal(titlesOf(s, { teamId: season.thirdId }).length, 1);
  assert.deepEqual(checkInvariants(s), []);
});

test('el tercer puesto nunca vale más que la copa menos una estrella, y con 0 estrellas no es título', async () => {
  const { s, ids } = await world(4);
  const { comp, season } = cupSeason(s, ids, { thirdPlace: true, thirdPlaceLevel: 4 }, 2);
  assert.equal(thirdPlaceLevel(s, season), 1);
  setImportance(s, comp.id, 1);
  assert.equal(thirdPlaceLevel(s, season), 0);
  playAll(s, season.id);
  assert.ok(season.thirdId);
  assert.equal(countedTitles(s, season).length, 1); // solo el campeón
});

test('copa de 0 estrellas: hay campeón, pero no es un título que cuente', async () => {
  const { s, ids } = await world(4);
  const { comp, season } = cupSeason(s, ids, {}, 0);
  assert.equal(importanceOf(s, comp).level, 0);
  playAll(s, season.id);
  assert.equal(season.championId, ids[3]);
  assert.equal(seasonTitles(season).length, 1);
  assert.equal(countedTitles(s, season).length, 0);
  assert.equal(titlesOf(s, { teamId: ids[3] }).length, 0);
  // Las ligas no pueden tener 0 estrellas.
  const league = createCompetition(s, { name: 'Liga', kind: 'league' });
  assert.throws(() => setImportance(s, league.id, 0));
});

test('el tercer puesto puede clasificar a otra competición (y si ya estaba, entra el cuarto)', async () => {
  const { s, ids } = await world(8);
  const target = createCompetition(s, { name: 'Copa destino', kind: 'knockout' });
  const { season } = cupSeason(s, ids, { thirdPlace: true, thirdPlaceTargetId: target.id, cupTargetId: target.id }, 3);
  playAll(s, season.id);
  const proposal = suggestParticipants(s, target.id);
  assert.ok(proposal.ids.includes(season.championId));
  assert.ok(proposal.ids.includes(season.thirdId));
  assert.ok(proposal.origins.some((o) => o.via === 'third' && o.teamId === season.thirdId));
});

test('con simulación real también se juega y cierra la copa', async () => {
  const { s, ids } = await world(8);
  const { season } = cupSeason(s, ids, { thirdPlace: true, thirdPlaceLevel: 1 }, 3);
  for (let i = 0; i < 20 && season.status !== 'finished'; i++) simulateMatchday(s, season.id);
  assert.equal(season.status, 'finished');
  assert.ok(season.thirdId && season.championId && season.thirdId !== season.championId);
  assert.deepEqual(checkInvariants(s), []);
});
