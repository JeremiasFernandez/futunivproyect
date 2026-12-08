import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { updateTeam } from '../src/core/teams.js';
import { createPerson } from '../src/core/people.js';
import { canUseSuperAyudin, aidWeight } from '../src/core/ayudin.js';
import { lifeOf, TRAITS } from '../src/core/lives.js';
import { coachLifeOf, COACH_TRAITS } from '../src/core/coachLife.js';
import { powersLog } from '../src/core/powers.js';
import {
  traitCatalog, deckOf, isUnlocked, scratchableTraits, scratchTrait, giftTrait, removeGiftedTrait, giftProblem,
  birthTraitsOf, giftedTraitsOf, personLife, GIFT_SLOTS,
} from '../src/core/traitDeck.js';

const players = (s) => [...s.persons.values()].filter((p) => p.role !== 'dt');

// Busca un rasgo que tenga alguien y que se le pueda regalar a otro.
function findGift(s) {
  for (const from of players(s)) {
    for (const key of birthTraitsOf(lifeOf(s, from))) {
      const saved = s.meta.traitDeck;
      s.meta.traitDeck = { unlocked: { [key]: { seq: 0 } }, count: 1 };
      const to = players(s).find((p) => p.id !== from.id && !giftProblem(s, p, key));
      s.meta.traitDeck = saved;
      if (saved === undefined) delete s.meta.traitDeck;
      if (to) return { from, to, key };
    }
  }
  throw new Error('No se encontró un rasgo para regalar');
}

async function world() {
  const { session, library, entry } = await newSession();
  const s = session.state;
  const teams = Array.from({ length: 4 }, (_, i) => fullTeam(s, 'Club ' + i, 500, 5));
  return { session, library, entry, s, teams };
}

test('catálogo: todos los rasgos arrancan bloqueados y los compartidos son una sola figurita', async () => {
  const { s } = await world();
  const catalog = traitCatalog();
  assert.equal(Object.keys(TRAITS).length, 14);
  for (const k of Object.keys(TRAITS)) assert.ok(catalog[k].player);
  for (const k of Object.keys(COACH_TRAITS)) assert.ok(catalog[k].coach);
  assert.ok(catalog.leal.player && catalog.leal.coach);
  assert.deepEqual(deckOf(s).unlocked, {});
  assert.ok(Object.keys(catalog).every((k) => !isUnlocked(s, k)));
});

test('rascar desbloquea el rasgo y lo saca de las rascas pendientes', async () => {
  const { s } = await world();
  const p = players(s)[0];
  const [key] = scratchableTraits(s, p);
  assert.ok(key, 'tiene al menos un rasgo para rascar');
  const traitsBefore = [...lifeOf(s, p).traits];
  const r = scratchTrait(s, p.id, key);
  assert.equal(r.already, false);
  assert.ok(isUnlocked(s, key));
  assert.equal(deckOf(s).unlocked[key].personId, p.id);
  assert.ok(!scratchableTraits(s, p).includes(key));
  assert.deepEqual(lifeOf(s, p).traits, traitsBefore, 'rascar no cambia a la persona');
  assert.equal(scratchTrait(s, p.id, key).already, true);
  assert.equal(deckOf(s).count, 1);
  const missing = Object.keys(TRAITS).find((k) => !lifeOf(s, p).traits.includes(k));
  throwsDomain(() => scratchTrait(s, p.id, missing), 'NO_TRAIT');
});

test('regalar un rasgo: necesita desbloquearlo, se marca como regalado y tiene tope', async () => {
  const { s } = await world();
  const { from, to, key } = findGift(s);
  throwsDomain(() => giftTrait(s, to.id, key), 'BAD_GIFT'); // bloqueado
  scratchTrait(s, from.id, key);
  giftTrait(s, to.id, key);
  const life = lifeOf(s, to);
  assert.ok(life.traits.includes(key), 'el rasgo regalado actúa como uno de nacimiento');
  assert.deepEqual(giftedTraitsOf(life), [key]);
  assert.ok(!birthTraitsOf(life).includes(key));
  assert.equal(powersLog(s)[0].power, 'gift');
  throwsDomain(() => giftTrait(s, to.id, key), 'BAD_GIFT'); // ya lo tiene

  // Tope de regalados por persona.
  for (const p of players(s)) for (const k of birthTraitsOf(lifeOf(s, p))) scratchTrait(s, p.id, k);
  for (const k of Object.keys(TRAITS)) {
    if (giftedTraitsOf(life).length >= GIFT_SLOTS) break;
    if (isUnlocked(s, k) && !giftProblem(s, to, k)) giftTrait(s, to.id, k);
  }
  assert.equal(giftedTraitsOf(life).length, GIFT_SLOTS);
  const extra = Object.keys(TRAITS).find((k) => isUnlocked(s, k) && !life.traits.includes(k));
  if (extra) assert.match(giftProblem(s, to, extra), /regalados|Choca/);

  // Sacar: solo los regalados.
  removeGiftedTrait(s, to.id, key);
  assert.ok(!lifeOf(s, to).traits.includes(key));
  throwsDomain(() => removeGiftedTrait(s, to.id, birthTraitsOf(lifeOf(s, to))[0]), 'NOT_GIFTED');
});

