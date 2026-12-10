import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createCompetition, updateCompetition, removeCompetition } from '../src/core/competitions.js';
import {
  createSeason, setSeasonParticipants, updateSeasonConfig, startSeason, resetSeason, discardSeason,
  recordMatchResult, suggestParticipants, renameSeason, knockoutDraw,
} from '../src/core/seasons.js';
import { seasonMatches, seasonTies, seasonStandings, currentMatchday, openSeasonOf, matchesOfTie } from '../src/core/compQueries.js';
import { createTeam, removeTeam } from '../src/core/teams.js';
import { createPerson, removePerson, updatePerson } from '../src/core/people.js';
import { movePerson } from '../src/core/transfers.js';
import { membersOf } from '../src/core/selectors.js';
import { checkInvariants } from '../src/core/invariants.js';

async function world(n, { elos = true } = {}) {
  const { session, library, entry, backend } = await newSession();
  const s = session.state;
  const teams = Array.from({ length: n }, (_, i) => fullTeam(s, `Equipo ${String(i + 1).padStart(2, '0')}`, elos ? 500 + i * 7 : 500));
  return { session, library, entry, backend, s, teams, ids: teams.map((t) => t.id) };
}

// Gana siempre el de mayor ELO (2-1): nunca hay empates, ni en cruces a doble partido.
const byElo = (s) => (m) => (s.teams.get(m.homeId).elo >= s.teams.get(m.awayId).elo ? { home: 2, away: 1 } : { home: 1, away: 2 });
function playAll(s, seasonId, fn = byElo(s)) {
  for (let guard = 0; guard < 5000; guard++) {
    const pending = seasonMatches(s, seasonId).filter((m) => !m.result);
    if (!pending.length) return;
    recordMatchResult(s, pending[0].id, fn(pending[0]));
  }
  throw new Error('demasiados partidos');
}
const league = (s, name = 'Liga', config = {}) => createCompetition(s, { name, kind: 'league', config });
const cup = (s, name = 'Copa', config = {}) => createCompetition(s, { name, kind: 'knockout', config });
function startedSeason(s, comp, ids, config = {}) {
  const season = createSeason(s, comp.id, { participantIds: ids });
  if (Object.keys(config).length) updateSeasonConfig(s, season.id, config);
  startSeason(s, season.id);
  return season;
}

test('competiciones: nombre único, tipo obligatorio y reglas validadas', async () => {
  const { s } = await world(0);
  throwsDomain(() => createCompetition(s, { name: ' ', kind: 'league' }), 'NAME_REQUIRED');
  throwsDomain(() => createCompetition(s, { name: 'X', kind: 'copa' }), 'BAD_KIND');
  const l = league(s, 'Liga Argentina');
  throwsDomain(() => league(s, 'liga argentina'), 'NAME_TAKEN');
  assert.deepEqual([l.config.pointsWin, l.config.pointsDraw, l.config.pointsLoss, l.config.legs], [3, 1, 0, 2]);
  throwsDomain(() => league(s, 'Mala', { legs: 51 }), 'BAD_CONFIG');
  throwsDomain(() => league(s, 'Mala', { pointsWin: '' }), 'BAD_CONFIG');
  throwsDomain(() => league(s, 'Mala', { qualifyCount: -1 }), 'BAD_CONFIG');
  const raro = league(s, 'Puntos raros', { pointsWin: 5, pointsDraw: -1, pointsLoss: -3 });
  assert.deepEqual([raro.config.pointsWin, raro.config.pointsDraw, raro.config.pointsLoss], [5, -1, -3]);
  throwsDomain(() => cup(s, 'Mala', { groups: 5 }), 'BAD_CONFIG');
  throwsDomain(() => cup(s, 'Mala', { format: 'inventado' }), 'BAD_CONFIG');
  throwsDomain(() => cup(s, 'Mala', { tieRule: 'sorteo' }), 'BAD_CONFIG');
  const c = cup(s, 'Copa', { format: 'two_legs', tieRule: 'extra_pens', finalTieRule: 'pens' });
  assert.equal(c.config.finalTieRule, 'pens'); // la final tiene su propia regla
  assert.equal(c.config.tieRule, 'extra_pens');
});

test('vínculos: el destino debe existir, no ser la propia competición y el descenso va a una liga', async () => {
  const { s } = await world(0);
  const a = league(s, 'A'), b = league(s, 'B'), c = cup(s, 'Copa');
  throwsDomain(() => updateCompetition(s, a.id, { config: { relegateTargetId: a.id, relegateCount: 1 } }), 'BAD_TARGET');
  throwsDomain(() => updateCompetition(s, a.id, { config: { relegateTargetId: c.id, relegateCount: 1 } }), 'BAD_TARGET');
  throwsDomain(() => updateCompetition(s, a.id, { config: { qualifyTargetId: 'c_inexistente', qualifyCount: 1 } }), 'BAD_TARGET');
  updateCompetition(s, a.id, { config: { relegateTargetId: b.id, relegateCount: 2, qualifyTargetId: c.id, qualifyCount: 3 } });
  assert.equal(s.competitions.get(a.id).config.relegateTargetId, b.id);
  removeCompetition(s, b.id); // sin temporadas: se borra del todo
  assert.equal(s.competitions.has(b.id), false);
  updateCompetition(s, a.id, { name: 'A renombrada' }); // el vínculo roto se limpia en vez de bloquear
  assert.equal(s.competitions.get(a.id).config.relegateTargetId, null);
});

test('liga: fixture completo, tabla, campeón y temporada archivada', async () => {
  const { s, ids } = await world(6);
  const comp = league(s);
  const season = startedSeason(s, comp, ids);
  const matches = seasonMatches(s, season.id);
  assert.equal(matches.length, 30); // 6 equipos, ida y vuelta
  assert.equal(Math.max(...matches.map((m) => m.matchday)), 10);
  assert.equal(season.status, 'active');
  assert.equal(currentMatchday(s, season), 1);
  assert.deepEqual(seasonStandings(s, season).map((r) => r.points), [0, 0, 0, 0, 0, 0]);
  playAll(s, season.id);
  const done = s.seasons.get(season.id);
  assert.equal(done.status, 'finished');
  const table = seasonStandings(s, done);
  assert.equal(done.championId, table[0].teamId);
  assert.equal(done.championId, ids[5]); // el de mayor ELO ganó todo
  assert.equal(table[0].points, 30); // 10 victorias x 3
  assert.equal(currentMatchday(s, done), null);
  assert.deepEqual(checkInvariants(s), []);
  // permanente: no se puede tocar lo ya jugado
  const m0 = seasonMatches(s, season.id)[0];
  throwsDomain(() => recordMatchResult(s, m0.id, { home: 0, away: 0 }), 'SEASON_NOT_ACTIVE');
  throwsDomain(() => resetSeason(s, season.id), 'SEASON_HAS_RESULTS');
  throwsDomain(() => discardSeason(s, season.id), 'SEASON_HAS_RESULTS');
  throwsDomain(() => updateSeasonConfig(s, season.id, { legs: 1 }), 'SEASON_STARTED');
});

