import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { seasonStandings } from '../src/core/compQueries.js';
import { economyOf } from '../src/core/economy.js';
import { fansOf } from '../src/core/fans.js';
import { stadiumCapacity } from '../src/core/clubTraits.js';
import { useClubPower, powersLog, CLUB_POWERS, personPowersFor } from '../src/core/powers.js';
import { coachLifeOf } from '../src/core/coachLife.js';

async function world() {
  const { session } = await newSession(); const s = session.state;
  const teams = Array.from({ length: 4 }, (_, i) => fullTeam(s, 'Club ' + i, 500));
  const liga = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const season = startSeason(s, createSeason(s, liga.id, { participantIds: teams.map((t) => t.id) }).id);
  simulateMatchday(s, season.id);
  return { s, teams, season };
}

test('plata: lluvia de dólares y deuda por el monto elegido', async () => {
  const { s, teams: [a] } = await world();
  const before = economyOf(s, a).money;
  useClubPower(s, a.id, 'rain', { amount: 1_000_000 });
  assert.equal(economyOf(s, a).money, before + 1_000_000);
  useClubPower(s, a.id, 'debt', { amount: 5_000_000, reason: 'Juicio laboral' });
  assert.equal(economyOf(s, a).money, before - 4_000_000);
  assert.equal(economyOf(s, a).totals.debts, 5_000_000);
  assert.throws(() => useClubPower(s, a.id, 'debt', { amount: -3 }));
  assert.equal(powersLog(s).length, 2);
  assert.match(powersLog(s)[0].text, /Juicio laboral|juicio laboral/);
  // La noticia no dice que fue un poder.
  const news = s.meta.newsroom.articles.at(-1);
  assert.ok(!/poder|dios/i.test(news.title + news.body));
});

test('mecenas duplica los sponsors mientras dure', async () => {
  const { s, teams: [a, b], season } = await world();
  useClubPower(s, a.id, 'patron', { seasons: 1 });
  assert.equal(a.patron.matches, 38);
  const [sa, sb] = [economyOf(s, a).totals.sponsors, economyOf(s, b).totals.sponsors];
  simulateMatchday(s, season.id);
  const gainA = economyOf(s, a).totals.sponsors - sa, gainB = economyOf(s, b).totals.sponsors - sb;
  assert.ok(gainA > gainB * 1.8, 'el del mecenas cobra casi el doble');
  assert.equal(a.patron.matches, 37);
});

test('AFA: quita de puntos en la tabla y multa', async () => {
  const { s, teams: [a], season } = await world();
  const pts = seasonStandings(s, season).find((r) => r.teamId === a.id).points;
  useClubPower(s, a.id, 'afa', { fine: 100000, points: 6 });
  const row = seasonStandings(s, season).find((r) => r.teamId === a.id);
  assert.equal(row.points, pts - 6); assert.equal(row.penalty, 6);
  assert.throws(() => useClubPower(s, a.id, 'afa', { fine: 0, points: 0 }));
});

test('hinchada, escándalo y estadio', async () => {
  const { s, teams: [a] } = await world();
  const mood = fansOf(a).mood;
  useClubPower(s, a.id, 'party');
  assert.ok(fansOf(a).mood >= Math.min(mood + 30, 79)); // sin un título, la alegría tiene techo (Eufórica)
  useClubPower(s, a.id, 'stadium', { seats: 500 }); // crea el estadio si todavía no tenía
  const cap = stadiumCapacity(s, a);
  useClubPower(s, a.id, 'stadium', { seats: 10000 });
  assert.equal(stadiumCapacity(s, a), cap + 10000);
  useClubPower(s, a.id, 'fire', { pct: 0.5, matches: 3 });
  assert.equal(stadiumCapacity(s, a), Math.round((cap + 10000) * 0.5));
  const before = a.club.president?.name, moodBefore = fansOf(a).mood;
  useClubPower(s, a.id, 'scandal');
  assert.notEqual(a.club.president.name, before);
  assert.ok(fansOf(a).mood <= moodBefore - 30);
});

test('se pueden desactivar', async () => {
  const { s, teams: [a] } = await world();
  s.meta.config.powers = false;
  assert.throws(() => useClubPower(s, a.id, 'party'));
  assert.equal(Object.keys(CLUB_POWERS).length, 8);
});

import { usePersonPower } from '../src/core/powers.js';
import { lifeOf, isInjured, formFactor, injuryRisk, isMufa } from '../src/core/lives.js';
import { activeStintOf } from '../src/core/selectors.js';
import { createPerson } from '../src/core/people.js';

test('jugadores: bendecir, maldecir, rayo, milagro, susurro y deuda', async () => {
  const { s, teams: [a] } = await world();
  const p = [...s.persons.values()].find((x) => x.role === 'delantero' && activeStintOf(s, x.id)?.teamId === a.id);
  const life = lifeOf(s, p);
  const base = formFactor(s, p), risk = injuryRisk(s, p);
  usePersonPower(s, p.id, 'bless', { matches: 4 });
  assert.ok(formFactor(s, p) >= base + 1.2 || formFactor(s, p) === 2.8);
  assert.ok(injuryRisk(s, p) < risk);
  usePersonPower(s, p.id, 'curse', { matches: 4 });
  assert.ok(isMufa(p)); assert.ok(injuryRisk(s, p) > risk * 3);
  usePersonPower(s, p.id, 'bolt', { severity: 'grave' });
  assert.ok(isInjured(p)); assert.equal(life.injury.severity, 'grave');
  usePersonPower(s, p.id, 'miracle', { mode: 'heal' });
  assert.ok(!isInjured(p));
  const age = life.age;
  usePersonPower(s, p.id, 'miracle', { mode: 'young', years: 5 });
  assert.equal(life.age, Math.max(17, age - 5));
  usePersonPower(s, p.id, 'whisper', { mode: 'sad' });
  assert.ok(life.mood < 30);
  usePersonPower(s, p.id, 'pdebt', { amount: 300000 });
  assert.equal(life.debt, 300000);
  usePersonPower(s, p.id, 'whisper', { mode: 'stay' });
  assert.equal(life.request, null); assert.ok(life.cooldown >= 40);
});

