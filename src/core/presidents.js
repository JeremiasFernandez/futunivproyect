import { createRng } from './prng.js';
import { fansOf, fanLevelIndex, shiftFans } from './fans.js';
import { publish } from './press.js';
import { createPerson } from './people.js';
import { movePerson } from './transfers.js';
import { youthName } from './decisions.js';
import { economyEnabled, economyOf, economyLevelIndex, squadValue, wageBill, bookClub } from './economy.js';
import { leagueMovements } from './history.js';
import { bondIndex } from './lives.js';
import { membersOf, activeStintOf } from './selectors.js';
import { clubLifeEnabled, IDEALS, PRESIDENT_TRAITS, presidentStyle, presidentTraitsOf, migratePresident, currentPresident } from './clubTraits.js';
import { ELECTION_NEWS, GRADE_BANDS, PRESIDENT_MONEY_TEXTS } from './presidentTexts.js';
import { rollSpecial, withSpecial, rarityOn } from './traitRarity.js';

// ---------- Presidentes: elecciones, robos y nota de mandato ----------
// Cada club tiene un presidente (club.president) con ideal y rasgos. Cada ELECTION_EVERY ligas hay elecciones
// con 3 candidatos: oficialismo (el que está), oposición (siempre con otro ideal) y tercera fuerza (cualquiera).
// Todo usa semillas propias (…|elecciones, …|presidente): no toca el azar de los partidos.
// Ver claude/diseno-clubes-vivos.md.

export const ELECTION_EVERY = 4; // temporadas de liga por mandato
export const THIRD_WIN = 0.06; // la tercera fuerza gana poco…
export const THIRD_WIN_CRISIS = 0.15; // …salvo con el club en crisis
export const HINCHA_WIN = 0.85; // el hincha del club casi siempre gana
export const CORRUPT_REELECT = 0.05; // el corrupto casi nunca es reelecto
export const HINCHA_CORRUPT = 0.3; // si es las dos cosas, la gente duda
export const SCREW_BONUS = 0.15; // el atornillado, si va por la reelección
export const EDGE_ODDS = 1 / 3; // equilibrado que juega al límite
export const THIRD_HINCHA = 0.25; // un hincha de la casa casi nunca va por afuera de los dos grandes
export const TRAIT_ODDS = { corrupto: 0.12, hincha: 0.08, mediatico: 0.1, obras: 0.08, mercader: 0.08, atornillado: 0.08, tacano: 0.07, tuitero: 0.07, barra: 0.07, visionario: 0.07, timbero: 0.06 };
export const TUITERO_SWING = 2.2; // cuánto estira la elección hacia los extremos
export const PRESIDENT_MONEY = { jeque: 0.3, barra: -0.03 }; // por temporada, en partes de la masa salarial
export const MAX_BIRTH_TRAITS = 2;
export const PRESIDENT_HISTORY = 10;
export const THEFT = { wages: 0.08, cash: 0.05 }; // por temporada: parte de la masa salarial + parte de la caja positiva
const IDEAL_IDS = Object.keys(IDEALS);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// ---------- Candidatos ----------
const CLASSIC_PRESIDENT = ['corrupto', 'hincha', 'mediatico', 'obras', 'mercader', 'atornillado'];
function rollTraits(rng, side, classic = false) {
  const out = [];
  for (const [key, odds] of Object.entries(TRAIT_ODDS)) if ((!classic || CLASSIC_PRESIDENT.includes(key)) && rng.next() < odds * (key === 'hincha' && side === 'tercera' ? THIRD_HINCHA : 1) && out.length < MAX_BIRTH_TRAITS) out.push(key);
  return out;
}

// Ídolos retirados del club: de ahí salen los candidatos "hincha del club".
function clubLegends(state, team) {
  const out = [];
  for (const p of state.persons.values()) if (p.retired && !p.archived && bondIndex(p.life?.bonds?.[team.id] ?? 0) >= 6) out.push(p);
  return out.sort((a, b) => (a.id < b.id ? -1 : 1));
}

function candidate(state, team, rng, side, ideal, used) {
  const traits = rollTraits(rng, side, !rarityOn(state));
  let name = null, legendId = null;
  if (traits.includes('hincha')) {
    const legends = clubLegends(state, team).filter((p) => !used.has(p.name));
    if (legends.length) { const p = legends[rng.int(legends.length)]; name = p.name; legendId = p.id; }
  }
  for (let i = 0; !name || (used.has(name) && i < 5); i++) name = youthName(state, rng);
  used.add(name);
  return { side, name, ideal, traits: withSpecial(traits, presidentRoll(state, team, name), []), legendId, edge: ideal === 'equilibrado' && rng.next() < EDGE_ODDS };
}

