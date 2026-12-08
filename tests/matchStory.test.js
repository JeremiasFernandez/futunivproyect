import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formationOf, pitchSpots, ratingBand, ratingText, matchStory, goalFlow, averageRating } from '../src/core/matchStory.js';

const pl = (id, role, extra = {}) => ({ id, name: `Jugador ${id}`, role, goals: 0, assists: 0, yellows: 0, red: null, rating: 6, ...extra });
const eleven = (prefix) => [pl(prefix + 'gk', 'arquero'), ...[1, 2, 3, 4].map((i) => pl(prefix + 'd' + i, 'defensor')),
  ...[1, 2, 3].map((i) => pl(prefix + 'm' + i, 'mediocampista')), ...[1, 2, 3].map((i) => pl(prefix + 'f' + i, 'delantero'))];

test('la formación sale de los puestos de los titulares', () => {
  const f = formationOf(eleven('a'));
  assert.equal(f.label, '4-3-3');
  assert.equal(f.rows.length, 4);
  const many = [pl('g', 'arquero'), ...Array.from({ length: 10 }, (_, i) => pl('f' + i, 'delantero'))];
  assert.equal(formationOf(many).label, '10');
  assert.deepEqual(formationOf(many).rows.map((r) => r.length), [1, 5, 5]);
});

test('cada equipo ocupa su mitad de la cancha y el visitante va espejado', () => {
  const home = pitchSpots(eleven('h'));
  const away = pitchSpots(eleven('a'), true);
  assert.equal(home.length, 11);
  assert.ok(home.every((s) => s.x > 0 && s.x < 50 && s.y > 0 && s.y < 100));
  assert.ok(away.every((s) => s.x > 50 && s.x < 100));
  assert.equal(home.find((s) => s.player.role === 'arquero').x, 6);
  assert.equal(pitchSpots([pl('solo', 'delantero')]).length, 1);
});

test('bandas y texto de las notas', () => {
  assert.equal(ratingBand(9.1), 'elite');
  assert.equal(ratingBand(7), 'good');
  assert.equal(ratingBand(6), 'ok');
  assert.equal(ratingBand(4.2), 'bad');
  assert.equal(ratingBand(undefined), 'none');
  assert.equal(ratingText(7.456), '7,5');
  assert.equal(averageRating([pl('a', 'defensor', { rating: 6 }), pl('b', 'defensor', { rating: 8 }), pl('c', 'defensor', { rating: undefined })]), 7);
});

function fakeMatch(events, result, extra = {}) {
  const home = { teamId: 'H', name: 'Local', players: eleven('h') };
  const away = { teamId: 'A', name: 'Visita', players: eleven('a') };
  return { result: { extraTime: false, pens: null, ...result }, report: { events, sides: [home, away], minutes: 90 }, ...extra };
}

test('detecta remontadas y goleadas', () => {
  const comeback = fakeMatch([
    { minute: 10, type: 'goal', teamId: 'A', playerId: 'af1' },
    { minute: 50, type: 'goal', teamId: 'H', playerId: 'hf1' },
    { minute: 70, type: 'goal', teamId: 'H', playerId: 'hf1' },
  ], { home: 2, away: 1 });
  comeback.report.sides[0].players.find((p) => p.id === 'hf1').goals = 2;
  const story = matchStory(comeback);
  assert.match(story.headline, /Remontada de Local/);
  assert.equal(story.winnerId, 'H');
  assert.ok(story.tags.some((t) => t.text === 'Doblete de hf1'));
  assert.deepEqual(goalFlow(comeback.report, 'H').map((g) => `${g.home}-${g.away}`), ['0-1', '1-1', '2-1']);

  const rout = fakeMatch([1, 2, 3, 4].map((m) => ({ minute: m * 10, type: 'goal', teamId: 'A', playerId: 'af2' })), { home: 0, away: 4 });
  assert.match(matchStory(rout).headline, /Goleada de Visita/);
  assert.ok(matchStory(rout).tags.some((t) => t.text.startsWith('Valla invicta')));
});

test('empates, gol agónico y penales', () => {
  assert.equal(matchStory(fakeMatch([], { home: 0, away: 0 })).headline, 'Empate sin goles');
  const late = fakeMatch([{ minute: 89, type: 'goal', teamId: 'A', playerId: 'af1' }], { home: 0, away: 1 });
  assert.match(matchStory(late).headline, /sobre la hora/);
  const pens = fakeMatch([], { home: 1, away: 1, pens: { home: 3, away: 4 } });
  assert.match(matchStory(pens).headline, /Visita lo ganó por penales/);
  assert.equal(matchStory({ result: null, report: null }), null);
});
