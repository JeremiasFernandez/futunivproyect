import { resultRates, trophyStandings, positionColor } from '../src/core/deskMetrics.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, recordMatchResult, renameSeason, startSeason } from '../src/core/seasons.js';
import { seasonMatches, seasonStandings } from '../src/core/compQueries.js';
import { movePerson } from '../src/core/transfers.js';
import { membersOf } from '../src/core/selectors.js';
import { updateTeam } from '../src/core/teams.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { historyIndex, leaguePointsPerDate, scopedHistory, statsByEntity } from '../src/core/statistics.js';
import { playerCareer, teamCareer, titlesOf } from '../src/core/history.js';
import { competitionTrend } from '../src/core/trends.js';
import { universeRecords } from '../src/core/records.js';

function league(state, teams, config = {}, name = 'Liga') {
  const comp = createCompetition(state, { name, kind: 'league', config: { legs: 1, ...config } });
  return startSeason(state, createSeason(state, comp.id, { participantIds: teams.map((t) => t.id) }).id);
}

function played(state, season, winner, goals = 2) {
  for (const match of seasonMatches(state, season.id)) {
    recordMatchResult(state, match.id, { home: match.homeId === winner.id ? goals : 0, away: match.awayId === winner.id ? goals : 0 });
  }
}

test('las estadísticas usan informes, puntos reales y localía; los detalles antiguos quedan vacíos', async () => {
  const { session } = await newSession();
  const state = session.state;
  const teams = ['Azul', 'Verde'].map((name) => fullTeam(state, name));
  const season = league(state, teams, { legs: 2, pointsWin: 5, pointsDraw: 2, pointsLoss: -1 });
  const [match, next] = seasonMatches(state, season.id);
  const player = membersOf(state, match.homeId).find((p) => p.role === 'delantero');
  const keeper = membersOf(state, match.homeId).find((p) => p.role === 'arquero');
  const rivalKeeper = membersOf(state, match.awayId).find((p) => p.role === 'arquero');
  recordMatchResult(state, match.id, { home: 2, away: 0 }, {
    minutes: 90, attendance: 32000,
    events: [
      { type: 'penaltyGoal', teamId: match.homeId, playerId: player.id },
      { type: 'penaltyMiss', teamId: match.homeId, playerId: player.id, saved: true, keeperId: rivalKeeper.id },
      { type: 'penaltyMiss', teamId: match.awayId, playerId: 'visitor', saved: true, keeperId: keeper.id },
      { type: 'shootoutGoal', teamId: match.homeId, playerId: player.id, kick: 1 },
    ],
    sides: [
      { teamId: match.homeId, stats: { possession: 65, onTarget: 4, distanceKm: 40 }, players: [
        { id: player.id, role: player.role, minutes: 80, rating: 8, goals: 2, assists: 0, shots: 4, onTarget: 3, xg: 1.5, yellows: 1 },
        { id: keeper.id, role: keeper.role, minutes: 90, rating: 7, saves: 3, facedOnTarget: 3 },
      ] },
      { teamId: match.awayId, stats: { possession: 35, onTarget: 3 }, players: [
        { id: rivalKeeper.id, role: rivalKeeper.role, minutes: 90, rating: 6, saves: 2, facedOnTarget: 4 },
      ] },
    ],
  });
  const athlete = playerCareer(state, player.id).totals;
  assert.deepEqual([athlete.goals, athlete.minutes, athlete.yellows, athlete.penaltiesScored, athlete.penaltiesMissed,
    athlete.xg, athlete.onTarget], [2, 80, 1, 1, 1, 1.5, 3]);
  const goalkeeping = playerCareer(state, keeper.id).totals;
  assert.deepEqual([goalkeeping.cleanSheets, goalkeeping.saves, goalkeeping.savePercentage, goalkeeping.penaltiesSaved], [1, 3, 100, 1]);
  assert.equal(playerCareer(state, rivalKeeper.id).totals.savePercentage, 50);
  const history = teamCareer(state, match.homeId);
  assert.equal(history.totals.points, 5);
  assert.equal(history.totals.possession, 65);
  assert.equal(history.totals.attendance, 32000);
  assert.equal(history.venues[0].id, 'home');
  assert.equal(teamCareer(state, match.awayId).totals.points, -1);
  const points = leaguePointsPerDate(state, season);
  assert.equal(points.teams.get(match.homeId).has(next.matchday), false);
  recordMatchResult(state, next.id, { home: 0, away: 0 });
  assert.deepEqual([...leaguePointsPerDate(state, season).teams.get(match.homeId)], [[1, 5], [2, 2]]);
  const totals = teamCareer(state, match.homeId).totals;
  assert.deepEqual([totals.played, totals.won, totals.drawn, totals.points, totals.gd, totals.possession], [2, 1, 1, 7, 2, 65]);
  assert.equal(seasonStandings(state, season)[0].points, totals.points);
  assert.equal(playerCareer(state, rivalKeeper.id).totals.xg, null);
});