// Tirada de rareza de un presidente (por club y nombre: reproducible).
const presidentRoll = (state, team, name) => rarityOn(state) && rollSpecial(`${state.meta.seed}|${team.id}|${name}|presidente`, PRESIDENT_TRAITS);
// Universos de antes de las rarezas: el presidente en funciones tira una vez. Devuelve true si hay que guardar el club.
export function rollPresidentRarity(state, team) {
  const pres = team?.club?.president;
  if (!pres || pres.sr) return false;
  pres.traits = withSpecial(pres.traits ?? [], presidentRoll(state, team, pres.name ?? ''), []);
  pres.sr = 1;
  return true;
}

const others = (ideal) => IDEAL_IDS.filter((id) => id !== ideal);

// Parte del oficialismo en la pelea con la oposición (0 a 1), según la nota del mandato:
// 50 (mandato equilibrado) → 50 %: elección peleada. Bueno → gana el oficialismo; malo → la oposición.
// El ideal suma o resta un poco (el resultadista es más popular, el económico menos).
export function incumbentShare(grade, approval = 0) {
  return clamp(0.5 + ((grade - 50) / 30) * 0.45 + approval / 200, 0.05, 0.95);
}

// Probabilidad de ganar de cada candidato [oficialismo, oposición, tercera].
// share: parte del oficialismo frente a la oposición. La tercera fuerza tiene su chance fija y chica.
export function winOdds(cands, share, crisis) {
  const third = crisis ? THIRD_WIN_CRISIS : THIRD_WIN;
  const base = [(1 - third) * share, (1 - third) * (1 - share), third];
  const fixed = cands.map((c, i) => {
    const hincha = c.traits.includes('hincha');
    const corrupt = c.incumbent && c.traits.includes('corrupto'); // al de afuera todavía no lo conocen
    if (i === 2) return hincha ? Math.min(0.2, third * 2) : null; // la tercera sigue siendo tercera
    if (hincha && corrupt) return HINCHA_CORRUPT;
    if (hincha) return Math.max(base[i], HINCHA_WIN);
    if (corrupt) return Math.min(base[i], CORRUPT_REELECT);
    if (c.incumbent && c.traits.includes('atornillado')) return Math.min(0.95, base[i] + SCREW_BONUS);
    return null;
  });
  const fixedSum = fixed.reduce((s, f) => s + (f ?? 0), 0);
  if (fixedSum >= 1) return fixed.map((f) => (f ?? 0) / fixedSum);
  const freeSum = base.reduce((s, b, i) => s + (fixed[i] == null ? b : 0), 0);
  const scale = freeSum > 0 ? (1 - fixedSum) / freeSum : 0;
  return base.map((b, i) => fixed[i] ?? b * scale);
}

// Votos para mostrar [oficialismo, oposición, tercera]. Los grandes se reparten casi todo y la tercera fuerza
// siempre queda tercera, salvo que dé el batacazo (entonces queda primera). Cuanto más parejas las chances, más peleada.
export function votes(rng, odds, winner) {
  const r = () => rng.next();
  if (winner === 2) {
    const third = 0.38 + 0.07 * r();
    const a = (1 - third) * (0.45 + 0.1 * r());
    return [a, 1 - third - a, third];
  }
  const big = odds[0] + odds[1] || 1;
  const fav = Math.max(odds[0], odds[1]) / big; // 0,5 = pareja; 1 = sin dudas
  // Parte del ganador entre los dos grandes: si ganó el favorito, por lo que se esperaba; si dio vuelta los pronósticos, por poco.
  const w = odds[winner] >= odds[1 - winner] ? Math.min(0.9, 0.505 + (fav - 0.5) * 0.7 + 0.04 * r()) : 0.505 + 0.04 * r();
  const loser = 1 - w;
  let third = 0.04 + 0.1 * r();
  const rest = 1 - third;
  third = Math.min(third, rest * loser * 0.8); // nunca por encima del segundo
  const total = third + rest;
  const out = [0, 0, third / total];
  out[winner] = (rest * w) / total;
  out[1 - winner] = (rest * loser) / total;
  return out;
}