test('liga: puntos configurables y solo ida', async () => {
  const { s, ids } = await world(4);
  const comp = league(s, 'Rara', { legs: 1, pointsWin: 2, pointsDraw: 1, pointsLoss: -1 });
  const season = startedSeason(s, comp, ids);
  assert.equal(seasonMatches(s, season.id).length, 6);
  const [m1] = seasonMatches(s, season.id);
  recordMatchResult(s, m1.id, { home: 1, away: 0 });
  const row = (id) => seasonStandings(s, s.seasons.get(season.id)).find((r) => r.teamId === id);
  assert.equal(row(m1.homeId).points, 2);
  assert.equal(row(m1.awayId).points, -1);
  throwsDomain(() => recordMatchResult(s, m1.id, { home: 3, away: 3 }), 'MATCH_DONE');
  throwsDomain(() => recordMatchResult(s, seasonMatches(s, season.id)[1].id, { home: -1, away: 0 }), 'BAD_RESULT');
  throwsDomain(() => recordMatchResult(s, seasonMatches(s, season.id)[1].id, { home: 1, away: 0, pens: { home: 4, away: 3 } }), 'BAD_RESULT');
});

test('inicio: exige planteles completos, al menos 2 equipos y zonas coherentes', async () => {
  const { s, ids } = await world(4);
  const comp = league(s);
  const incomplete = createTeam(s, { name: 'Borrador' });
  const season = createSeason(s, comp.id, { participantIds: [...ids, incomplete.id] });
  throwsDomain(() => startSeason(s, season.id), 'TEAM_INCOMPLETE');
  setSeasonParticipants(s, season.id, [ids[0]]);
  throwsDomain(() => startSeason(s, season.id), 'NOT_ENOUGH_TEAMS');
  setSeasonParticipants(s, season.id, ids);
  updateSeasonConfig(s, season.id, { qualifyCount: 3, relegateCount: 2 });
  throwsDomain(() => startSeason(s, season.id), 'BAD_CONFIG');
  updateSeasonConfig(s, season.id, { qualifyCount: 2, relegateCount: 2 });
  startSeason(s, season.id);
  throwsDomain(() => setSeasonParticipants(s, season.id, ids), 'SEASON_STARTED');
  throwsDomain(() => createSeason(s, comp.id), 'SEASON_OPEN'); // una sola temporada abierta por competición
  throwsDomain(() => setSeasonParticipants(s, 'inexistente', ids), 'SEASON_NOT_FOUND');
});

test('las reglas de una temporada se congelan al crearla', async () => {
  const { s, ids } = await world(4);
  const comp = league(s, 'Liga', { pointsWin: 3 });
  const season = createSeason(s, comp.id, { participantIds: ids });
  updateCompetition(s, comp.id, { config: { pointsWin: 10 } });
  assert.equal(s.seasons.get(season.id).config.pointsWin, 3);
  updateSeasonConfig(s, season.id, { pointsWin: 4 });
  assert.equal(s.competitions.get(comp.id).config.pointsWin, 10);
  renameSeason(s, season.id, 'Apertura');
  assert.equal(s.seasons.get(season.id).label, 'Apertura');
});

test('reiniciar y descartar: solo sin resultados; el nuevo sorteo es distinto', async () => {
  const { s, ids } = await world(16);
  const comp = cup(s, 'Copa grupos', { groups: 4 });
  const season = startedSeason(s, comp, ids);
  const first = JSON.stringify(s.seasons.get(season.id).structure.groups.map((g) => g.teamIds));
  resetSeason(s, season.id);
  assert.equal(seasonMatches(s, season.id).length, 0);
  assert.equal(seasonTies(s, season.id).length, 0);
  assert.equal(s.seasons.get(season.id).status, 'setup');
  startSeason(s, season.id);
  const second = JSON.stringify(s.seasons.get(season.id).structure.groups.map((g) => g.teamIds));
  assert.notEqual(first, second, 'rehacer el sorteo da otro resultado');
  recordMatchResult(s, seasonMatches(s, season.id)[0].id, { home: 1, away: 0 });
  throwsDomain(() => resetSeason(s, season.id), 'SEASON_HAS_RESULTS');
  const fresh = createCompetition(s, { name: 'Otra', kind: 'league' });
  const sf = startedSeason(s, fresh, ids.slice(0, 4));
  throwsDomain(() => discardSeason(s, sf.id), 'SEASON_HAS_RESULTS');
  discardSeason(s, sf.id, { activeConfirmed: true });
  assert.equal(s.seasons.has(sf.id), false);
  assert.equal(seasonMatches(s, sf.id).length, 0);
  assert.deepEqual(checkInvariants(s), []);
});

test('eliminatoria directa con 6 equipos: cuadro de 8, byes a los 2 mejores, campeón', async () => {
  const { s, ids } = await world(6);
  const comp = cup(s, 'Copa');
  const season = startedSeason(s, comp, ids);
  const ties = seasonTies(s, season.id);
  assert.equal(ties.filter((t) => t.round === 0).length, 4);
  assert.equal(ties.filter((t) => t.round === 1).length, 2);
  assert.equal(ties.filter((t) => t.round === 2).length, 1);
  const byes = ties.filter((t) => t.bye);
  assert.equal(byes.length, 2);
  assert.deepEqual(byes.map((t) => t.winnerId).sort(), [ids[5], ids[4]].sort()); // los mejores sembrados pasan directo
  assert.equal(seasonMatches(s, season.id).length, 2); // solo los cruces ya definidos tienen partido
  assert.equal(s.seasons.get(season.id).structure.rounds.map((r) => r.name).join('|'), 'Semifinales|Final'.length ? 'Cuartos de final|Semifinales|Final' : '');
  playAll(s, season.id);
  const done = s.seasons.get(season.id);
  assert.equal(done.status, 'finished');
  assert.equal(done.championId, ids[5]);
  assert.deepEqual(checkInvariants(s), []);
});

