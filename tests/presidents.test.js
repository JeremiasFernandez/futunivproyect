import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, fullTeam, throwsDomain } from './helpers.js';
import { createCompetition } from '../src/core/competitions.js';
import { createSeason, startSeason } from '../src/core/seasons.js';
import { simulateMatchday } from '../src/core/simulation.js';
import { clubSummary } from '../src/core/clubLife.js';
import { IDEALS, PRESIDENT_TRAITS, presidentStyle, currentPresident, LEGACY_STYLES } from '../src/core/clubTraits.js';
import { traitCatalog, isUnlocked, scratchablePresidentTraits, scratchPresidentTrait, presidentGiftProblem, giftPresidentTrait, removePresidentTrait } from '../src/core/traitDeck.js';
import { activeStintOf, freeAgents } from '../src/core/selectors.js';
import { incumbentShare, votes, runElection, ensurePresidentPeople, corruptTheft, mandateGrade, winOdds, HINCHA_WIN, CORRUPT_REELECT } from '../src/core/presidents.js';
import { economyOf } from '../src/core/economy.js';
import { createRng } from '../src/core/prng.js';

async function world(n = 4, config = {}) {
  const { session, library, entry } = await newSession();
  const s = session.state;
  s.meta.seed = 'presidentes';
  Object.assign(s.meta.config, { departures: 'off', injuries: false }, config);
  const teams = Array.from({ length: n }, (_, i) => fullTeam(s, 'Club ' + i, 450 + i * 40, 8));
  const comp = createCompetition(s, { name: 'Liga', kind: 'league', config: { legs: 2 } });
  const play = () => {
    const season = startSeason(s, createSeason(s, comp.id, { participantIds: teams.map((t) => t.id) }).id);
    while (season.status === 'active') simulateMatchday(s, season.id);
    return season;
  };
  return { s, session, library, entry, teams, comp, play };
}

// Una elección forzada: el presidente de turno se arma de cero en cada intento.
function trial(s, team, i, ideal, traits) {
  const club = team.club;
  team.fans.mood = 0; // hinchada neutral: el oficialismo arranca parejo con la oposición
  club.leagues = 100 + i * 4;
  club.president = { personId: null, name: 'Don Pepe', ideal, traits: [...traits], since: club.leagues - 4, from: club.leagues - 4, titles: club.lastTitles ?? 0, terms: 1 };
  return runElection(s, team, club, { titles: club.lastTitles ?? 0, econIdx: null, crisis: false, seq: i, quiet: { minor: true }, log: () => {} });
}

test('Cada elección tiene 3 candidatos y oficialismo y oposición nunca comparten ideal', async () => {
  const { s, teams, play } = await world();
  play();
  const team = s.teams.get(teams[0].id);
  const ideals = Object.keys(IDEALS);
  const winners = { oficialismo: 0, oposicion: 0, tercera: 0 };
  for (let i = 0; i < 300; i++) {
    const r = trial(s, team, i, ideals[i % 3], []);
    assert.equal(r.candidates.length, 3);
    assert.deepEqual(r.candidates.map((c) => c.side), ['oficialismo', 'oposicion', 'tercera']);
    assert.notEqual(r.candidates[0].ideal, r.candidates[1].ideal);
    assert.ok(Math.abs(r.candidates.reduce((sum, c) => sum + c.votes, 0) - 1) < 1e-9);
    const top = r.candidates.reduce((a, b) => (b.votes > a.votes ? b : a));
    assert.equal(top.side, team.club.lastElection.winner, 'el ganador es el más votado');
    winners[team.club.lastElection.winner]++;
  }
  const past = team.club.presidents;
  assert.ok(past.length === 10 && past.every((p) => p.reason === 'elecciones' && p.name === 'Don Pepe' && typeof p.grade === 'number'), 'los que pierden pasan al historial (10 como máximo)');
  assert.ok(winners.tercera > 0 && winners.tercera < 300 * 0.15, `la tercera gana poco (${winners.tercera})`);
  assert.ok(winners.oficialismo > winners.tercera && winners.oposicion > winners.tercera, JSON.stringify(winners));
});

test('Las elecciones se dan solas cada 4 temporadas y quedan en el historial', async () => {
  const { s, teams, play } = await world();
  for (let i = 0; i < 9; i++) play();
  for (const t of teams) {
    const club = s.teams.get(t.id).club;
    assert.ok(club.log.some((l) => l.kind === 'election'));
    assert.equal(club.lastElection.candidates.length, 3);
    assert.ok(IDEALS[club.president.ideal]);
  }
});

