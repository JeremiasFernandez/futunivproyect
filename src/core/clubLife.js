import { createRng } from './prng.js';
import { prestigeOf, supporters } from './prestige.js';
import { seasonTitles, countedTitles } from './titles.js';
import { seasonMatches, seasonTies } from './compQueries.js';
import { leagueMovements } from './history.js';
import { lastPlayedId } from './lives.js';
import { fansOf, fanLevelIndex, shiftFans, FAN_LEVELS } from './fans.js';
import { publish } from './press.js';
import { economyEnabled, economyOf, economyLevelIndex, squadValue, wageBill, bookClub, money } from './economy.js';
import { clubLifeEnabled, CLUB_DNA, CLUB_ERAS, IDEALS, PRESIDENT_TRAITS, presidentStyle, currentPresident, presidentTraitsOf, hasPresidentTrait } from './clubTraits.js';
import { ELECTION_EVERY, ensurePresident, corruptTheft, presidentMoney, runElection, replacePresident, mandateGrade } from './presidents.js';
import { ELECTION_NEWS } from './presidentTexts.js';

// ---------- Vida de los clubes ----------
// ADN, directiva con elecciones, estadio, épocas, eventos y semana de clásico.
// Se guarda en team.club. Casi todo se decide al cerrar cada liga que juega el club.

const SEAT_COST = 150; // dólares por butaca nueva (con prestigio bajo cuesta menos)
const round500 = (n) => Math.max(500, Math.round(n / 500) * 500);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export function clubOf(team) {
  return team.club ?? { dna: [], leagues: 0, lastTitles: 0, sinceTitle: 0, recent: [], stadium: null, president: null, era: 'calma', eraSince: 0, eras: [], log: [], att: { sum: 0, n: 0 } };
}
function ensureClub(team) {
  return team.club ?? (team.club = clubOf(team));
}

function log(club, seq, kind, text) {
  club.log = [{ seq, kind, text }, ...(club.log ?? [])].slice(0, 40);
}

// Lo del día a día del club solo es noticia si es un favorito o un club grande.
const quiet = () => ({ minor: true });

// ---------- Estadio ----------
function ensureStadium(state, team, club) {
  if (!club.stadium) club.stadium = { name: `Estadio de ${team.name}`, capacity: round500(supporters(state, team) * 0.7), expansions: 0 };
  return club.stadium;
}

// ---------- Semana de clásico ----------
// Devuelve el próximo partido del club si es contra su rival principal.
export function nextDerby(state, teamId) {
  const team = state.teams.get(teamId);
  if (!team?.principalId) return null;
  for (const season of state.seasons.values()) {
    if (season.status !== 'active' || !season.participantIds.includes(teamId)) continue;
    const next = seasonMatches(state, season.id).find((m) => !m.result && (m.homeId === teamId || m.awayId === teamId));
    if (next && (next.homeId === team.principalId || next.awayId === team.principalId)) return next;
  }
  return null;
}

function derbyWeek(state, season, teamIds) {
  const pending = seasonMatches(state, season.id).filter((m) => !m.result);
  for (const id of teamIds) {
    const team = state.teams.get(id);
    if (!team?.principalId) continue;
    const next = pending.find((m) => m.homeId === id || m.awayId === id);
    if (!next || (next.homeId !== team.principalId && next.awayId !== team.principalId)) continue;
    const home = state.teams.get(next.homeId), away = state.teams.get(next.awayId);
    const mood = (t) => FAN_LEVELS[fanLevelIndex(fansOf(t).mood)].label.toLowerCase();
    publish(state, `semana-clasico-${next.id}`, 'Clásicos', `Semana de clásico: ${home.name} vs. ${away.name}`,
      `Se viene el clásico y no se habla de otra cosa. La hinchada de ${home.name} llega ${mood(home)} y la de ${away.name}, ${mood(away)}. El que gane se lleva el doble.`,
      home.favorite ? home.id : away.favorite ? away.id : home.id, null, { minor: true });
  }
}

// ---------- Después de cada partido ----------
export function clubAfterMatch(state, match, season) {
  if (!clubLifeEnabled(state) || !match.result) return;
  const seq = match.playedSeq ?? state.meta.seq;
  const home = state.teams.get(match.homeId);
  if (home && !home.archived && !home.soloPlayerId && !match.neutral) {
    const club = ensureClub(home);
    const stadium = ensureStadium(state, home, club);
    const attendance = match.report?.attendance ?? 0;
    club.att = { sum: (club.att?.sum ?? 0) + Math.min(1, attendance / stadium.capacity), n: (club.att?.n ?? 0) + 1 };
    if (stadium.damage && --stadium.damage.matches <= 0) { delete stadium.damage; log(club, seq, 'stadium', 'Terminaron los arreglos: la cancha vuelve a estar completa'); }
    if (economyEnabled(state)) bookClub(state, home, 'stadium', -stadium.capacity * 0.8, null, seq);
    state.put('teams', home);
  }
  if (season.status === 'active') derbyWeek(state, season, [match.homeId, match.awayId]);
  if (season.status === 'finished' && season.structure?.kind === 'league' && lastPlayedId(state, season) === match.id) {
    clubSeasonEnd(state, season, seq);
  }
}