test('temporadas de distinto tamaño conservan los descansos y los ceros reales', async () => {
  const { session } = await newSession();
  const state = session.state;
  for (const count of [2, 3, 8, 15]) {
    const teams = Array.from({ length: count }, (_, i) => fullTeam(state, `Club ${count}-${i}`, 500, 1));
    const season = league(state, teams, { pointsDraw: 0 }, `Liga ${count}`);
    const matches = seasonMatches(state, season.id);
    for (const match of matches.filter((m) => m.matchday === 1)) recordMatchResult(state, match.id, { home: 0, away: 0 });
    const { totalDates, teams: grid } = leaguePointsPerDate(state, season);
    assert.equal(totalDates, count % 2 ? count : count - 1);
    assert.equal([...grid.values()].filter((row) => row.has(1)).length, count - count % 2);
    assert.ok([...grid.values()].every((row) => !row.has(2) && (!row.has(1) || row.get(1) === 0)));
  }
});

test('la carrera tras un pase conserva clubes, temporadas, título y la evolución gradual', async () => {
  const { session, library, entry } = await newSession();
  const state = session.state;
  state.meta.config.injuries = false; // un lesionado podría no jugar el partido que se cuenta
  const [a, b, c] = ['Águilas', 'Búhos', 'Caranchos'].map((name) => fullTeam(state, name, 500, 2));
  const one = league(state, [a, b], { legs: 2 });
  const [first] = simulateMatchday(state, one.id);
  for (const side of first.report.sides) {
    assert.equal(side.stats.onTarget, side.players.reduce((sum, p) => sum + p.onTarget, 0));
    assert.equal(side.stats.xg, Math.round(side.players.reduce((sum, p) => sum + p.xg, 0) * 100) / 100);
  }
  simulateMatchday(state, one.id);
  const winner = state.teams.get(one.championId);
  const player = membersOf(state, winner.id).find((p) => p.role === 'delantero');
  const before = playerCareer(state, player.id);
  assert.equal(before.titles[0].id, one.id);
  movePerson(state, player.id, c.id);
  const two = startSeason(state, createSeason(state, one.competitionId, { participantIds: [c.id, winner.id] }).id);
  simulateMatchday(state, two.id);
  assert.throws(() => simulateMatchday(state, 'faltante'), { code: 'SEASON_NOT_FOUND' });
  const current = playerCareer(state, player.id);
  assert.deepEqual(current.byTeam.map((r) => r.id), [winner.id, c.id]);
  assert.equal(current.totals.played, 3);
  assert.equal(current.bySeason.length, 2);
  assert.equal(current.byCompetition.length, 1);
  assert.equal(current.titles.find((s) => s.id === one.id).championId, winner.id);
  assert.ok(titlesOf(state).some(s=>s.id===one.id));
  for (const row of current.evolution) assert.ok(Math.abs(row.player.eloAfter - row.player.eloBefore) <= 40.001);
  for (const row of teamCareer(state, winner.id).evolution) assert.ok(Math.abs(row.side.eloAfter - row.side.eloBefore) <= 11.601);
  assert.equal(current.evolution.at(-1).player.eloBefore, 500);
  const records = universeRecords(state, scopedHistory(state), [...state.seasons.values()]);
  assert.ok(records.find((r) => r.name === 'Equipo con más títulos').holders.every((holder) => holder.season));
  const other = await newSession('Otro universo');
  assert.equal(scopedHistory(other.session.state).length, 0);
  assert.equal(playerCareer(other.session.state, player.id).totals.played, 0);
  await session.close();
  const reopened = await library.open(entry.id);
  assert.deepEqual(playerCareer(reopened.state, player.id), current);
  const logs = historyIndex(reopened.state);
  assert.equal(new Set(logs.matches.map(({ match }) => match.id)).size, logs.matches.length);
  assert.equal(statsByEntity(scopedHistory(reopened.state, { seasonId: one.id }), 'teams').reduce((n, row) => n + row.played, 0), 4);
});