test('El hincha del club casi siempre gana; el corrupto casi nunca es reelecto', async () => {
  const { s, teams, play } = await world();
  play();
  const team = s.teams.get(teams[1].id);
  let hincha = 0, corrupt = 0;
  for (let i = 0; i < 300; i++) if (trial(s, team, i, 'equilibrado', ['hincha']).reelected) hincha++;
  for (let i = 0; i < 300; i++) if (trial(s, team, 1000 + i, 'equilibrado', ['corrupto']).reelected) corrupt++;
  assert.ok(hincha >= 300 * 0.7, `hincha reelecto ${hincha}/300`);
  assert.ok(corrupt <= 300 * 0.1, `corrupto reelecto ${corrupt}/300`);
  const odds = winOdds([{ traits: [], incumbent: true }, { traits: ['hincha'] }, { traits: [] }], 0.5, false);
  assert.ok(Math.abs(odds[1] - HINCHA_WIN) < 1e-9 && Math.abs(odds.reduce((a, b) => a + b) - 1) < 1e-9);
  assert.ok(winOdds([{ traits: ['corrupto'], incumbent: true }, { traits: [] }, { traits: [] }], 0.95, false)[0] <= CORRUPT_REELECT + 1e-9);
});

test('El corrupto se lleva plata de la caja cada temporada', async () => {
  const { s, teams, play } = await world();
  play();
  const team = s.teams.get(teams[2].id);
  const before = economyOf(s, team).money;
  team.club.president.traits = ['corrupto'];
  team.club.president.stolen = 0; // pudo haber nacido corrupto y ya haber robado
  const stolen = corruptTheft(s, team, team.club, s.meta.seq);
  assert.ok(stolen > 0);
  assert.equal(economyOf(s, team).money, before - stolen);
  assert.equal(team.club.president.stolen, stolen);
  assert.ok(team.economy.notes.some((n) => n.text === 'Gastos sin justificar'));
  play();
  assert.ok(team.club.president.stolen > stolen || (team.club.presidents ?? []).some((p) => p.stolen > 0), 'sigue robando al cerrar la liga');
  // Sin economía no roba.
  s.meta.config.economy = false;
  assert.equal(corruptTheft(s, team, team.club, s.meta.seq), 0);
});

test('Nota de mandato: mitad deportiva y mitad económica; sin economía, solo deportiva', async () => {
  const { s, teams, play } = await world();
  play();
  const team = s.teams.get(teams[3].id);
  const pres = team.club.president;
  team.fans.mood = 0; // nivel neutral (3)
  pres.start = { titles: team.club.lastTitles - 1, fanIdx: 3, ecoIdx: 2, ups: 0, downs: 0 };
  team.economy.money = 1e12; // millonario → 100, +10 por mejorar = 100 (tope)
  pres.traits = [];
  const g = mandateGrade(s, team);
  assert.equal(g.titles, 1);
  assert.equal(g.sport, 70, '50 + 20 por un título + 0 de hinchada');
  assert.equal(g.eco, 100);
  assert.equal(g.grade, 85);
  assert.equal(g.band.label, 'Histórico');
  pres.traits = ['corrupto'];
  team.economy.money = -1e12; // inhibido: 0 − 10 − 15 → 0
  assert.equal(mandateGrade(s, team).eco, 0);
  assert.equal(mandateGrade(s, team).grade, 35);
  assert.equal(mandateGrade(s, team).band.label, 'Flojo');
  s.meta.config.economy = false;
  const only = mandateGrade(s, team);
  assert.equal(only.eco, null);
  assert.equal(only.grade, 70);
  assert.equal(clubSummary(s, team).grade.grade, 70);
});