// ---------- Mandato ----------
function ecoIndex(state, team) {
  if (!economyEnabled(state)) return null;
  const squad = squadValue(state, team.id);
  return economyLevelIndex(economyOf(state, team, squad).money, squad);
}
function moves(state, team) {
  const all = leagueMovements(state, team.id);
  return { ups: all.filter((m) => m.type === 'Ascenso').length, downs: all.filter((m) => m.type === 'Descenso').length };
}
function snapshot(state, team, titles) {
  return { titles, fanIdx: fanLevelIndex(fansOf(team).mood), ecoIdx: ecoIndex(state, team), ...moves(state, team) };
}

// Todo presidente es una persona del club (con perfil), salvo la leyenda retirada, que ya tiene el suyo.
function install(state, team, club, cand, titles, since = club.leagues) {
  let personId = null;
  if (!cand.legendId) personId = createPerson(state, { name: cand.name, role: 'presidente', teamId: team.id }).id;
  club.president = {
    personId, legendId: cand.legendId ?? null, name: cand.name, ideal: cand.ideal, traits: [...cand.traits], sr: 1,
    ...(cand.edge ? { edge: true } : {}), since, from: since, titles, terms: 1, start: snapshot(state, team, titles),
  };
  return club.president;
}

// Nota de mandato. Ver la tabla en presidentTexts.js (MANDATE_TEXTS.formula).
export function mandateGrade(state, team, pres = currentPresident(team)) {
  if (!pres) return null;
  const club = team.club;
  const titlesNow = club?.lastTitles ?? 0;
  const now = moves(state, team);
  const start = pres.start ?? { titles: pres.titles ?? titlesNow, ecoIdx: null, ...now };
  const titles = Math.max(0, titlesNow - (start.titles ?? 0));
  const fanIdx = fanLevelIndex(fansOf(team).mood);
  const ups = Math.max(0, now.ups - start.ups), downs = Math.max(0, now.downs - start.downs);
  const sport = Math.round(clamp(50 + Math.min(40, titles * 20) + (fanIdx - 3) * 8 - 15 * downs + 10 * ups, 0, 100));
  const ecoIdx = ecoIndex(state, team);
  let eco = null;
  if (ecoIdx != null) {
    const trend = start.ecoIdx == null ? 0 : Math.sign(ecoIdx - start.ecoIdx) * 10;
    eco = Math.round(clamp(ecoIdx * 25 + trend - (presidentTraitsOf(pres).includes('corrupto') ? 15 : 0), 0, 100));
  }
  const grade = eco == null ? sport : Math.round((sport + eco) / 2);
  return {
    seasons: Math.max(0, (club?.leagues ?? 0) - (pres.from ?? pres.since ?? 0)), titles, fanIdx, ups, downs,
    sport, eco, grade, band: GRADE_BANDS.findLast((b) => grade >= b.min), stolen: pres.stolen ?? 0,
  };
}
export const gradeBand = (grade) => GRADE_BANDS.findLast((b) => grade >= b.min);

// Cierra el mandato y lo pasa al historial del club.
function closeMandate(state, team, club, reason, seq) {
  const pres = club.president;
  if (!pres) return;
  const g = mandateGrade(state, team, pres);
  const entry = {
    name: pres.name, personId: pres.personId ?? null, legendId: pres.legendId ?? null, ideal: pres.ideal, traits: presidentTraitsOf(pres),
    from: pres.from ?? pres.since, to: club.leagues, terms: pres.terms ?? 1, titles: g.titles, sport: g.sport, eco: g.eco, grade: g.grade,
    stolen: pres.stolen ?? 0, reason, seq,
  };
  club.presidents = [entry, ...(club.presidents ?? [])].slice(0, PRESIDENT_HISTORY);
}

// El que deja el cargo se va del club y queda como ex presidente (no aparece entre los agentes libres).
function stepDown(state, person) {
  if (!person || person.retired) return;
  if (activeStintOf(state, person.id)) movePerson(state, person.id, null);
  person.retired = true;
  state.put('persons', person);
}

// Universos de antes: los presidentes que eran solo un nombre (el actual y los del historial) pasan a ser personas
// con perfil. El actual entra como miembro del club; los anteriores, como ex presidentes. Devuelve cuántos creó.
export function ensurePresidentPeople(state) {
  if (!clubLifeEnabled(state)) return 0;
  let made = 0;
  for (const team of state.teams.values()) {
    const club = team.club;
    if (!club || team.archived || team.soloPlayerId) continue;
    const pres = club.president;
    if (pres && !pres.personId && !pres.legendId && pres.name) {
      pres.personId = createPerson(state, { name: pres.name, role: 'presidente', teamId: team.id }).id;
      made++;
    }
    for (const p of club.presidents ?? []) {
      if (p.personId || p.legendId || !p.name) continue;
      const person = createPerson(state, { name: p.name, role: 'presidente' });
      person.retired = true;
      state.put('persons', person);
      p.personId = person.id;
      made++;
    }
    if (made) state.put('teams', team);
  }
  return made;
}

