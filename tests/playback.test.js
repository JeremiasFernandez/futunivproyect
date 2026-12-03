import assert from 'node:assert/strict';
import test from 'node:test';
import { newSession } from './helpers.js';
import { createTeam } from '../src/core/teams.js';
import { createMembersFromLines, MEMBER_COMMANDS } from '../src/core/people.js';
import { ROLE_ORDER } from '../src/core/constants.js';
import { playbackSteps } from '../src/ui/matchPlayback.js';

test('los 12 comandos cubren los roles y agregan las líneas válidas junto con nombres sin comando', async () => {
  const { session } = await newSession();
  const state = session.state;
  const team = createTeam(state, { name: 'Club de prueba' });
  assert.deepEqual(new Set(Object.values(MEMBER_COMMANDS)), new Set(ROLE_ORDER));
  const lines = Object.keys(MEMBER_COMMANDS).map((command) => `/${command.toUpperCase()} Nombre ${command}`);
  lines.push('/desconocido Error', '/a', '/dt Segundo DT', 'Jugador sin comando', '', '/o Integrante final');
  const result = createMembersFromLines(state, { teamId: team.id, text: lines.join('\r\n'), defaultRole: 'mediocampista' });
  assert.equal(result.created.length, 14);
  assert.deepEqual(result.errors.map((error) => error.line), [13, 14, 15]);
  assert.equal(result.created.at(-2).role, 'mediocampista');
  assert.equal([...state.persons.values()].filter((p) => p.role === 'dt').length, 1);
  assert.equal(state.persons.size, 14);
});

test('la transmisión reproduce minutos y goles, y cuenta la tanda en un marcador separado', () => {
  const homeId = 'h';
  const awayId = 'a';
  const events = [
    { minute: 6, type: 'yellow', teamId: homeId },
    { minute: 45, type: 'goal', teamId: homeId },
    { minute: 62, type: 'penaltyMiss', teamId: awayId },
    { minute: 88, type: 'penaltyGoal', teamId: awayId },
    { minute: 120, type: 'shootoutGoal', teamId: awayId, kick: 1 },
    { minute: 120, type: 'shootoutMiss', teamId: homeId, kick: 1 },
  ];
  const match = { homeId, awayId, result: { home: 1, away: 1, extraTime: true, pens: { home: 0, away: 1 } },
    report: { minutes: 120, events } };
  const steps = playbackSteps(match);
  assert.deepEqual(steps.filter((step) => step.phase).map((step) => [step.minute, step.phase]),
    [[45, 'Entretiempo'], [90, 'Prórroga'], [120, 'Tanda de penales'], [120, 'Final']]);
  assert.deepEqual(steps.filter((step) => step.goal).map((step) => [step.side, step.scores]), [[0, [1, 0]], [1, [1, 1]]]);
  assert.deepEqual(steps.at(-1).scores, [1, 1]);
  assert.deepEqual(steps.at(-1).penalties, [0, 1]);
  const compact = playbackSteps(match, true);
  assert.ok(!compact.some((step) => step.type === 'yellow'));
  assert.deepEqual(compact.at(-1), steps.at(-1));
});