test('Universos viejos: los estilos pasan a ideales sin perder historia', async () => {
  const { s, teams, play } = await world();
  play();
  const map = { populista: 'resultadista', derrochon: 'resultadista', ahorrativo: 'economico', empresario: 'equilibrado', hincha: 'equilibrado' };
  assert.deepEqual(Object.fromEntries(Object.entries(LEGACY_STYLES).map(([k, v]) => [k, v.ideal])), map);
  const old = Object.keys(map);
  teams.forEach((t, i) => {
    const team = s.teams.get(t.id);
    team.club.president = { personId: null, name: 'Viejo ' + i, style: old[i], since: 0, titles: 0 };
  });
  const viejo = s.teams.get(teams[3].id);
  viejo.club.president.style = 'hincha';
  // Se lee bien sin escribir nada.
  assert.equal(currentPresident(viejo).ideal, 'equilibrado');
  assert.deepEqual(currentPresident(viejo).traits, ['hincha']);
  assert.equal(viejo.club.president.style, 'hincha', 'leer no modifica');
  assert.equal(presidentStyle(viejo).approval, 15);
  const logBefore = viejo.club.log.length;
  play();
  for (const [i, t] of teams.entries()) {
    const pres = s.teams.get(t.id).club.president;
    assert.ok(!pres.style && IDEALS[pres.ideal]);
    if (pres.name === 'Viejo ' + i) assert.equal(pres.ideal, map[i === 3 ? 'hincha' : old[i]]);
  }
  assert.ok(s.teams.get(viejo.id).club.log.length >= logBefore);
});

test('Presidente, historial y elecciones sobreviven a guardar, exportar e importar', async () => {
  const { s, session, library, entry, teams, play } = await world();
  for (let i = 0; i < 5; i++) play();
  const id = teams[0].id;
  const team = s.teams.get(id);
  team.club.president.traits = ['mediatico', 'corrupto'];
  team.club.presidents = [{ name: 'Ex', personId: 'p_ex', ideal: 'economico', traits: ['hincha'], from: 0, to: 4, grade: 61, titles: 1 }, ...(team.club.presidents ?? [])];
  s.put('teams', team);
  const want = JSON.parse(JSON.stringify(team.club));
  await session.close();
  const again = await library.open(entry.id);
  assert.deepEqual(again.state.teams.get(id).club, want);
  const file = await library.exportGame(entry.id);
  const copy = await library.open((await library.importGame(JSON.parse(JSON.stringify(file)), 'Copia')).id);
  const club = copy.state.teams.get(id).club;
  assert.deepEqual(club.president, want.president);
  assert.deepEqual(club.presidents, want.presidents);
  assert.deepEqual(club.lastElection, want.lastElection);
});

test('Rasgos de presidente en la cuadrilla: se rascan en el club, se regalan y se sacan', async () => {
  const { s, teams, play } = await world();
  play();
  const team = s.teams.get(teams[0].id);
  const other = s.teams.get(teams[1].id);
  team.club.president.traits = ['hincha'];
  other.club.president.traits = [];
  const catalog = traitCatalog();
  assert.ok(Object.keys(PRESIDENT_TRAITS).every((k) => catalog[k]?.president && !catalog[k].player && !catalog[k].coach));
  assert.deepEqual(scratchablePresidentTraits(s, team), ['hincha']);
  assert.match(presidentGiftProblem(s, other, 'hincha'), /bloqueado/);
  scratchPresidentTrait(s, team.id, 'hincha');
  assert.ok(isUnlocked(s, 'hincha'));
  assert.deepEqual(scratchablePresidentTraits(s, team), []);
  giftPresidentTrait(s, other.id, 'hincha');
  assert.deepEqual(other.club.president.traits, ['hincha']);
  assert.deepEqual(other.club.president.gifted, ['hincha']);
  assert.equal(presidentStyle(other).approval, IDEALS[other.club.president.ideal].approval + 15, 'el regalado funciona igual');
  assert.deepEqual(scratchablePresidentTraits(s, other), [], 'un regalado no se rasca');
  throwsDomain(() => removePresidentTrait(s, team.id, 'hincha'), 'NOT_GIFTED');
  removePresidentTrait(s, other.id, 'hincha');
  assert.deepEqual(other.club.president.traits, []);
  assert.equal(other.club.president.gifted, undefined);
  assert.ok(s.meta.powers.some((p) => p.power === 'gift' && p.target.type === 'team'));
  s.meta.config.powers = false;
  throwsDomain(() => giftPresidentTrait(s, other.id, 'hincha'), 'POWERS_OFF');
});

