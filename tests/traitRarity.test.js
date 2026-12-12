import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createPerson } from '../src/core/people.js';
import { lifeOf, TRAITS, TRAIT_CLASHES, formFactor, injuryRisk, cardFactor, retireAge, fieldAge } from '../src/core/lives.js';
import { COACH_TRAITS } from '../src/core/coachLife.js';
import { PRESIDENT_TRAITS } from '../src/core/clubTraits.js';
import { rollSpecial, TIERS, tierOf, CHOSEN, withSpecial } from '../src/core/traitRarity.js';
import { ensureRarity } from '../src/core/rarityMigration.js';
import { giftTrait, giftProblem } from '../src/core/traitDeck.js';

test('rareza: la chance es por persona y respeta las proporciones (raro > extraordinario > legendario > mítico)', () => {
  const count = { raro: 0, extraordinario: 0, legendario: 0, mitico: 0 };
  const N = 60_000;
  for (let i = 0; i < N; i++) {
    const key = rollSpecial(`semilla|p${i}`, TRAITS, { canChosen: true });
    if (key) count[tierOf(TRAITS[key])]++;
  }
  const near = (tier, tol) => Math.abs(count[tier] / N - TIERS[tier].odds) < tol;
  assert.ok(near('raro', 0.004), `raros: ${count.raro}`);
  assert.ok(near('extraordinario', 0.003), `extraordinarios: ${count.extraordinario}`);
  assert.ok(near('legendario', 0.002), `legendarios: ${count.legendario}`);
  assert.ok(near('mitico', 0.0008), `míticos: ${count.mitico}`);
  // Reproducible.
  assert.equal(rollSpecial('semilla|p7', TRAITS), rollSpecial('semilla|p7', TRAITS));
});

test('rareza: sin chance de elegido (o en DT y presidentes) el mítico baja a legendario', () => {
  for (let i = 0; i < 20_000; i++) {
    const p = rollSpecial(`x|${i}`, TRAITS, { canChosen: false });
    assert.notEqual(p, CHOSEN);
    for (const defs of [COACH_TRAITS, PRESIDENT_TRAITS]) {
      const k = rollSpecial(`x|${i}`, defs);
      if (k) assert.ok(defs[k].tier && defs[k].tier !== 'mitico');
    }
  }
});

test('rareza: cada familia tiene especiales de cada nivel y solo los jugadores tienen al elegido', () => {
  const tiers = (defs) => new Set(Object.values(defs).map((d) => tierOf(d)));
  for (const t of ['normal', 'raro', 'extraordinario', 'legendario']) {
    assert.ok(tiers(TRAITS).has(t) && tiers(COACH_TRAITS).has(t) && tiers(PRESIDENT_TRAITS).has(t), t);
  }
  assert.equal(TRAITS[CHOSEN].tier, 'mitico');
  assert.equal(Object.values(TRAITS).filter((d) => d.tier === 'mitico').length, 1);
  // El especial reemplaza al normal que choca con él.
  assert.deepEqual(withSpecial(['cristal', 'leal'], 'inoxidable', TRAIT_CLASHES), ['leal', 'inoxidable']);
});

test('rareza: los universos viejos tiran una sola vez al abrirse', async () => {
  const { session } = await newSession('Rarezas', { rarity: true }); const s = session.state;
  fullTeam(s, 'Club', 500, 5);
  for (const p of s.persons.values()) { if (p.life) delete p.life.sr; }
  delete s.meta.rarity;
  assert.equal(ensureRarity(s), true);
  assert.ok([...s.persons.values()].filter((p) => p.life).every((p) => p.life.sr === 1));
  assert.equal(ensureRarity(s), false);
});

test('rasgos especiales: efectos en lesiones, tarjetas, edad y forma', async () => {
  const { session } = await newSession('Rarezas', { rarity: true }); const s = session.state;
  const p = createPerson(s, { name: 'Prueba', role: 'delantero' });
  const life = lifeOf(s, p);
  life.traits = []; life.mood = 55; life.age = 36;
  const base = injuryRisk(s, p);
  life.traits = ['inoxidable']; assert.equal(injuryRisk(s, p), 0);
  life.traits = ['cristal']; assert.ok(Math.abs(injuryRisk(s, p) - base * 2) < 1e-12);
  life.traits = ['caballero']; assert.ok(cardFactor(p) < 1);
  life.traits = ['inoxidable']; assert.equal(retireAge(life), 32);
  life.traits = ['anejo']; assert.equal(fieldAge(life), 34);
  life.traits = []; const plain = formFactor(s, p);
  life.traits = ['elegido']; assert.ok(formFactor(s, p) > plain + 1.5);
  life.traits = ['mago']; assert.ok(formFactor(s, p, { big: true }) > formFactor(s, p) + 1);
  life.traits = ['localista']; assert.ok(formFactor(s, p, { home: true }) > formFactor(s, p, { home: false }));
});

test('el elegido es uno solo: no se le puede regalar a otro si ya hay uno vivo', async () => {
  const { session } = await newSession('Rarezas', { rarity: true }); const s = session.state;
  s.meta.config.powers = true;
  const [a, b] = [createPerson(s, { name: 'Uno', role: 'delantero' }), createPerson(s, { name: 'Dos', role: 'delantero' })];
  lifeOf(s, a); lifeOf(s, b);
  s.meta.traitDeck = { unlocked: { [CHOSEN]: { seq: 0 } }, count: 1 };
  delete s.meta.elegidoId;
  for (const p of s.persons.values()) if (p.life) p.life.traits = [];
  assert.equal(giftProblem(s, a, CHOSEN), null);
  giftTrait(s, a.id, CHOSEN);
  assert.match(giftProblem(s, b, CHOSEN), /Ya hay un elegido/);
  a.retired = true;
  assert.equal(giftProblem(s, b, CHOSEN), null);
});