test('no se regalan rasgos que chocan ni de la familia equivocada', async () => {
  const { s, teams } = await world();
  const dt = createPerson(s, { name: 'Profe', role: 'dt', teamId: teams[0].id });
  s.meta.traitDeck = { unlocked: Object.fromEntries(Object.keys(traitCatalog()).map((k) => [k, { seq: 0 }])), count: 30 };
  assert.match(giftProblem(s, dt, 'calenton'), /solo para jugadores/);
  const p = players(s)[0];
  assert.match(giftProblem(s, p, 'copero'), /solo para DT/);
  const life = lifeOf(s, p);
  life.traits = ['leal']; delete life.gifted;
  assert.match(giftProblem(s, p, 'mercenario'), /Choca con Leal/);
  // A un DT se le regala en su perfil de DT.
  const k = Object.keys(COACH_TRAITS).find((x) => !giftProblem(s, dt, x));
  giftTrait(s, dt.id, k);
  assert.ok(coachLifeOf(s, dt).traits.includes(k));
  assert.equal(personLife(s, dt), coachLifeOf(s, dt));
  // Un presidente no tiene rasgos: ni rascas ni regalos.
  const boss = createPerson(s, { name: 'Don Presi', role: 'presidente', teamId: teams[1].id });
  assert.deepEqual(scratchableTraits(s, boss), []);
  assert.match(giftProblem(s, boss, 'leal'), /jugadores y los DT/);
  assert.equal(boss.coachLife, undefined);
});

test('la cuadrilla y los regalados sobreviven a guardar, exportar e importar', async () => {
  const { session, library, entry, s } = await world();
  const { from, to, key } = findGift(s);
  await session.run((st) => scratchTrait(st, from.id, key));
  await session.run((st) => giftTrait(st, to.id, key));
  await session.close();

  const again = await library.open(entry.id);
  assert.ok(isUnlocked(again.state, key));
  assert.deepEqual(giftedTraitsOf(lifeOf(again.state, again.state.persons.get(to.id))), [key]);

  const file = await library.exportGame(entry.id);
  const copy = await library.open((await library.importGame(JSON.parse(JSON.stringify(file)), 'Copia')).id);
  assert.ok(isUnlocked(copy.state, key));
  const life = lifeOf(copy.state, copy.state.persons.get(to.id));
  assert.ok(life.traits.includes(key));
  assert.deepEqual(giftedTraitsOf(life), [key]);
});

test('universo viejo sin cuadrilla: arranca vacía y con todo bloqueado', async () => {
  const { session, library, entry, s } = await world();
  const p = players(s)[0];
  await session.run((st) => { lifeOf(st, p); st.put('persons', p); });
  await session.close();
  const file = await library.exportGame(entry.id);
  delete file.data.meta.traitDeck;
  const old = await library.open((await library.importGame(file, 'Viejo')).id);
  const st = old.state;
  assert.equal(st.meta.traitDeck, undefined);
  assert.deepEqual(deckOf(st), { unlocked: {}, count: 0 });
  const person = st.persons.get(p.id);
  assert.deepEqual(giftedTraitsOf(lifeOf(st, person)), []);
  assert.deepEqual(scratchableTraits(st, person), birthTraitsOf(lifeOf(st, person)));
  await old.run((x) => scratchTrait(x, p.id, scratchableTraits(x, person)[0]));
  assert.equal(deckOf(st).count, 1);
});

test('ayudin: se movió a Poderes sin cambiar su efecto', async () => {
  const { s, teams } = await world();
  const [a] = teams;
  updateTeam(s, a.id, { ayudin: true });
  assert.equal(s.teams.get(a.id).ayudin, true);
  throwsDomain(() => updateTeam(s, a.id, { superAyudin: true }), 'SUPER_AYUDIN_UNAVAILABLE');
  assert.equal(canUseSuperAyudin(s, a.id), false);
  assert.equal(aidWeight({ ayudin: true }), 1);
  assert.equal(aidWeight({ ayudin: false }), 0);
  assert.equal(aidWeight({ ayudin: true, superAyudin: true }), 1.5);
  const liga = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const season = startSeason(s, createSeason(s, liga.id, { participantIds: teams.map((t) => t.id) }).id);
  simulateMatchday(s, season.id);
  const side = [...s.matches.values()].find((m) => m.result && (m.homeId === a.id || m.awayId === a.id))
    .report.sides.find((x) => x.teamId === a.id);
  assert.equal(side.ayudin, true);
  updateTeam(s, a.id, { ayudin: false });
  assert.equal(s.teams.get(a.id).ayudin, false);

  // Los botones ya no están en la ficha del club: están en el modal de Poderes del club.
  const profile = readFileSync(new URL('../src/ui/views/teamProfile.js', import.meta.url), 'utf8');
  const powers = readFileSync(new URL('../src/ui/powersParts.js', import.meta.url), 'utf8');
  assert.ok(!/ayudin/i.test(profile));
  assert.match(powers, /updateTeam\(s, team\.id, \{ ayudin:/);
  assert.match(powers, /canUseSuperAyudin\(/);
});