test('Todo presidente tiene perfil; el que pierde queda como ex presidente y no como agente libre', async () => {
  const { s, teams, play } = await world();
  play();
  for (const t of teams) {
    const pres = s.teams.get(t.id).club.president;
    const person = s.persons.get(pres.personId);
    assert.ok(person && person.role === 'presidente' && person.name === pres.name);
    assert.equal(activeStintOf(s, person.id)?.teamId, t.id);
  }
  const team = s.teams.get(teams[0].id);
  let lost = null;
  for (let i = 0; i < 40 && !lost; i++) {
    const before = team.club.president;
    const r = runElection(s, team, team.club, { titles: 0, econIdx: null, crisis: false, seq: i, quiet: { minor: true }, log: () => {}, ...(team.club.leagues = 200 + i * 4, before.since = team.club.leagues - 4, {}) });
    if (r && !r.reelected) lost = before.personId;
  }
  assert.ok(lost, 'en 40 elecciones alguna vez pierde');
  const ex = s.persons.get(lost);
  assert.ok(ex.retired && !activeStintOf(s, ex.id));
  assert.ok(!freeAgents(s).some((p) => p.id === ex.id));
  assert.equal(team.club.presidents[0].personId, ex.id);
  assert.ok(s.persons.get(team.club.president.personId));
});

test('Universos de antes: los presidentes que eran solo un nombre pasan a tener perfil', async () => {
  const { s, teams, play } = await world();
  play();
  const team = s.teams.get(teams[1].id);
  team.club.president.personId = null;
  team.club.president.name = 'Viejo Nombre';
  team.club.presidents = [{ name: 'Más Viejo', personId: null, ideal: 'economico', traits: [], from: 0, to: 4, grade: 40 }];
  assert.equal(ensurePresidentPeople(s), 2);
  const now = s.persons.get(team.club.president.personId);
  assert.equal(now.name, 'Viejo Nombre');
  assert.equal(activeStintOf(s, now.id)?.teamId, team.id);
  const old = s.persons.get(team.club.presidents[0].personId);
  assert.ok(old.name === 'Más Viejo' && old.retired && old.role === 'presidente');
  assert.equal(ensurePresidentPeople(s), 0, 'no repite');
});

test('Votos: oficialismo y oposición se reparten casi todo y la tercera fuerza siempre queda tercera', async () => {
  const { s, teams, play } = await world();
  play();
  const team = s.teams.get(teams[0].id);
  const ideals = Object.keys(IDEALS);
  for (let i = 0; i < 400; i++) {
    const r = trial(s, team, 3000 + i, ideals[i % 3], []);
    const [off, opp, third] = r.candidates.map((c) => c.votes);
    const won = team.club.lastElection.winner;
    if (won === 'tercera') assert.ok(third > off && third > opp, 'batacazo: la tercera queda primera');
    else assert.ok(third < off && third < opp, `la tercera queda última (${[off, opp, third].map((v) => v.toFixed(2))})`);
  }
  // Con chances parejas, la elección es peleada; con un favorito claro, gana lejos.
  const close = votes(createRng('a'), [0.47, 0.47, 0.06], 0);
  assert.ok(Math.abs(close[0] - close[1]) < 0.1);
  const clear = votes(createRng('b'), [0.85, 0.09, 0.06], 0);
  assert.ok(clear[0] - clear[1] > 0.4);
});

test('Mandato bueno: gana el oficialismo; malo: la oposición; parejo: elección peleada', async () => {
  assert.equal(incumbentShare(50), 0.5);
  assert.ok(incumbentShare(85) > 0.85 && incumbentShare(15) < 0.15);
  const { s, teams, play } = await world();
  play();
  const team = s.teams.get(teams[0].id);
  const count = (grade) => {
    let off = 0;
    for (let i = 0; i < 300; i++) {
      team.fans.mood = 0;
      team.club.leagues = 5000 + i * 4;
      team.club.president = { personId: null, name: 'Don Pepe', ideal: 'equilibrado', traits: [], since: team.club.leagues - 4, from: team.club.leagues - 4, titles: 0, terms: 1,
        start: { titles: team.club.lastTitles ?? 0, fanIdx: 3, ecoIdx: null, ups: 0, downs: 0 } };
      s.meta.config.economy = false; // la nota queda solo deportiva: la manejamos con la hinchada
      team.fans.mood = grade;
      if (runElection(s, team, team.club, { titles: team.club.lastTitles ?? 0, crisis: false, seq: i, quiet: { minor: true }, log: () => {} }).reelected) off++;
    }
    return off / 300;
  };
  const good = count(100), bad = count(-100), even = count(0);
  assert.ok(good > 0.68, `bueno: ${good}`);
  assert.ok(bad < 0.32, `malo: ${bad}`);
  assert.ok(even > 0.3 && even < 0.65, `parejo: ${even}`);
});