test('eliminatoria: varias cantidades de equipos terminan con un campeón', async () => {
  for (const n of [2, 3, 4, 5, 7, 8, 9, 12, 16, 17, 33]) {
    const { s, ids } = await world(n);
    const season = startedSeason(s, cup(s), ids);
    playAll(s, season.id);
    const done = s.seasons.get(season.id);
    assert.equal(done.status, 'finished', `n=${n}`);
    assert.equal(done.championId, ids[n - 1], `n=${n}`);
    // todos los equipos jugaron y nadie jugó contra sí mismo
    assert.deepEqual(checkInvariants(s), [], `n=${n}`);
  }
});

test('formatos: ida y vuelta, vuelta neutral, final única y partido único neutral', async () => {
  const check = async (format, expect) => {
    const { s, ids } = await world(8);
    const season = startedSeason(s, cup(s, 'C', { format }), ids);
    const st = s.seasons.get(season.id).structure;
    assert.deepEqual(st.rounds.map((r) => r.legs), expect.legs, format);
    playAll(s, season.id);
    const ms = seasonMatches(s, season.id);
    assert.equal(ms.length, expect.legs.reduce((a, l, i) => a + l * 2 ** (expect.legs.length - 1 - i), 0), format);
    assert.equal(ms.filter((m) => m.neutral).length, expect.neutral(ms), format);
    // los partidos de un cruce tienen fechas consecutivas
    const dates = st.rounds.map((r) => r.baseMatchday);
    assert.ok(dates.every((d, i) => i === 0 || d === dates[i - 1] + st.rounds[i - 1].legs), format);
    assert.equal(s.seasons.get(season.id).championId, ids[7], format);
    return { s, season, ms };
  };
  await check('single', { legs: [1, 1, 1], neutral: () => 1 }); // solo la final, en cancha neutral
  await check('two_legs', { legs: [2, 2, 2], neutral: () => 0 });
  await check('two_legs_neutral_second', { legs: [2, 2, 2], neutral: (ms) => ms.filter((m) => m.leg === 2).length });
  await check('single_neutral', { legs: [1, 1, 1], neutral: (ms) => ms.length });
  const { ms } = await check('two_legs_single_final', { legs: [2, 2, 1], neutral: () => 1 }); // la final única, neutral
  assert.equal(ms.filter((m) => m.round === 2).length, 1); // la final es un solo partido
});

test('ida y vuelta: el mejor sembrado cierra de local y se suma el global', async () => {
  const { s, ids } = await world(2);
  const season = startedSeason(s, cup(s, 'C', { format: 'two_legs' }), ids);
  const [leg1, leg2] = seasonMatches(s, season.id);
  assert.equal(leg1.homeId, ids[0]); // el peor sembrado abre de local
  assert.equal(leg2.homeId, ids[1]); // el mejor cierra en su cancha
  recordMatchResult(s, leg1.id, { home: 1, away: 0 }); // gana el peor sembrado de local
  assert.equal(s.seasons.get(season.id).status, 'active'); // todavía falta la vuelta
  recordMatchResult(s, leg2.id, { home: 2, away: 0 }); // global 1-2
  assert.equal(s.seasons.get(season.id).championId, ids[1]);
});

test('desempates: sin prórroga ni penales avanza el mejor sembrado', async () => {
  const { s, ids } = await world(2);
  const season = startedSeason(s, cup(s, 'C', { tieRule: 'none', finalTieRule: 'none' }), ids);
  const [m] = seasonMatches(s, season.id);
  throwsDomain(() => recordMatchResult(s, m.id, { home: 1, away: 1, pens: { home: 5, away: 4 } }), 'BAD_RESULT');
  throwsDomain(() => recordMatchResult(s, m.id, { home: 1, away: 1, extraTime: true }), 'BAD_RESULT');
  recordMatchResult(s, m.id, { home: 1, away: 1 });
  const tie = seasonTies(s, season.id)[0];
  assert.equal(tie.decidedBy, 'seed');
  assert.equal(s.seasons.get(season.id).championId, ids[1]); // seed 1 = mayor ELO
});

test('desempates: penales directos y prórroga más penales exigen lo correcto', async () => {
  let w = await world(2);
  let season = startedSeason(w.s, cup(w.s, 'P', { tieRule: 'pens', finalTieRule: 'pens' }), w.ids);
  let [m] = seasonMatches(w.s, season.id);
  throwsDomain(() => recordMatchResult(w.s, m.id, { home: 0, away: 0 }), 'BAD_RESULT'); // falta definir por penales
  throwsDomain(() => recordMatchResult(w.s, m.id, { home: 0, away: 0, extraTime: true, pens: { home: 3, away: 2 } }), 'BAD_RESULT');
  throwsDomain(() => recordMatchResult(w.s, m.id, { home: 2, away: 0, pens: { home: 3, away: 2 } }), 'BAD_RESULT'); // no hubo empate
  throwsDomain(() => recordMatchResult(w.s, m.id, { home: 0, away: 0, pens: { home: 3, away: 3 } }), 'BAD_RESULT');
  recordMatchResult(w.s, m.id, { home: 0, away: 0, pens: { home: 2, away: 4 } });
  assert.equal(w.s.seasons.get(season.id).championId, m.awayId);
  assert.equal(seasonTies(w.s, season.id)[0].decidedBy, 'pens');

  w = await world(2);
  season = startedSeason(w.s, cup(w.s, 'E', { tieRule: 'extra_pens', finalTieRule: 'extra_pens' }), w.ids);
  [m] = seasonMatches(w.s, season.id);
  throwsDomain(() => recordMatchResult(w.s, m.id, { home: 1, away: 1, pens: { home: 5, away: 4 } }), 'BAD_RESULT'); // faltó la prórroga
  throwsDomain(() => recordMatchResult(w.s, m.id, { home: 1, away: 1, extraTime: true }), 'BAD_RESULT');
  recordMatchResult(w.s, m.id, { home: 1, away: 1, extraTime: true, pens: { home: 5, away: 4 } });
  assert.equal(w.s.seasons.get(season.id).championId, m.homeId);
});

