import test from 'node:test';
import assert from 'node:assert/strict';
import { playbackSteps } from '../src/ui/matchPlayback.js';
import { dramaTimeline, matchHighlights, climate } from '../src/ui/matchDrama.js';

// goals: [[minuto, 0 local | 1 visitante, jugador?]], extra: otros eventos
function fake(goals, { extra = [], pens = null, minutes = 90 } = {}) {
  const events = goals.map(([minute, side, playerId]) => ({ minute, type: 'goal', teamId: side ? 'B' : 'A', playerId: playerId ?? (side ? 'b9' : 'a9') }));
  events.push(...extra);
  events.sort((x, y) => x.minute - y.minute);
  const home = goals.filter((g) => !g[1]).length, away = goals.length - home;
  return { homeId: 'A', awayId: 'B', result: { home, away, ...(pens ? { pens } : {}) }, report: { minutes, events } };
}
const run = (m, opts) => dramaTimeline(m, playbackSteps(m), opts);
const kinds = (line) => line.map((x) => x.moment?.kind).filter(Boolean);

test('Remontada épica: de 0-2 a 3-2', () => {
  const line = run(fake([[10, 1], [20, 1], [50, 0], [60, 0], [70, 0]]));
  assert.ok(kinds(line).includes('empato'));
  assert.ok(kinds(line).includes('epica'));
  assert.ok(matchHighlights(fake([[10, 1], [20, 1], [50, 0], [60, 0], [70, 0]]), playbackSteps(fake([[10, 1], [20, 1], [50, 0], [60, 0], [70, 0]]))).some((t) => t.kind === 'remontada'));
});

test('Sobre la hora: el gol que desempata o empata desde el 85′', () => {
  assert.ok(kinds(run(fake([[30, 0], [40, 1], [88, 1]]))).includes('horaGana'));
  assert.ok(kinds(run(fake([[30, 0], [89, 1]]))).includes('horaEmpata'));
  assert.ok(!kinds(run(fake([[30, 0], [31, 0], [88, 0]]))).some((k) => k.startsWith('hora')), 'un 3-0 al 88′ no es sobre la hora');
});

test('Goles que suben el tono, lluvia de goles y locura', () => {
  const goals = Array.from({ length: 9 }, (_, i) => [5 + i * 9, i % 2]);
  const line = run(fake(goals));
  const pitches = line.filter((x) => x.step.goal).map((x) => x.pitch);
  assert.deepEqual(pitches, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(kinds(line).includes('lluvia') && kinds(line).includes('locura'));
  assert.equal(line.at(-1).moment.kind, 'historico');
  assert.equal(line.at(-1).climate, 'fuego');
});

test('Hat-trick, goleada y paliza', () => {
  const line = run(fake([[10, 0, 'x'], [20, 0, 'x'], [30, 0, 'y'], [40, 0, 'x'], [50, 0], [60, 0]]));
  const all = line.flatMap((x) => [x.moment?.kind, ...x.extra.map((e) => e.kind)]);
  assert.ok(all.includes('hattrick') && all.includes('goleada') && all.includes('paliza'));
});

test('0-0: aburrido al 60′, frío y para el olvido', () => {
  const line = run(fake([], { extra: [{ minute: 70, type: 'yellow', teamId: 'A', playerId: 'a1' }] }));
  const bored = line.find((x) => x.moment?.kind === 'aburrido');
  assert.equal(bored.step.minute, 60);
  assert.equal(climate(line.at(-2).heat), 'frio');
  assert.equal(line.at(-1).moment.kind, 'olvido');
});

test('Tensión desde el 80′ con un gol de diferencia, y se apaga si se escapa', () => {
  const line = run(fake([[20, 0], [85, 0]]));
  const t = line.findIndex((x) => x.moment?.kind === 'tension');
  assert.equal(line[t].step.minute, 80);
  assert.ok(line[t].tension);
  assert.equal(line.find((x) => x.step.minute === 85).tension, false);
});

test('Batacazo: gana el que tenía mucho menos ELO; nunca adelanta lo que viene', () => {
  const m = fake([[50, 1]]);
  assert.equal(run(m, { eloGap: 300 }).at(-1).moment.kind, 'batacazo');
  assert.equal(run(m, { eloGap: 50 }).at(-1).moment, null);
  // Lo que pasa antes del gol no depende de que después haya remontada.
  const a = run(fake([[10, 1], [20, 1]])), b = run(fake([[10, 1], [20, 1], [70, 0], [75, 0], [80, 0]]));
  assert.deepEqual(a.slice(0, 2).map((x) => [x.heat, x.moment?.kind]), b.slice(0, 2).map((x) => [x.heat, x.moment?.kind]));
});

test('Penales y roja', () => {
  const m = fake([[10, 0], [70, 1]], { pens: { home: 4, away: 3 }, extra: [{ minute: 40, type: 'red', teamId: 'B', playerId: 'b2' }, { minute: 90, type: 'shootoutGoal', teamId: 'A', playerId: 'a1', kick: 1 }] });
  const line = run(m);
  assert.ok(kinds(line).includes('roja'));
  assert.ok(kinds(line).includes('penales'));
  assert.equal(line.at(-1).moment.kind, 'penalesGana');
  assert.deepEqual(line.at(-1).reds, [0, 1]);
});

test('El reloj nunca va para atrás: ni con penales ni con un gol que acerca el partido después del 80′', () => {
  const cases = [
    fake([], { pens: { home: 4, away: 3 }, minutes: 120, extra: [{ minute: 120, type: 'shootoutGoal', teamId: 'A', playerId: 'a1', kick: 1 }] }),
    fake([[30, 0], [70, 1]], { pens: { home: 4, away: 3 }, minutes: 120, extra: [{ minute: 120, type: 'shootoutGoal', teamId: 'A', playerId: 'a1', kick: 1 }] }),
    fake([[10, 1], [20, 1], [86, 0]]),
    fake([[10, 1], [20, 1], [30, 1], [82, 0], [88, 0]]),
  ];
  for (const m of cases) {
    const minutes = run(m).map((x) => x.step.minute);
    for (let i = 1; i < minutes.length; i++) assert.ok(minutes[i] >= minutes[i - 1], `${minutes.join(',')}`);
  }
});