test('DT: contrato blindado y silla caliente', async () => {
  const { s, teams: [a, b], season } = await world();
  const dtA = createPerson(s, { name: 'DT A', role: 'dt', teamId: a.id });
  const dtB = createPerson(s, { name: 'DT B', role: 'dt', teamId: b.id });
  usePersonPower(s, dtA.id, 'shield', { matches: 30 });
  assert.equal(activeStintOf(s, dtA.id).contract.shield, 30);
  usePersonPower(s, dtB.id, 'hotSeat');
  const c = activeStintOf(s, dtB.id).contract;
  assert.equal(c.hotSeat, true);
  assert.throws(() => usePersonPower(s, dtA.id, 'bless'), 'los DT no se bendicen');
  // El blindado no se va; el de la silla caliente cae enseguida si no gana.
  for (let k = 0; k < 4 && season.status === 'active'; k++) simulateMatchday(s, season.id);
  assert.ok(activeStintOf(s, dtA.id));
  assert.equal(c.goals[season.id], 1, 'le exigen salir campeón');
});

test('prodigio: acierta el planteo cerca del 80 % y se puede sacar', async () => {
  const { prodigyStyle, PRODIGY_HIT } = await import('../src/core/coachStyle.js');
  const state = { meta: { seed: 'x' } };
  const person = { id: 'p1', coachLife: { prodigy: true } };
  const beats = { def: 'off', bal: 'def', off: 'bal' };
  let hit = 0;
  for (let i = 0; i < 1000; i++) {
    const rival = ['def', 'bal', 'off'][i % 3];
    const s = prodigyStyle(state, { id: 'm' + i }, person, rival);
    if (s && beats[s] === rival) hit++;
  }
  assert.ok(Math.abs(hit / 1000 - PRODIGY_HIT) < 0.05, `aciertos ${hit}`);
});

test('prodigio en un partido real: se activa, juega y se saca', async () => {
  const { s, teams: [a, b], season } = await world();
  const dtA = createPerson(s, { name: 'DT A', role: 'dt', teamId: a.id });
  createPerson(s, { name: 'DT B', role: 'dt', teamId: b.id });
  usePersonPower(s, dtA.id, 'prodigy');
  assert.equal(s.persons.get(dtA.id).coachLife.prodigy, true);
  for (let k = 0; k < 3 && season.status === 'active'; k++) simulateMatchday(s, season.id);
  usePersonPower(s, dtA.id, 'prodigy');
  assert.equal(s.persons.get(dtA.id).coachLife.prodigy, undefined);
});

test('Rejuvenecer: un jugador y un DT vuelven a la edad elegida, nunca menos de 20', async () => {
  const { session } = await newSession();
  const s = session.state;
  const team = fullTeam(s, 'Club Viejo', 500, 5);
  const player = s.persons.get([...s.stints.values()].find((st) => st.teamId === team.id).personId);
  lifeOf(s, player).age = 38;
  lifeOf(s, player).retirePending = true;
  assert.ok(personPowersFor(s, player).rejuvenate, 'el jugador lo tiene');
  usePersonPower(s, player.id, 'rejuvenate', { age: 20 });
  assert.equal(lifeOf(s, player).age, 20);
  assert.equal(lifeOf(s, player).retirePending, undefined, 'ya no piensa en retirarse');
  assert.equal(personPowersFor(s, player).rejuvenate, undefined, 'a los 20 ya no se puede');

  const coach = createPerson(s, { name: 'DT Abuelo', role: 'dt', teamId: team.id });
  coachLifeOf(s, coach).age = 70;
  usePersonPower(s, coach.id, 'rejuvenate', { age: 5 });
  assert.equal(coachLifeOf(s, coach).age, 20, 'el piso es 20');
  coachLifeOf(s, coach).age = 50;
  usePersonPower(s, coach.id, 'rejuvenate', { age: 35 });
  assert.equal(coachLifeOf(s, coach).age, 35);
  assert.equal(s.meta.powers[0].label, 'Rejuvenecer');
});

test('Rejuvenecer saca del retiro: el jugador vuelve libre y el DT vuelve disponible', async () => {
  const { retireNow } = await import('../src/core/lives.js');
  const { session } = await newSession();
  const s = session.state;
  const team = fullTeam(s, 'Club Retiro', 500, 6);
  const player = s.persons.get([...s.stints.values()].find((st) => st.teamId === team.id).personId);
  lifeOf(s, player).age = 41;
  retireNow(s, player, lifeOf(s, player));
  assert.equal(player.retired, true);
  assert.ok(personPowersFor(s, player).rejuvenate, 'un retirado puede rejuvenecer');
  const used = usePersonPower(s, player.id, 'rejuvenate', { age: 22 });
  assert.notEqual(player.retired, true, 'volvió');
  assert.equal(lifeOf(s, player).age, 22);
  assert.equal(activeStintOf(s, player.id), null, 'queda libre, sin club');
  assert.match(used.text, /retiro/);

  const coach = createPerson(s, { name: 'DT Jubilado', role: 'dt' });
  coachLifeOf(s, coach).age = 75;
  coach.retired = true;
  usePersonPower(s, coach.id, 'rejuvenate', { age: 40 });
  assert.notEqual(coach.retired, true);
  assert.equal(coachLifeOf(s, coach).age, 40);
});