// ---------- Cierre de liga ----------
function history(state) {
  const titles = new Map(), cups = new Map(), finals = new Map();
  for (const s of state.seasons.values()) {
    const cup = state.competitions.get(s.competitionId)?.kind !== 'league';
    for (const t of countedTitles(state, s)) {
      if (!t.championId) continue;
      titles.set(t.championId, (titles.get(t.championId) ?? 0) + 1);
      if (cup) cups.set(t.championId, (cups.get(t.championId) ?? 0) + 1);
    }
    const rounds = s.structure?.rounds?.length;
    if (!rounds) continue;
    for (const tie of seasonTies(state, s.id)) {
      if (tie.round !== rounds - 1 || !tie.winnerId) continue;
      const loser = tie.a === tie.winnerId ? tie.b : tie.a;
      finals.set(loser, (finals.get(loser) ?? 0) + 1);
    }
  }
  const youth = new Map();
  for (const p of state.persons.values()) if (p.life?.youth) youth.set(p.life.youth, (youth.get(p.life.youth) ?? 0) + 1);
  const fans = [...state.teams.values()].filter((t) => !t.archived && !t.soloPlayerId).map((t) => supporters(state, t)).sort((a, b) => a - b);
  return { titles, cups, finals, youth, medianFans: fans[Math.floor(fans.length / 2)] ?? 0 };
}

function computeDna(state, team, club, h, squad) {
  const eco = team.economy;
  const dna = [];
  if ((h.titles.get(team.id) ?? 0) >= 5) dna.push('grande');
  if ((h.cups.get(team.id) ?? 0) >= 3) dna.push('copero');
  if ((h.youth.get(team.id) ?? 0) >= 3) dna.push('cantera');
  if (eco && squad > 0 && eco.totals.purchases >= squad * 1.5) dna.push('billetera');
  if (eco && squad > 0 && eco.totals.sales >= squad * 1.5) dna.push('exportador');
  if (leagueMovements(state, team.id).length >= 3) dna.push('ascensor');
  if (club.leagues >= 3 && supporters(state, team) < h.medianFans * 0.4) dna.push('barrio');
  if (club.sinceTitle >= 10) dna.push('maldito');
  if ((h.finals.get(team.id) ?? 0) >= 3) dna.push('mufa');
  return dna;
}

function computeEra(state, team, club, relegated, econIdx) {
  const fanIdx = fanLevelIndex(fansOf(team).mood);
  if (relegated || fanIdx === 0 || econIdx === 0) return 'crisis';
  if (club.era === 'crisis' || (club.era === 'reconstruccion' && club.leagues - club.eraSince < 2)) return 'reconstruccion';
  if (club.recent.filter(Boolean).length >= 2) return 'dorada';
  if (club.sinceTitle >= 8) return 'sequia';
  return 'calma';
}

// ---------- Poderes ----------
// Escándalo: el presidente cae sí o sí y asume otro (de un estilo distinto).
export function oustPresident(state, team, seq, why) {
  const club = ensureClub(team);
  const { oldName, winner } = replacePresident(state, team, club, seq, 'escandalo');
  log(club, seq, 'election', ELECTION_NEWS.ousted(why, oldName, winner.name));
  state.put('teams', team);
  return { oldName, winner };
}

// Ampliación gratis (poder): suma lugares sin tocar la caja.
export function grantStadium(state, team, seats, seq) {
  const club = ensureClub(team);
  const stadium = ensureStadium(state, team, club);
  const add = round500(seats);
  stadium.capacity += add;
  stadium.expansions = (stadium.expansions ?? 0) + 1;
  log(club, seq, 'stadium', `Amplió el estadio a ${stadium.capacity.toLocaleString('es-AR')} lugares`);
  state.put('teams', team);
  return { add, capacity: stadium.capacity };
}

// Incendio (poder): parte de la cancha clausurada durante algunos partidos de local.
export function damageStadium(state, team, pct, matches, seq) {
  const club = ensureClub(team);
  const stadium = ensureStadium(state, team, club);
  stadium.damage = { pct, matches };
  log(club, seq, 'stadium', `Incendio en la tribuna: ${Math.round(pct * 100)} % de la cancha clausurada por ${matches} partidos`);
  state.put('teams', team);
  return stadium;
}