test('la final tiene su propia regla de desempate, independiente del resto', async () => {
  const { s, ids } = await world(4);
  const season = startedSeason(s, cup(s, 'C', { tieRule: 'none', finalTieRule: 'pens' }), ids);
  for (const m of seasonMatches(s, season.id).filter((x) => x.round === 0)) recordMatchResult(s, m.id, { home: 1, away: 1 }); // semifinales: gana el mejor sembrado
  const sf = seasonTies(s, season.id).filter((t) => t.round === 0);
  assert.ok(sf.every((t) => t.decidedBy === 'seed'));
  const [final] = seasonMatches(s, season.id).filter((x) => x.round === 1);
  throwsDomain(() => recordMatchResult(s, final.id, { home: 0, away: 0 }), 'BAD_RESULT'); // la final exige penales
  recordMatchResult(s, final.id, { home: 0, away: 0, pens: { home: 4, away: 3 } });
  assert.equal(s.seasons.get(season.id).championId, final.homeId);
});

test('fase de grupos: sorteo por bombos equilibrado y cuadro sin repetir grupo', async () => {
  const { s, ids } = await world(16);
  const season = startedSeason(s, cup(s, 'Mundial', { groups: 4 }), ids);
  const st = s.seasons.get(season.id).structure;
  assert.equal(st.groups.length, 4);
  assert.ok(st.groups.every((g) => g.teamIds.length === 4));
  assert.deepEqual(st.groups.map((g) => g.name), ['Grupo A', 'Grupo B', 'Grupo C', 'Grupo D']);
  // cada bloque de 4 equipos (por tier) reparte uno a cada grupo
  for (let i = 0; i < st.draw.order.length; i += 4) {
    assert.equal(new Set(st.draw.order.slice(i, i + 4).map((o) => o.groupIndex)).size, 4);
  }
  assert.equal(st.draw.pots.flatMap((p) => p.teamIds).length, 16);
  assert.deepEqual(st.draw.pots.map((p) => p.tier), ['S', 'A', 'B', 'C', 'D', 'E']);
  const matches = seasonMatches(s, season.id);
  assert.equal(matches.length, 24); // 4 grupos x 6 partidos
  assert.equal(Math.max(...matches.map((m) => m.matchday)), 3);
  assert.equal(seasonTies(s, season.id).filter((t) => t.round === 0).length, 4);
  assert.equal(seasonTies(s, season.id).filter((t) => t.round === 0).every((t) => t.a === null), true); // aún no se sabe quién clasifica
  playAll(s, season.id, (m) => byElo(s)(m)); // se juega todo: grupos y cuadro
  const done = s.seasons.get(season.id);
  assert.equal(done.status, 'finished');
  assert.equal(done.championId, ids[15]);
  // primera ronda del cuadro: nadie se cruza con alguien de su mismo grupo
  const groupOf = (id) => done.structure.groups.findIndex((g) => g.teamIds.includes(id));
  for (const t of seasonTies(s, season.id).filter((x) => x.round === 0)) assert.notEqual(groupOf(t.a), groupOf(t.b));
  // los clasificados son los 2 primeros de cada grupo
  const qualifiers = new Set(seasonTies(s, season.id).filter((t) => t.round === 0).flatMap((t) => [t.a, t.b]));
  done.structure.groups.forEach((_, gi) => {
    const top2 = seasonStandings(s, done, gi).slice(0, 2).map((r) => r.teamId);
    top2.forEach((id) => assert.ok(qualifiers.has(id)));
  });
  assert.equal(qualifiers.size, 8);
  assert.deepEqual(checkInvariants(s), []);
});

test('grupos: variantes (2 grupos con 1 clasificado, grupos impares, doble partido)', async () => {
  let w = await world(8);
  let season = startedSeason(w.s, cup(w.s, 'Final directa', { groups: 2, groupAdvance: 1 }), w.ids);
  assert.equal(w.s.seasons.get(season.id).structure.rounds.length, 1); // los ganadores de grupo juegan la final
  playAll(w.s, season.id);
  assert.equal(w.s.seasons.get(season.id).status, 'finished');

  w = await world(10);
  season = startedSeason(w.s, cup(w.s, 'Impares', { groups: 2, groupLegs: 2 }), w.ids);
  const st = w.s.seasons.get(season.id).structure;
  assert.deepEqual(st.groups.map((g) => g.teamIds.length), [5, 5]);
  assert.equal(seasonMatches(w.s, season.id).length, 2 * 20); // grupo de 5, ida y vuelta: 20 partidos
  assert.equal(st.groupMatchdays, 10);
  playAll(w.s, season.id);
  assert.equal(w.s.seasons.get(season.id).status, 'finished');

  w = await world(11);
  season = startedSeason(w.s, cup(w.s, 'Desparejos', { groups: 4, groupAdvance: 1 }), w.ids);
  assert.deepEqual(w.s.seasons.get(season.id).structure.groups.map((g) => g.teamIds.length).sort(), [2, 3, 3, 3]);
  playAll(w.s, season.id);
  assert.equal(w.s.seasons.get(season.id).status, 'finished');
});

test('grupos: se rechazan configuraciones imposibles', async () => {
  let w = await world(7);
  let comp = cup(w.s, 'A', { groups: 4 });
  let season = createSeason(w.s, comp.id, { participantIds: w.ids });
  throwsDomain(() => startSeason(w.s, season.id), 'NOT_ENOUGH_TEAMS');
  w = await world(11);
  comp = cup(w.s, 'B', { groups: 4, groupAdvance: 4 });
  season = createSeason(w.s, comp.id, { participantIds: w.ids });
  throwsDomain(() => startSeason(w.s, season.id), 'NOT_ENOUGH_TEAMS'); // grupos de 2 con 4 clasificados
});

test('sin diferencias de ELO no hay tiers: un único bombo', async () => {
  const { s, ids } = await world(8, { elos: false });
  const season = startedSeason(s, cup(s, 'C', { groups: 2 }), ids);
  const pots = s.seasons.get(season.id).structure.draw.pots;
  assert.equal(pots.length, 1);
  assert.equal(pots[0].tier, null);
});

