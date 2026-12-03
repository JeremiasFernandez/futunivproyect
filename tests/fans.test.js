import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { adjustElo } from '../src/core/elo.js';
import { setPrincipal } from '../src/core/rivalries.js';
import { membersOf } from '../src/core/selectors.js';
import { movePerson } from '../src/core/transfers.js';
import { lifeOf } from '../src/core/lives.js';
import { setImportance } from '../src/core/importance.js';
import { FAN_LEVELS, fanLevel, fansOf, matchFanDelta, shiftFans, crowdEdge } from '../src/core/fans.js';

async function league(n = 6, config = {}) {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = 'tribunas';
  s.meta.config.departures = 'off';
  s.meta.config.injuries = false;
  const teams = Array.from({ length: n }, (_, i) => fullTeam(s, 'Club ' + i, 400 + i * 60, 8));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2, ...config } });
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  return { s, teams, season };
}

test('Los niveles van de Crisis a Extasiada y los clubes nuevos arrancan Indiferentes', () => {
  assert.deepEqual(FAN_LEVELS.map((l) => l.label), ['Crisis', 'Harta', 'Enojada', 'Indiferente', 'Feliz', 'Eufórica', 'Extasiada']);
  assert.equal(fanLevel(60).id, 'euforica');
  assert.equal(fanLevel(fansOf({}).mood).id, 'indiferente');
  assert.equal(fanLevel(-90).id, 'crisis');
  assert.equal(fanLevel(80).id, 'extasiada');
  assert.equal(crowdEdge({}), 0, 'sin registro no hay efecto de tribuna');
});

test('Una temporada mueve a las hinchadas: el campeón festeja y el que desciende sufre', async () => {
  const { s, teams, season } = await league(6, { relegateCount: 1 });
  while (season.status === 'active') simulateMatchday(s, season.id);
  const champion = s.teams.get(season.championId);
  const relegated = s.teams.get(season.finalOrder.at(-1));
  assert.ok(champion.fans.notes.some((n) => /Campeones/.test(n.text)));
  assert.ok(relegated.fans.notes.some((n) => /descenso/.test(n.text)));
  assert.ok(champion.fans.mood > relegated.fans.mood);
  for (const t of teams) {
    const f = s.teams.get(t.id).fans;
    assert.ok(f.mood >= -100 && f.mood <= 100 && f.notes.length <= 6);
  }
  const ms = [...s.matches.values()].filter((m) => m.report);
  assert.ok(ms.every((m) => Number.isFinite(m.report.attendance)));
});

test('Ganar un clásico como punto pesa más que ganar como favorito', async () => {
  const { s, teams, season } = await league(2);
  const m = [...s.matches.values()].find((x) => x.matchday === 1);
  setPrincipal(s, m.homeId, m.awayId);
  adjustElo(s, 'team', m.homeId, -300);
  m.result = { home: 1, away: 0 };
  const underdog = matchFanDelta(s, m, season, m.homeId);
  const favorite = matchFanDelta(s, { ...m, result: { home: 0, away: 1 } }, season, m.awayId);
  assert.ok(underdog.delta > favorite.delta, `${underdog.delta} vs ${favorite.delta}`);
  assert.match(underdog.reason, /clásico/);
  m.result = null;
  assert.ok(teams.length === 2);
});

test('Vender a un ídolo enoja a la hinchada', async () => {
  const { s, teams } = await league(2);
  const club = s.teams.get(teams[0].id);
  const idol = membersOf(s, club.id).find((p) => p.role === 'delantero');
  lifeOf(s, idol).bonds[club.id] = 200;
  const before = fansOf(club).mood;
  movePerson(s, idol.id, teams[1].id);
  assert.ok(s.teams.get(club.id).fans.mood < before);
  assert.match(s.teams.get(club.id).fans.notes[0].text, /ídolo/);
});

test('Los extremos salen en Noticias, sin aviso salvo para clubes favoritos', async () => {
  const { s, teams } = await league(2);
  const club = s.teams.get(teams[0].id);
  shiftFans(s, club, -150, 1, 'Prueba');
  const article = s.meta.newsroom.articles.at(-1);
  assert.equal(article.category, 'Tribunas');
  assert.equal(article.quiet, true);
  club.favorite = true;
  shiftFans(s, club, 200, 2, 'Prueba', { ecstasy: true });
  assert.equal(s.meta.newsroom.articles.at(-1).quiet, false);
});

test('El Éxtasis no llega con resultados: hace falta una gesta', async () => {
  const { s, teams } = await league(2);
  const club = s.teams.get(teams[0].id);
  shiftFans(s, club, 500, 1, 'Muchas victorias');
  assert.equal(fanLevel(club.fans.mood).id, 'euforica', 'sin título grande queda Eufórica');
  shiftFans(s, club, 5, 2, '¡Campeones!', { ecstasy: true });
  assert.equal(fanLevel(club.fans.mood).id, 'extasiada');
  shiftFans(s, club, -30, 3, 'Derrota');
  assert.equal(club.fans.ecstasy, false, 'al bajar del Éxtasis hace falta otra gesta para volver');
  shiftFans(s, club, 30, 4, 'Victoria');
  assert.ok(club.fans.mood < 80);
});

test('Ganar una competición Máxima lleva al Éxtasis y paga mucho más premio', async () => {
  const play = async (level) => {
    const { s, season } = await league(4);
    setImportance(s, season.competitionId, level);
    while (season.status === 'active') simulateMatchday(s, season.id);
    const champ = s.teams.get(season.championId);
    return { level: fanLevel(champ.fans.mood).id, prize: champ.economy.totals.prizes };
  };
  const comun = await play(3), maxima = await play(5);
  assert.notEqual(comun.level, 'extasiada', 'una liga sola no alcanza para el Éxtasis');
  assert.equal(maxima.level, 'extasiada');
  assert.ok(maxima.prize > comun.prize * 3, `${maxima.prize} vs ${comun.prize}`);
});