test('el orden archivado se conserva tras renombrar y el historial refleja ascensos consumados', async () => {
  const { session } = await newSession();
  const state = session.state;
  const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((name) => fullTeam(state, name));
  const lower = league(state, [c, d], {}, 'Segunda');
  played(state, lower, c);
  const upper = league(state, [a, b], { relegateCount: 1, relegateTargetId: lower.competitionId }, 'Primera');
  const [match] = seasonMatches(state, upper.id);
  recordMatchResult(state, match.id, { home: 0, away: 0 });
  const rank = seasonStandings(state, upper).map((row) => row.teamId);
  updateTeam(state, a.id, { name: 'Z' });
  assert.deepEqual(seasonStandings(state, upper).map((row) => row.teamId), rank);
  assert.equal(titlesOf(state, { teamId: a.id })[0].id, upper.id);
  throwsDomain(() => renameSeason(state, upper.id, 'Otro nombre'), 'SEASON_FINISHED');
  assert.equal(teamCareer(state, b.id).movements.length, 0);
  const nextUpper = startSeason(state, createSeason(state, upper.competitionId, { participantIds: [a.id, c.id] }).id);
  const nextLower = startSeason(state, createSeason(state, lower.competitionId, { participantIds: [b.id, d.id] }).id);
  assert.equal(teamCareer(state, c.id).movements[0].dest.id, nextUpper.id);
  assert.equal(teamCareer(state, c.id).movements[0].type, 'Ascenso');
  assert.equal(teamCareer(state, b.id).movements[0].dest.id, nextLower.id);
  assert.equal(teamCareer(state, b.id).movements[0].type, 'Descenso');
  throwsDomain(() => recordMatchResult(state, match.id, { home: 3, away: 1 }), 'SEASON_NOT_ACTIVE');
});

test('evolución por fecha: puntos, goles, diferencias y puestos respetan resultados parciales y la tabla final', async () => {
  const {session}=await newSession();
  const state=session.state;
  const season=league(state,['Verde','Azul','Rojo','Ocre'].map(name=>fullTeam(state,name)),{pointsWin:4});
  const matches=seasonMatches(state,season.id);
  const [first]=matches;
  assert.ok([...competitionTrend(state,season,'position').teams.values()].every(days=>days.size===0));
  recordMatchResult(state,first.id,{home:3,away:1});
  for (const [metric,home,away] of [['points',4,0],['goals',3,1],['difference',2,-2],['position',1,4]]) {
    const {teams}=competitionTrend(state,season,metric);
    assert.equal(teams.get(first.homeId).get(1),home);
    assert.equal(teams.get(first.awayId).get(1),away);
    assert.equal(teams.get(first.homeId).has(2),false);
  }
  for (const m of matches.slice(1)) recordMatchResult(state,m.id,{home:0,away:0});
  const grid=competitionTrend(state,season,'position').teams;
  for(const row of seasonStandings(state,season)) assert.equal(grid.get(row.teamId).get(3),row.position);
});

test('porcentajes de resultados, vitrinas por alcance y zonas de posición',()=>{
  assert.deepEqual(resultRates({played:4,won:2,drawn:1,lost:1}),{wonPct:50,drawnPct:25,lostPct:25});
  assert.equal(resultRates({played:0,won:0}).wonPct,null);
  const editions=['liga','copa','liga'].map((competitionId,i)=>({id:String(i),competitionId,championId:i===2?'b':'a',status:'finished',finishedSeq:i}));
  assert.equal(trophyStandings([...editions,editions[0],{status:'active',championId:'a'}])[0].wins.length,2);
  assert.deepEqual(trophyStandings(editions.filter(s=>s.competitionId==='liga')).map(c=>c.wins.length),[1,1]);
  const season={participantIds:Array(10),config:{qualifyCount:4,relegateCount:2}};
  assert.deepEqual([1,2,3,4,6,9].map(p=>positionColor(p,season,'league')),['gold','silver','bronze','qualifies','neutral','down']);
  assert.equal(positionColor(4,season,'knockout'),'neutral');
});