test('la final y las otras rondas tienen formatos independientes; el tercer partido solo aparece en empate global', async () => {
  const { s, ids } = await world(4);
  const season = startedSeason(s, cup(s, 'Final neutral', { format: 'single', tieRule: 'none', finalFormat: 'two_legs_playoff', finalTieRule: 'pens' }), ids);
  assert.deepEqual(season.structure.rounds.map((r) => r.legs), [1, 2]);
  const semis = seasonMatches(s, season.id);
  semis.forEach((m) => recordMatchResult(s, m.id, { home: 1, away: 0 }));
  const [ida, vuelta] = seasonMatches(s, season.id).filter((m) => m.round === 1);
  assert.equal(ida.neutral || vuelta.neutral, false);
  recordMatchResult(s, ida.id, { home: 2, away: 1 });
  throwsDomain(() => recordMatchResult(s, vuelta.id, { home: 2, away: 1, pens: { home: 3, away: 4 } }), 'BAD_RESULT');
  recordMatchResult(s, vuelta.id, { home: 2, away: 1 });
  const playoff = matchesOfTie(s, ida.tieId).at(-1);
  assert.equal(playoff.leg, 3);
  assert.equal(playoff.neutral, true);
  assert.equal(season.championId, null);
  recordMatchResult(s, playoff.id, { home: 0, away: 0, pens: { home: 3, away: 4 } });
  assert.equal(season.championId, playoff.awayId);

  const regular = startedSeason(s, cup(s, 'Cruces neutrales', { format: 'two_legs_playoff', finalFormat: 'single_neutral' }), ids);
  assert.deepEqual(regular.structure.rounds.map((r) => r.legs), [2, 1]);
  seasonMatches(s, regular.id).forEach((m) => recordMatchResult(s, m.id, { home: m.leg === 1 ? 2 : 0, away: 0 }));
  const final = seasonMatches(s, regular.id).filter((m) => m.round === 1);
  assert.equal(final.length, 1);
  assert.equal(final[0].neutral, true);
  assert.equal(seasonMatches(s, regular.id).some((m) => m.leg === 3), false);
});

test('clasifica por puesto con 1, 2, 4, 8 o 16 por grupo y siembra pases directos', async () => {
  for (const advance of [1, 2, 4, 8, 16]) {
    const { s, ids } = await world(3 * Math.max(2, advance) + 1);
    const season = startedSeason(s, cup(s, 'Copa de grupos', { groups: 3, groupAdvance: advance, tieRule: 'none', finalTieRule: 'none' }), ids);
    const before = seasonTies(s, season.id).filter((t) => t.round === 0);
    const slots = before.flatMap((t) => [t.srcA, t.srcB]).filter(Boolean);
    assert.equal(new Set(slots.map((q) => `${q.group}/${q.pos}`)).size, 3 * advance);
    assert.equal(before.filter((t) => t.bye).length, before.length * 2 - 3 * advance);
    for (const m of seasonMatches(s, season.id)) recordMatchResult(s, m.id, { home: 1, away: 0 });
    const first = seasonTies(s, season.id).filter((t) => t.round === 0);
    assert.equal(first.filter((t) => t.decidedBy === 'bye').length, before.length * 2 - 3 * advance);
    for (const tie of first) {
      for (const [key, source] of [['a', tie.srcA], ['b', tie.srcB]]) {
        if (source) assert.equal(tie[key], seasonStandings(s, season, source.group)[source.pos - 1].teamId);
      }
    }
    playAll(s, season.id);
    assert.equal(season.status, 'finished');
    assert.deepEqual(checkInvariants(s), []);
  }
});

test('cada grupo puede tener un cupo distinto, limitado a su tamaño real', async () => {
  const { s, ids } = await world(7);
  const comp = cup(s, 'Cupos distintos', { groups: 2 });
  const season = createSeason(s, comp.id, { participantIds: ids });
  const groups = knockoutDraw(s, season).groups;
  const valid = groups.map((g) => g.teamIds.length === 4 ? 4 : 2);
  throwsDomain(() => updateSeasonConfig(s, season.id, { groupAdvanceByGroup: [4] }), 'BAD_CONFIG');
  updateSeasonConfig(s, season.id, { groupAdvanceByGroup: [4, 4] });
  throwsDomain(() => startSeason(s, season.id), 'NOT_ENOUGH_TEAMS');
  updateSeasonConfig(s, season.id, { groupAdvanceByGroup: valid });
  startSeason(s, season.id);
  for (const m of seasonMatches(s, season.id)) recordMatchResult(s, m.id, { home: 1, away: 0 });
  const first = seasonTies(s, season.id).filter((t) => t.round === 0);
  assert.equal(first.filter((t) => t.decidedBy === 'bye').length, 2);
  const teams = new Set(first.flatMap((t) => [t.a, t.b]).filter(Boolean));
  for (const [i, count] of valid.entries()) {
    assert.equal(seasonStandings(s, season, i).filter((row) => teams.has(row.teamId)).length, count);
  }
  playAll(s, season.id);
  assert.equal(season.status, 'finished');
});