// ---------- Puntos de entrada (los llama clubLife) ----------
export const presidentMember = (state, team) => membersOf(state, team.id).find((p) => p.role === 'presidente') ?? null;

// Se asegura de que el club tenga presidente y de que esté en el formato nuevo.
export function ensurePresident(state, team, club, titles) {
  if (club.president) {
    migratePresident(club.president);
    club.president.traits ??= [];
    club.president.from ??= club.president.since ?? club.leagues;
    club.president.start ??= snapshot(state, team, club.president.titles ?? titles);
  }
  const member = presidentMember(state, team);
  if (member && club.president?.personId === member.id) return;
  if (member) {
    // Un presidente cargado a mano: la temporada que terminó ya cuenta como parte del mandato.
    // (legendId le avisa a install que la persona ya existe; después se corrige.)
    const rng = createRng(`${state.meta.seed}|${member.id}|presidente`);
    const pres = install(state, team, club, { name: member.name, ideal: IDEAL_IDS[rng.int(IDEAL_IDS.length)], traits: rollTraits(rng), legendId: member.id }, titles, club.leagues - 1);
    pres.personId = member.id;
    pres.legendId = null;
    return;
  }
  if (!club.president || club.president.personId) {
    const rng = createRng(`${state.meta.seed}|${team.id}|${club.leagues}|presidente`);
    install(state, team, club, candidate(state, team, rng, 'oficialismo', IDEAL_IDS[rng.int(IDEAL_IDS.length)], new Set()), titles, club.leagues - 1);
  }
}

// El corrupto se lleva plata de la caja al cerrar cada temporada. Devuelve cuánto.
export function corruptTheft(state, team, club, seq) {
  const pres = club.president;
  if (!pres || !economyEnabled(state) || !presidentTraitsOf(pres).includes('corrupto')) return 0;
  const squad = squadValue(state, team.id);
  const amount = Math.round(wageBill(squad) * THEFT.wages + Math.max(0, economyOf(state, team, squad).money) * THEFT.cash);
  if (amount <= 0) return 0;
  bookClub(state, team, 'debts', -amount, ELECTION_NEWS.theft, seq);
  pres.stolen = (pres.stolen ?? 0) + amount;
  return amount;
}

// Jeque y Amigo de la barra: plata que entra o sale al cerrar cada temporada. Devuelve el movimiento.
export function presidentMoney(state, team, club, seq) {
  const pres = club.president;
  if (!pres || !economyEnabled(state)) return 0;
  let total = 0;
  for (const [key, share] of Object.entries(PRESIDENT_MONEY)) {
    if (!presidentTraitsOf(pres).includes(key)) continue;
    const amount = Math.round(wageBill(squadValue(state, team.id)) * share);
    if (!amount) continue;
    bookClub(state, team, amount > 0 ? 'events' : 'debts', amount, PRESIDENT_MONEY_TEXTS[key], seq);
    total += amount;
  }
  const traits = presidentTraitsOf(pres);
  const squad = squadValue(state, team.id);
  // Timbero: un negocio por temporada, sale muy bien o muy mal.
  if (traits.includes('timbero')) {
    const win = createRng(`${state.meta.seed}|${team.id}|${seq}|timba`).next() < 0.5;
    const amount = Math.round(wageBill(squad) * (win ? 0.35 : -0.3));
    bookClub(state, team, win ? 'events' : 'debts', amount, win ? PRESIDENT_MONEY_TEXTS.timberoWin : PRESIDENT_MONEY_TEXTS.timberoLoss, seq);
    total += amount;
  }
  // Lavarropas y Mecenas eterno: la caja nunca termina en rojo. El del lavarropas, a veces sale en los diarios.
  const covers = traits.includes('mecenas') ? 'mecenas' : traits.includes('lavarropas') ? 'lavarropas' : null;
  const red = covers ? -economyOf(state, team, squad).money : 0;
  if (covers && red > 0) {
    bookClub(state, team, 'events', red, PRESIDENT_MONEY_TEXTS[covers], seq);
    total += red;
    if (covers === 'lavarropas' && createRng(`${state.meta.seed}|${team.id}|${seq}|lavado`).next() < 0.5) {
      shiftFans(state, team, -4, seq, 'Escándalo por los fondos del club');
      publish(state, `lavado-${team.id}-${seq}`, 'Club', PRESIDENT_MONEY_TEXTS.scandalTitle(team.name),
        PRESIDENT_MONEY_TEXTS.scandalBody(team.name, pres.name ?? 'El presidente'), team.id, pres.personId ?? null, { minor: true });
    }
  }
  return total;
}

