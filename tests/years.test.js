import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { yearOf, setSeasonYear, migrateYears } from '../src/core/years.js';

test('las ediciones van a la par del calendario del universo', async () => {
  const { session } = await newSession(); const s = session.state;
  const teams = Array.from({ length: 4 }, (_, i) => fullTeam(s, 'Club ' + i));
  const ids = teams.map((t) => t.id);
  const liga = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 1 } });
  const play = (comp) => { const season = startSeason(s, createSeason(s, comp.id, { participantIds: ids }).id); while (season.status === 'active') simulateMatchday(s, season.id); return season; };
  for (let k = 0; k < 6; k++) assert.equal(yearOf(play(liga)), k + 1);
  // Año 7: se crea la liga y, con la liga en preparación, una copa nueva. Su Temporada 1 es del Año 7.
  const l7 = createSeason(s, liga.id, { participantIds: ids });
  const copa = createCompetition(s, { name: 'Copa', kind: 'knockout' });
  const c1 = createSeason(s, copa.id, { participantIds: ids });
  assert.equal(c1.label, 'Temporada 1');
  assert.equal(yearOf(l7), 7); assert.equal(yearOf(c1), 7);
  setSeasonYear(s, c1.id, 8);
  assert.equal(yearOf(c1), 8);
  assert.throws(() => setSeasonYear(s, c1.id, 0));
  // Universos viejos: se recalculan en el orden en que se crearon.
  for (const x of s.seasons.values()) delete x.year;
  assert.equal(migrateYears(s), true);
  assert.deepEqual([...s.seasons.values()].map(yearOf).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 7]);
  assert.equal(migrateYears(s), false);
});

test('si renombraste la temporada 1 como "Temporada 2", la nueva no choca', async () => {
  const { renameSeason } = await import('../src/core/seasons.js');
  const { session } = await newSession(); const s = session.state;
  const ids = Array.from({ length: 4 }, (_, i) => fullTeam(s, 'Club ' + i).id);
  const liga = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 1 } });
  const t1 = createSeason(s, liga.id, { participantIds: ids });
  renameSeason(s, t1.id, 'Temporada 2');
  startSeason(s, t1.id); while (t1.status === 'active') simulateMatchday(s, t1.id);
  const t2 = createSeason(s, liga.id, { participantIds: ids });
  assert.equal(t2.label, 'Temporada 3');
  assert.throws(() => { startSeason(s, t2.id); while (t2.status === 'active') simulateMatchday(s, t2.id); createSeason(s, liga.id, { label: 'temporada 2' }); }, /Ya existe/);
});