test('ascensos, descensos y clasificados sugeridos para la próxima temporada', async () => {
  const { s, ids } = await world(12);
  const A = league(s, 'Primera', { legs: 1 });
  const B = league(s, 'Segunda', { legs: 1 });
  const C = cup(s, 'Copa');
  updateCompetition(s, A.id, { config: { relegateCount: 2, relegateTargetId: B.id, qualifyCount: 2, qualifyTargetId: C.id } });
  updateCompetition(s, B.id, { config: { qualifyCount: 2, qualifyTargetId: C.id } });
  const idsA = ids.slice(0, 6), idsB = ids.slice(6);
  const sa = startedSeason(s, A, idsA), sb = startedSeason(s, B, idsB);
  playAll(s, sa.id); playAll(s, sb.id);
  // Primera: 6 equipos (el 6.º gana todo); Segunda: idem
  const sugA = suggestParticipants(s, A.id);
  const sugB = suggestParticipants(s, B.id);
  const rankA = seasonStandings(s, s.seasons.get(sa.id)).map((r) => r.teamId);
  const rankB = seasonStandings(s, s.seasons.get(sb.id)).map((r) => r.teamId);
  assert.equal(sugA.ids.length, 6);
  // Primera pierde a sus 2 últimos y recibe a los 2 mejores de Segunda
  assert.ok(!sugA.ids.includes(rankA[5]) && !sugA.ids.includes(rankA[4]));
  assert.ok(sugB.ids.includes(rankA[5]) && sugB.ids.includes(rankA[4])); // bajan a Segunda
  assert.equal(sugB.ids.length, 6 + 2 - 2); // y suben los 2 mejores de Segunda a Primera
  assert.ok(!sugB.ids.includes(rankB[0]) && !sugB.ids.includes(rankB[1]));
  assert.ok(sugA.ids.includes(rankB[0]) && sugA.ids.includes(rankB[1]));
  assert.equal(new Set([...sugA.ids, ...sugB.ids]).size, 12); // nadie queda repetido ni perdido
  // También se sugieren los clasificados para la primera edición.
  assert.deepEqual(new Set(suggestParticipants(s, C.id).ids), new Set([...rankA.slice(0, 2), ...rankB.slice(0, 2)]));
  const sc = startedSeason(s, C, ids.slice(0, 4));
  playAll(s, sc.id);
  const sugC = suggestParticipants(s, C.id);
  const qualified = new Set([...rankA.slice(0, 2), ...rankB.slice(0, 2)]);
  assert.deepEqual(new Set(sugC.ids), qualified);
  assert.ok(sugC.notes.length >= 2);
  // crear la siguiente temporada usa esas sugerencias, con numeración correlativa
  const next = createSeason(s, A.id);
  assert.equal(next.number, 2);
  assert.equal(next.label, 'Temporada 2');
  assert.deepEqual(new Set(next.participantIds), new Set(sugA.ids));
  assert.equal(openSeasonOf(s, A.id).id, next.id);
  assert.deepEqual(checkInvariants(s), []);
});

test('bloqueos: un equipo en temporada no pierde su arquero ni se elimina', async () => {
  const { s, ids } = await world(4);
  const comp = league(s);
  const season = createSeason(s, comp.id, { participantIds: ids });
  throwsDomain(() => removeTeam(s, ids[0]), 'TEAM_IN_SEASON'); // anotado en una temporada sin terminar
  startSeason(s, season.id);
  const members = membersOf(s, ids[0]);
  const gk = members.find((p) => p.role === 'arquero');
  const field = members.filter((p) => p.role === 'delantero');
  throwsDomain(() => movePerson(s, gk.id, null), 'TEAM_IN_SEASON');
  throwsDomain(() => removePerson(s, gk.id), 'TEAM_IN_SEASON');
  throwsDomain(() => updatePerson(s, gk.id, { role: 'dt' }), 'TEAM_IN_SEASON');
  updatePerson(s, field[0].id, { role: 'mediocampista' }); // sigue siendo jugador de campo
  movePerson(s, field[1].id, null); // quedan otros jugadores de campo
  const spare = createPerson(s, { name: 'Segundo arquero', role: 'arquero', teamId: ids[0] });
  movePerson(s, gk.id, null); // ahora sí: hay otro arquero
  assert.ok(spare.id);
  // terminada la temporada, el equipo con historia se archiva en vez de borrarse
  playAll(s, season.id);
  assert.equal(removeTeam(s, ids[1]).archived, true);
  assert.equal(s.teams.get(ids[1]).archived, true);
  assert.deepEqual(checkInvariants(s), []);
});

test('competición: se archiva con temporadas jugadas y se bloquea con una abierta', async () => {
  const { s, ids } = await world(4);
  const a = league(s, 'A');
  const b = league(s, 'B');
  const season = startedSeason(s, a, ids);
  throwsDomain(() => removeCompetition(s, a.id), 'SEASON_OPEN');
  playAll(s, season.id);
  assert.equal(removeCompetition(s, a.id).archived, true);
  assert.equal(s.competitions.get(a.id).archived, true);
  assert.equal(removeCompetition(s, b.id).archived, false);
  league(s, 'A'); // el nombre queda libre
});

test('persistencia: temporada, sorteo, cruces y resultados sobreviven al reabrir', async () => {
  const { session, library, entry, s, ids } = await world(16);
  const comp = await session.run((st) => cup(st, 'Mundial', { groups: 4, format: 'two_legs' }));
  const season = await session.run((st) => startedSeason(st, comp, ids));
  const draw = JSON.stringify(session.state.seasons.get(season.id).structure.groups);
  for (const m of seasonMatches(session.state, season.id).slice(0, 5)) await session.run((st) => recordMatchResult(st, m.id, { home: 2, away: 0 }));
  await session.close();
  const again = await library.open(entry.id);
  const st = again.state;
  assert.equal(JSON.stringify(st.seasons.get(season.id).structure.groups), draw);
  assert.equal(seasonMatches(st, season.id).length, 24);
  assert.equal(seasonMatches(st, season.id).filter((m) => m.result).length, 5);
  assert.equal(seasonTies(st, season.id).length, 4 + 2 + 1);
  assert.equal(st.competitions.get(comp.id).config.format, 'two_legs');
  assert.deepEqual(checkInvariants(st), []);
  // se puede seguir jugando donde se dejó
  playAll(st, season.id);
  assert.equal(st.seasons.get(season.id).status, 'finished');
  assert.ok(s);
});

test('dos vías consecutivas usan la tabla final y las reglas de esa temporada', async () => {
  const {s, ids} = await world(10);
  const a = cup(s, 'Libertadores'), b = cup(s, 'Sudamericana');
  const l = league(s, 'Primera', { legs: 1, qualifyTargetId: a.id, secondaryTargetId: b.id, secondaryCount: 4, secondaryEnabled: true });
  for (const [primary, secondary, enabled] of [[4,4,true], [5,4,true], [0,4,true], [7,8,true], [4,4,false]]) {
    const season = startedSeason(s, l, ids, {qualifyCount: primary, secondaryCount: secondary, secondaryEnabled: enabled});
    playAll(s, season.id);
    const rank = seasonStandings(s, season).map(row => row.teamId);
    const first = suggestParticipants(s, a.id).ids;
    const next = suggestParticipants(s, b.id).ids;
    assert.deepEqual(first, rank.slice(0, primary));
    assert.deepEqual(next, enabled ? rank.slice(primary, primary + secondary) : []);
    assert.ok(next.every(id => !first.includes(id)));
  }
});
test('descienden sin destino y vuelven solo quienes ganan el ascenso', async () => {
  const {s, ids} = await world(12);
  const a = league(s, 'Primera', {legs:1, relegateCount:4});
  const b = league(s, 'B', {legs:1, qualifyCount:4, qualifyTargetId:a.id});
  const first = startedSeason(s,a,ids.slice(0,8));
  playAll(s,first.id);
  const ranked = seasonStandings(s,first).map(row => row.teamId);
  const down = ranked.slice(-4);
  const draft = createSeason(s,a.id);
  const second = startedSeason(s,b,[...down,...ids.slice(8)]);
  const winners = [...down.slice(0,2), ...ids.slice(8,10)];
  playAll(s,second.id,m => ({home:winners.includes(m.homeId)?2:0, away:winners.includes(m.awayId)?2:0}));
  const expected = new Set([...ranked.slice(0,4), ...winners]);
  assert.deepEqual(new Set(draft.participantIds), expected);
});