function expandStadium(state, team, club, rng, seq) {
  const stadium = club.stadium;
  const occ = club.att?.n >= 3 ? club.att.sum / club.att.n : 0;
  if (!stadium || (occ < 0.9 && !hasPresidentTrait(team, 'faraon'))) return;
  const style = presidentStyle(team);
  // Faraón: amplía todas las temporadas, cueste lo que cueste (aunque la cancha no se llene y aunque se endeude).
  const pharaoh = hasPresidentTrait(team, 'faraon');
  if (!pharaoh && rng.next() > 0.6 * style.build) return;
  const add = round500(stadium.capacity * 0.25);
  const cost = Math.round(add * SEAT_COST * (0.4 + 0.6 * prestigeOf(state) / 100));
  if (economyEnabled(state)) {
    const squad = squadValue(state, team.id);
    if (!pharaoh && economyOf(state, team, squad).money - cost < -wageBill(squad) * style.risk) return;
    // Mecenas eterno: la ampliación la paga él.
    if (!hasPresidentTrait(team, 'mecenas')) bookClub(state, team, 'stadium', -cost, `Ampliación del estadio (+${add.toLocaleString('es-AR')} lugares)`, seq);
  }
  stadium.capacity += add;
  stadium.expansions = (stadium.expansions ?? 0) + 1;
  log(club, seq, 'stadium', `Amplió el estadio a ${stadium.capacity.toLocaleString('es-AR')} lugares`);
  publish(state, `estadio-${team.id}-${seq}`, 'Club', `${team.name} agranda su cancha`,
    `La gente no entraba: ${team.name} amplía su estadio a ${stadium.capacity.toLocaleString('es-AR')} lugares${economyEnabled(state) ? ` por ${money(cost)}` : ''}.`, team.id, null, quiet(team));
}

// Eventos de club: uno cada tanto, según cómo está el club.
const EVENTS = [
  { id: 'sponsor', weight: 3, ok: (c) => c.eco, run: (c) => { const v = c.squad * 0.06; c.book('events', v, 'Firmó un sponsor nuevo'); return [`${c.team.name} firmó con un sponsor nuevo`, `Un contrato de ${money(v)} que le da aire a la tesorería.`]; } },
  { id: 'barra', weight: 2, ok: () => true, run: (c) => { c.fans(-8, 'Problemas con la barra'); if (c.eco) c.book('events', -c.squad * 0.015, 'Multa por incidentes'); return [`Problemas con la barra en ${c.team.name}`, 'Incidentes en la tribuna, multa y mucho malestar entre los socios.']; } },
  { id: 'mecenas', weight: 3, ok: (c) => c.eco && c.money < 0, run: (c) => { const v = -c.money * 0.6; c.book('events', v, 'Aporte de un mecenas'); c.fans(4, 'Apareció un mecenas'); return [`Un mecenas rescata a ${c.team.name}`, `Un empresario hincha puso ${money(v)} para tapar agujeros.`]; } },
  { id: 'deuda', weight: 2, ok: (c) => c.eco && c.money < 0, run: (c) => { const v = c.squad * 0.08; c.book('events', -v, 'Juicios y deudas viejas'); c.fans(-6, 'Explotó la deuda'); return [`Explotó la deuda en ${c.team.name}`, `Aparecieron juicios y deudas viejas por ${money(v)}.`]; } },
  { id: 'aniversario', weight: 2, ok: () => true, run: (c) => { c.fans(6, 'Fiesta por el aniversario'); return [`${c.team.name} festejó su aniversario`, 'Banderazo, caravana y una tribuna que cantó toda la noche.']; } },
  { id: 'escandalo', weight: 1, ok: (c) => !!c.team.club?.president, run: (c) => { c.fans(-5, 'Escándalo en la comisión directiva'); return [`Escándalo en la directiva de ${c.team.name}`, 'Internas, renuncias y acusaciones cruzadas en la comisión directiva.']; } },
  { id: 'merch', weight: 2, ok: (c) => c.eco && fanLevelIndex(fansOf(c.team).mood) >= 4, run: (c) => { const v = c.squad * 0.03; c.book('events', v, 'Récord de venta de camisetas'); return [`La camiseta de ${c.team.name} se agota`, `Con la hinchada encendida, la nueva camiseta dejó ${money(v)}.`]; } },
];

