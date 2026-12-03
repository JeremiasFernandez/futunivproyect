import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { setPrincipal } from '../src/core/rivalries.js';
import { matchQuality } from '../src/core/matchQuality.js';
import { matchDeservesAlert, isPrincipalDerby } from '../src/core/matchAlerts.js';

test('Solo avisan los partidos de 8 o más y los clásicos; el resto queda en Noticias', async () => {
  const { session } = await newSession();
  const s = session.state;
  s.meta.seed = 'avisos';
  s.meta.config.departures = 'off';
  const teams = Array.from({ length: 8 }, (_, i) => fullTeam(s, 'Club ' + i, 500, 10));
  setPrincipal(s, teams[0].id, teams[1].id);
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
  while (season.status === 'active') simulateMatchday(s, season.id);
  const played = [...s.matches.values()].filter((m) => m.result);
  for (const m of played) {
    const expected = isPrincipalDerby(s, m) || matchQuality(s, m).score >= 8;
    assert.equal(matchDeservesAlert(s, m), expected);
  }
  assert.ok(played.some((m) => isPrincipalDerby(s, m) && matchDeservesAlert(s, m)), 'los clásicos avisan');
  assert.ok(played.some((m) => !matchDeservesAlert(s, m)), 'la mayoría de los partidos no avisa');
  const articles = s.meta.newsroom.articles;
  const shown = articles.filter((a) => !a.quiet && (!a.matchId || matchDeservesAlert(s, s.matches.get(a.matchId))));
  assert.ok(shown.length < articles.length, 'hay noticias que quedan solo en la sección');
  assert.ok(articles.filter((a) => a.key.startsWith('date/')).every((a) => a.quiet), 'los resúmenes de fecha no avisan');
  for (const m of played.filter((x) => matchQuality(s, x).score >= 9 && !isPrincipalDerby(s, x))) {
    assert.ok(articles.some((a) => a.matchId === m.id), 'cada partidazo de 9 o más tiene su noticia');
  }
});

test('Las noticias chicas salen solo para favoritos y clubes grandes, y solo avisan las de favoritos', async () => {
  const { publish } = await import('../src/core/press.js');
  const { session } = await newSession();
  const s = session.state;
  const teams = Array.from({ length: 9 }, (_, i) => fullTeam(s, 'Club ' + i, 400 + i * 20, 3));
  const small = teams[0], big = teams[8];
  publish(s, 'a', 'Mercado', 'Chica de un club chico', '', small.id, null, { minor: true });
  publish(s, 'b', 'Mercado', 'Chica de un grande', '', big.id, null, { minor: true });
  publish(s, 'c', 'Mercado', 'Solo favoritos', '', big.id, null, { minor: 'fav' });
  small.favorite = true;
  publish(s, 'd', 'Mercado', 'Chica de un favorito', '', small.id, null, { minor: 'fav' });
  publish(s, 'e', 'Campeones', 'Campeón', '', big.id);
  const titles = s.meta.newsroom.articles.map((a) => a.title);
  assert.deepEqual(titles, ['Chica de un grande', 'Chica de un favorito', 'Campeón']);
  const quiet = Object.fromEntries(s.meta.newsroom.articles.map((a) => [a.title, a.quiet]));
  assert.deepEqual(quiet, { 'Chica de un grande': true, 'Chica de un favorito': false, 'Campeón': false });
});