for (const [teamCount, carryPoints] of [[4, false], [5, true]]) {
  test(`Apertura y Clausura: ${teamCount} equipos, arrastre ${carryPoints}`, async () => {
    const { s, ids } = await world(teamCount);
    const comp = league(s, 'Liga anual', {splitSeason:true, carryPoints, legs:2, titleMode:'annual'});
    const season = startedSeason(s, comp, ids);
    const [opening, closing] = season.structure.phases;
    const matches = seasonMatches(s, season.id);
    const first = matches.filter(m => m.matchday <= opening.last);
    const second = matches.filter(m => m.matchday >= closing.first);
    assert.equal(first.length, teamCount * (teamCount - 1) / 2);
    assert.equal(second.length, first.length);
    assert.equal(new Set(first.map(m => [m.homeId,m.awayId].sort().join('|'))).size, first.length);
    for (const m of first) assert.ok(second.some(n => n.homeId === m.awayId && n.awayId === m.homeId));
    throwsDomain(() => recordMatchResult(s,second[0].id,{home:1,away:0}), 'OPENING_PENDING');
    for (const m of first) recordMatchResult(s,m.id,{home:0,away:0});
    assert.equal(season.status, 'active');
    assert.equal(season.championId, null);
    assert.equal(opening.finalOrder.length,teamCount);
    assert.ok(seasonStandings(s,season,null,'closing').every(r => r.played === 0));
    for (const m of second) recordMatchResult(s,m.id,byElo(s)(m));
    assert.equal(season.status,'finished');
    assert.equal(season.championId,seasonStandings(s,season)[0].teamId);
    const annual = seasonStandings(s,season);
    for (const row of seasonStandings(s,season,null,'closing')) {
      assert.equal(row.played, teamCount - 1);
      assert.equal(annual.find(r => r.teamId === row.teamId).points, row.points + teamCount - 1);
    }
    const { leagueDateContext } = await import('../src/core/leagueDateContext.js');
    const context = leagueDateContext(s,season,closing.first);
    assert.equal(context.rows.reduce((n,r) => n+r.played,0), 2 * Math.floor(teamCount/2) + (carryPoints ? teamCount*(teamCount-1) : 0));
  });
}

for (const mode of ['opening','closing','both','annual','double']) {
  test('Palmarés de temporada dividida: '+mode, async () => {
    const {s,ids,session,library,entry} = await world(4);
    const {titlesOf} = await import('../src/core/history.js');
    const {trophyStandings} = await import('../src/core/deskMetrics.js');
    const [a,b,c,d] = ids;
    const season = startedSeason(s,league(s,'Liga',{splitSeason:true,carryPoints:true,titleMode:mode==='double'?'both':mode}),ids);
    const wins = [];
    for (const phase of season.structure.phases) {
      const order = (phase.id==='opening' || mode==='double') ? [a,c,d,b] : [b,c,d,a];
      for (const m of seasonMatches(s,season.id).filter(m=>m.matchday>=phase.first && m.matchday<=phase.last)) {
        const home=order.indexOf(m.homeId)<order.indexOf(m.awayId);
        recordMatchResult(s,m.id,{home:Number(home),away:Number(!home)});
      }
      if ([phase.id,'both','double'].includes(mode)) wins.push(order[0]);
      if (phase.id==='opening') {
        assert.equal(season.status,'active');
        assert.deepEqual(titlesOf(s).map(t=>t.championId),wins);
      }
    }
    if (mode==='annual') wins.push(c);
    assert.equal(season.finalOrder[0],mode==='double'?a:c);
    assert.equal(season.championId,mode==='annual'?c:null);
    assert.deepEqual(titlesOf(s).map(t=>t.championId).reverse(),wins);
    assert.equal(trophyStandings([season]).reduce((n,row)=>n+row.wins.length,0),wins.length);
    const player=membersOf(s,a).find(p=>p.role==='arquero');
    assert.equal(titlesOf(s,{playerId:player.id}).length,wins.filter(id=>id===a).length);
    assert.deepEqual(checkInvariants(s),[]);
    await session.close();
    const reopened=await library.open(entry.id);
    assert.deepEqual(titlesOf(reopened.state).map(t=>t.championId).reverse(),wins);
  });
}

test('Dos títulos por defecto al activar las fases, incluso al editar una liga tradicional', async () => {
  const {s,ids}=await world(4);
  const nueva=league(s,'Nueva',{splitSeason:true});
  assert.equal(nueva.config.titleMode,'both');
  const tradicional=league(s,'Tradicional');
  updateCompetition(s,tradicional.id,{config:{splitSeason:true}});
  assert.equal(tradicional.config.titleMode,'both');
  const temporada=createSeason(s,nueva.id,{participantIds:ids});
  delete temporada.config.titleMode; // Formato anterior con campeón por acumulada.
  updateSeasonConfig(s,temporada.id,{pointsWin:4});
  assert.equal(temporada.config.titleMode,'annual');
  assert.equal(nueva.config.titleMode,'both');
});