function clubEvent(state, team, club, rng, seq) {
  if (rng.next() > 0.35) return;
  const squad = squadValue(state, team.id);
  const eco = economyEnabled(state);
  const ctx = {
    team, squad, eco, money: eco ? economyOf(state, team, squad).money : 0,
    book: (cat, amount, text) => bookClub(state, team, cat, amount, text, seq),
    fans: (delta, text) => shiftFans(state, team, delta, seq, text),
  };
  const options = EVENTS.filter((e) => e.ok(ctx));
  const total = options.reduce((s, e) => s + e.weight, 0);
  let roll = rng.next() * total;
  const event = options.find((e) => (roll -= e.weight) < 0) ?? options[0];
  if (!event) return;
  const [title, body] = event.run(ctx);
  log(club, seq, 'event', title);
  publish(state, `evento-${team.id}-${event.id}-${seq}`, 'Club', title, body, team.id, null, quiet(team));
}

export function clubSeasonEnd(state, season, seq) {
  const h = history(state);
  const down = season.config.relegateCount > 0 ? (season.finalOrder ?? []).slice(-season.config.relegateCount) : [];
  for (const id of season.participantIds ?? []) {
    const team = state.teams.get(id);
    if (!team || team.archived || team.soloPlayerId) continue;
    const club = ensureClub(team);
    const rng = createRng(`${state.meta.seed}|${team.id}|${season.id}|club`);
    club.leagues += 1;
    const titles = h.titles.get(team.id) ?? 0;
    const won = titles > (club.lastTitles ?? 0);
    club.sinceTitle = won ? 0 : (club.sinceTitle ?? 0) + 1;
    club.lastTitles = titles;
    club.recent = [...(club.recent ?? []), won].slice(-4);
    const squad = squadValue(state, team.id);
    const econIdx = economyEnabled(state) ? economyLevelIndex(economyOf(state, team, squad).money, squad) : 2;

    // ADN
    const before = club.dna ?? [];
    club.dna = computeDna(state, team, club, h, squad);
    for (const dna of club.dna.filter((d) => !before.includes(d))) {
      log(club, seq, 'dna', `Nuevo ADN: ${CLUB_DNA[dna].label}`);
      publish(state, `adn-${team.id}-${dna}-${seq}`, 'Club', `${team.name} ya es ${CLUB_DNA[dna].emoji} ${CLUB_DNA[dna].label}`, CLUB_DNA[dna].text, team.id, null, quiet(team));
    }
    if (before.includes('maldito') && !club.dna.includes('maldito')) {
      log(club, seq, 'dna', 'Rompió la maldición');
      publish(state, `maldicion-${team.id}-${seq}`, 'Club', `${team.name} rompió la maldición`, 'Después de años de sequía, por fin un título.', team.id, null);
    }

    // Época
    const era = computeEra(state, team, club, down.includes(id), econIdx);
    if (era !== club.era) {
      club.eras = [...(club.eras ?? []), { id: club.era, from: club.eraSince, to: club.leagues - 1 }].slice(-20);
      club.era = era;
      club.eraSince = club.leagues;
      log(club, seq, 'era', `Empieza una época: ${CLUB_ERAS[era].label}`);
      if (era === 'dorada' || era === 'crisis') publish(state, `epoca-${team.id}-${era}-${seq}`, 'Club',
        era === 'dorada' ? `${team.name} vive su era dorada` : `${team.name} entra en crisis`, CLUB_ERAS[era].text, team.id, null, (era === 'crisis' ? quiet(team) : null));
    }

    // Directiva, estadio y eventos
    ensurePresident(state, team, club, titles);
    corruptTheft(state, team, club, seq);
    presidentMoney(state, team, club, seq);
    runElection(state, team, club, { titles, econIdx: economyEnabled(state) ? econIdx : null, crisis: club.era === 'crisis', seq, quiet: quiet(team), log });
    ensureStadium(state, team, club);
    expandStadium(state, team, club, rng, seq);
    club.att = { sum: 0, n: 0 };
    clubEvent(state, team, club, rng, seq);
    state.put('teams', team);
  }
}

// Para la ficha del club.
export function clubSummary(state, team) {
  const club = clubOf(team);
  const pres = currentPresident(team);
  return {
    club,
    president: pres ? {
      name: pres.name, person: pres.personId ? state.persons.get(pres.personId) : null, legend: pres.legendId ? state.persons.get(pres.legendId) : null,
      ideal: IDEALS[pres.ideal], idealId: pres.ideal, edge: !!pres.edge, traits: presidentTraitsOf(pres).map((k) => ({ key: k, ...PRESIDENT_TRAITS[k] })),
      gifted: pres.gifted ?? [], terms: pres.terms ?? 1,
    } : null,
    style: pres ? IDEALS[pres.ideal] : null,
    grade: pres ? mandateGrade(state, team, pres) : null,
    history: club.presidents ?? [],
    lastElection: club.lastElection ?? null,
    nextElection: pres ? Math.max(0, ELECTION_EVERY - (club.leagues - pres.since)) : null,
    occupancy: club.att?.n ? club.att.sum / club.att.n : null,
  };
}