// Elecciones: devuelve el resultado o null si todavía no tocan.
export function runElection(state, team, club, { titles, econIdx, crisis, seq, quiet, log }) {
  const pres = club.president;
  if (!pres || club.leagues - pres.since < ELECTION_EVERY) return null;
  const rng = createRng(`${state.meta.seed}|${team.id}|${club.leagues}|elecciones`);
  const style = presidentStyle(team);
  const old = pres.personId ? state.persons.get(pres.personId) : null;
  const oldName = old?.name ?? pres.name ?? 'El presidente';
  const grade = mandateGrade(state, team, pres)?.grade ?? 50;
  let share = incumbentShare(grade, style.approval);
  if (presidentTraitsOf(pres).includes('tuitero')) share = clamp(0.5 + (share - 0.5) * TUITERO_SWING, 0.05, 0.95);
  const used = new Set([oldName]);
  const oppIdeals = others(pres.ideal);
  const cands = [
    { side: 'oficialismo', name: oldName, ideal: pres.ideal, traits: presidentTraitsOf(pres), legendId: pres.legendId ?? null, incumbent: true },
    candidate(state, team, rng, 'oposicion', oppIdeals[rng.int(oppIdeals.length)], used),
    candidate(state, team, rng, 'tercera', IDEAL_IDS[rng.int(IDEAL_IDS.length)], used),
  ];
  const odds = winOdds(cands, share, crisis);
  let roll = rng.next(), winner = odds.length - 1;
  for (let i = 0; i < odds.length; i++) if ((roll -= odds[i]) < 0) { winner = i; break; }
  const v = votes(rng, odds, winner);
  cands.forEach((c, i) => { c.votes = v[i]; });
  club.lastElection = { seq, leagues: club.leagues, winner: cands[winner].side,
    candidates: cands.map((c) => ({ side: c.side, name: c.name, ideal: c.ideal, traits: c.traits, legendId: c.legendId ?? null, votes: c.votes })) };
  if (winner === 0) {
    pres.since = club.leagues;
    pres.titles = titles;
    pres.terms = (pres.terms ?? 1) + 1;
    log(club, seq, 'election', ELECTION_NEWS.reelectedLog(oldName, v[0]));
    publish(state, `elecciones-${team.id}-${seq}`, 'Club', ELECTION_NEWS.reelectedTitle(team.name, oldName),
      ELECTION_NEWS.reelectedBody(team.name, cands), team.id, old?.id ?? null, quiet);
    return { reelected: true, candidates: cands, odds };
  }
  closeMandate(state, team, club, 'elecciones', seq);
  stepDown(state, old);
  const now = install(state, team, club, cands[winner], titles);
  const third = cands[winner].side === 'tercera';
  log(club, seq, 'election', ELECTION_NEWS.wonLog(now.name, now.ideal, third));
  shiftFans(state, team, 5, seq, 'Cambio de presidente');
  publish(state, `elecciones-${team.id}-${seq}`, 'Club', ELECTION_NEWS.wonTitle(team.name, third),
    ELECTION_NEWS.wonBody(now, oldName, cands), team.id, now.personId ?? now.legendId, quiet);
  return { reelected: false, winner: now, candidates: cands, odds };
}

// Escándalo (poder): cae el presidente y asume otro con un ideal distinto.
export function replacePresident(state, team, club, seq, reason) {
  const pres = club.president;
  if (pres) migratePresident(pres);
  const old = pres?.personId ? state.persons.get(pres.personId) : null;
  const oldName = old?.name ?? pres?.name ?? 'El presidente';
  if (pres) closeMandate(state, team, club, reason, seq);
  stepDown(state, old);
  const rng = createRng(`${state.meta.seed}|escandalo|${team.id}|${seq}`);
  const ideals = pres ? others(pres.ideal) : IDEAL_IDS;
  const winner = install(state, team, club, candidate(state, team, rng, 'oposicion', ideals[rng.int(ideals.length)], new Set([oldName])), club.lastTitles ?? 0);
  return { oldName, winner };
}