test('Cupos por fase: cierre del Apertura, copa en curso, doble vía y próxima edición', async () => {
  const {s,ids,session,library,entry}=await world(6);
  const early=cup(s,'Copa de la Liga'), libertadores=cup(s,'Libertadores'), sudamericana=cup(s,'Sudamericana');
  const rules={splitSeason:true,qualifyCount:2,qualifyTargetId:libertadores.id,
    secondaryEnabled:true,secondaryCount:2,secondaryTargetId:sudamericana.id,
    phaseRoutes:[{scope:'both',first:1,count:2,targetId:early.id},{scope:'closing',first:3,count:1,targetId:libertadores.id}]};
  const comp=league(s,'Profesional',rules);
  throwsDomain(()=>updateCompetition(s,comp.id,{config:{phaseRoutes:[...rules.phaseRoutes,{scope:'opening',first:2,count:1,targetId:early.id}]}}),'BAD_CONFIG');
  const season=startedSeason(s,comp,ids);
  const draft=createSeason(s,early.id);
  for (const m of seasonMatches(s,season.id).filter(m=>m.matchday<=season.structure.phases[0].last))
    recordMatchResult(s,m.id,byElo(s)(m));
  const opening=season.structure.phases[0].finalOrder;
  assert.equal(season.status,'active');
  assert.deepEqual(draft.participantIds,opening.slice(0,2));
  assert.deepEqual(draft.qualificationOrigins.map(a=>[a.scope,a.position]),[['opening',1],['opening',2]]);
  startSeason(s,draft.id);
  const original=JSON.stringify(draft.qualificationOrigins);
  const libDraft=createSeason(s,libertadores.id);
  // El tercero del Clausura también puede entrar por la acumulada.
  for (const m of seasonMatches(s,season.id).filter(m=>!m.result)) {
    const ranking=[opening[2],opening[1],opening[0],...opening.slice(3)];
    const home=ranking.indexOf(m.homeId)<ranking.indexOf(m.awayId);
    recordMatchResult(s,m.id,{home:+home,away:+!home});
  }
  assert.equal(JSON.stringify(draft.qualificationOrigins),original);
  assert.equal(new Set(libDraft.participantIds).size,libDraft.participantIds.length);
  assert.deepEqual(new Set(libDraft.participantIds),new Set([...season.finalOrder.slice(0,2),opening[0]]));
  assert.equal(libDraft.qualificationOrigins.length,3);
  assert.deepEqual(suggestParticipants(s,sudamericana.id).ids,season.finalOrder.slice(2,4));
  playAll(s,draft.id);
  const next=createSeason(s,early.id);
  assert.deepEqual(next.participantIds,season.structure.phases[1].finalOrder.slice(0,2));
  assert.ok(next.qualificationOrigins.every(a=>a.targetNumber===2 && a.scope==='closing'));
  await session.close();
  const reloaded=await library.open(entry.id);
  assert.deepEqual(reloaded.state.seasons.get(libDraft.id).qualificationOrigins,libDraft.qualificationOrigins);
});

test('Repartir los restantes entre Liga A y B conserva la selección de B y excluye otras ligas abiertas', async()=>{
  const {addRemainingLeagueTeams}=await import('../src/core/seasons.js');
  const {s,ids}=await world(8);
  const a=startedSeason(s,league(s,'A'),ids.slice(0,2));
  const b=league(s,'B');
  createSeason(s,b.id,{participantIds:[ids[2]]});
  startedSeason(s,league(s,'C'),ids.slice(3,5));
  startedSeason(s,cup(s),ids.slice(5,7));
  const target=addRemainingLeagueTeams(s,a.id,b.id);
  assert.deepEqual(target.participantIds,[ids[2],...ids.slice(5)]);
  assert.deepEqual(a.participantIds,ids.slice(0,2));
  throwsDomain(()=>addRemainingLeagueTeams(s,a.id,b.id),'NO_TEAMS');
});

test('Plazas por etiqueta en Libertadores: ingreso directo, doble vía, cambios en preparación y próxima edición', async()=>{
  const {s,ids,session,library,entry}=await world(5);
  const {updateTeam}=await import('../src/core/teams.js');
  s.meta.config.clubLabels=[{id:'con',name:'CONMEBOL'}];s.touchMeta();
  const copa=cup(s,'Libertadores');
  const draft=createSeason(s,copa.id,{participantIds:[ids[0]]});
  updateTeam(s,ids[1],{labelIds:['con']});
  updateCompetition(s,copa.id,{config:{qualifyingLabelIds:['con']}});
  assert.deepEqual(draft.participantIds,[ids[0],ids[1]]);
  updateTeam(s,ids[2],{labelIds:['con']});
  updateTeam(s,ids[1],{labelIds:[]});
  assert.deepEqual(draft.participantIds,[ids[0],ids[2]]);
  const origin=startedSeason(s,league(s,'Argentina',{qualifyTargetId:copa.id,qualifyCount:2}),ids);
  updateTeam(s,ids[4],{labelIds:['con']});
  playAll(s,origin.id);
  assert.deepEqual(new Set(draft.participantIds),new Set([ids[0],ids[2],ids[3],ids[4]]));
  updateTeam(s,ids[4],{labelIds:[]});
  assert.ok(draft.participantIds.includes(ids[4]));
  startSeason(s,draft.id);
  updateTeam(s,ids[2],{labelIds:[]});
  assert.ok(draft.participantIds.includes(ids[2]));
  playAll(s,draft.id);
  updateTeam(s,ids[1],{labelIds:['con']});
  const next=createSeason(s,copa.id);
  assert.deepEqual(new Set(next.participantIds),new Set([ids[1],ids[3],ids[4]]));
  await session.close();
  const reopened=await library.open(entry.id);
  assert.deepEqual(reopened.state.seasons.get(next.id).participantIds,next.participantIds);
});

test('una final a partido único siempre es en cancha neutral; los demás cruces y la final a ida y vuelta, no', async () => {
  const { s, ids } = await world(8);
  const single = startedSeason(s, cup(s, 'Copa única'), ids);
  playAll(s, single.id);
  const rounds = single.structure.rounds.length;
  const ko = seasonMatches(s, single.id).filter((m) => m.stage === 'knockout');
  assert.ok(ko.filter((m) => m.round === rounds - 1).every((m) => m.neutral));
  assert.ok(ko.filter((m) => m.round < rounds - 1).every((m) => !m.neutral));
  const twoLegs = startedSeason(s, cup(s, 'Copa doble', { format: 'two_legs', finalFormat: 'two_legs' }), ids);
  playAll(s, twoLegs.id);
  assert.ok(seasonMatches(s, twoLegs.id).every((m) => !m.neutral));
});
