import { assignYear, yearOf } from './years.js';
import { recopaEntrants } from './recopa.js';
import { applyLabelPlaces } from './labelPlaces.js';
import { awardQualifications, qualificationRoutes } from './qualification.js';
import { captureStartingSetup } from './startingSetup.js';
import { divisionLevel, divisionLevels, divisionPreview, selectionIssues } from './divisions.js';
import { prestigeOf, seasonGain, setPrestige, supporters } from './prestige.js';
import { coverMatch } from './universeEvents.js';
import { livesAfterMatch } from './lives.js';
import { coachLivesAfterMatch } from './coachLife.js';
import { retiredToCoaches } from './coachOrigins.js';
import { decisionsAfterMatch, youthAfterMatch, replaceRetiring } from './decisions.js';
import { fansAfterMatch } from './fans.js';
import { economyAfterMatch } from './economy.js';
import { clubAfterMatch } from './clubLife.js';
import { fanClubsAfterMatch } from './fanClubs.js';
import { fillVacancies, coachSnapshot, evaluateCoaches, closeCoachSeason } from './coaches.js';
import { marketCanComplete, freeAgentWindow, freeAgentsAfterMatch } from './freeAgentMarket.js';
import { marketAfterMatch } from './transferMarket.js';
import { newId } from './ids.js';
import { DomainError } from './errors.js';
import { createRng } from './prng.js';
import { roundRobin, nextPow2, seedOrder, roundName, legsFor, isNeutral, roundFormat, roundInfo, qualifiersPerGroup, groupQualifierSlots, groupLetter, potsByTier } from './fixtures.js';
import { getCompetition, normalizeConfig, checkLinks } from './competitions.js';
import { tierOf, completeness } from './selectors.js';
import { activeCompetitions, seasonsOf, openSeasonOf, latestFinishedSeason, seasonMatches, seasonTies, matchesOfTie, seasonHasResults, seasonStandings } from './compQueries.js';

// ---------- Temporadas: preparación, inicio y avance ----------
// Una temporada es una edición independiente de una competición. Copia las reglas al crearse,
// de modo que cambiar la competición después no altera ediciones ya creadas ni archivadas.

export function getSeason(state, id) {
  const s = state.seasons.get(id);
  if (!s) throw new DomainError('La temporada no existe.', 'SEASON_NOT_FOUND');
  return s;
}

function cleanParticipants(state, ids) {
  const out = [];
  for (const id of ids) {
    const t = state.teams.get(id);
    if (!t || t.archived) throw new DomainError('Uno de los equipos elegidos ya no existe.', 'TEAM_NOT_FOUND');
    if (out.includes(id)) throw new DomainError('Un equipo está repetido.', 'DUPLICATE_TEAM');
    out.push(id);
  }
  return out;
}

export function createSeason(state, competitionId, { label, participantIds } = {}) {
  const comp = getCompetition(state, competitionId);
  if (openSeasonOf(state, comp.id)) {
    throw new DomainError('Esta competición ya tiene una temporada sin terminar.', 'SEASON_OPEN');
  }
  const existing = seasonsOf(state, comp.id);
  const number = existing.reduce((m, s) => Math.max(m, s.number), 0) + 1;
  const taken = (n) => existing.some((s) => s.label.toLowerCase() === n.toLowerCase());
  let name = String(label ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  // Sin nombre elegido: "Temporada N", y si ese nombre ya lo usa una temporada renombrada, el siguiente libre.
  if (!name) for (let k = number; !name || taken(name); k++) name = `Temporada ${k}`;
  if (taken(name)) {
    throw new DomainError(`Ya existe una temporada llamada "${name}".`, 'NAME_TAKEN');
  }
  const proposal = suggestParticipants(state, comp.id);
  const selectionBase = proposal.ids;
  const ids = cleanParticipants(state, participantIds ?? selectionBase);
  const season = state.put('seasons', {
    id: newId('s_'),
    competitionId: comp.id,
    number,
    label: name,
    config: structuredClone(comp.config),
    participantIds: ids,
    selectionBase,
    qualificationOrigins:proposal.origins || [],
    ...(divisionLevel(state,comp.id)?.number === number && divisionLevel(state,comp.id).confirmed
      ? {divisionReasons:divisionLevel(state,comp.id).confirmed.reasons, divisionCapacity:selectionBase.length} : {}),
    ...(divisionLevel(state,comp.id)?.number === number-1 && !divisionPreview(state).pending.length
      ? {divisionReasons:divisionPreview(state).rows.find(r=>r.id===comp.id).reasons} : {}),
    status: 'setup',
    championId: null,
    drawNonce: 0,
    structure: null,
    createdSeq: state.nextSeq(),
    startedSeq: null,
    finishedSeq: null,
  });
  assignYear(state, season);
  applyLabelPlaces(state,season);
  return season;
}

function requireSetup(season) {
  if (season.status !== 'setup') throw new DomainError('La temporada ya empezó: reiniciala para cambiar equipos o reglas.', 'SEASON_STARTED');
}

export function setSeasonParticipants(state, seasonId, ids) {
  const season = getSeason(state, seasonId);
  requireSetup(season);
  season.participantIds = cleanParticipants(state, ids);
  applyLabelPlaces(state,season);
  return state.put('seasons', season);
}

// Reparte la inscripción inicial entre ligas sin tocar fixtures ni copas.
export function availableLeagueTeams(state, sourceId, selectedIds) {
  const occupied = new Set(selectedIds);
  for (const season of state.seasons.values()) {
    if (season.id === sourceId || season.status === 'finished') continue;
    if (state.competitions.get(season.competitionId)?.kind === 'league') {
      for (const id of season.participantIds) occupied.add(id);
    }
  }
  return [...state.teams.values()].filter(team => !team.archived && !occupied.has(team.id));
}

export function addRemainingLeagueTeams(state, sourceId, targetId) {
  const source = getSeason(state,sourceId);
  const target = getCompetition(state,targetId);
  if (source.competitionId === targetId || source.status === 'finished' ||
      getCompetition(state,source.competitionId).kind !== 'league' || target.kind !== 'league')
    throw new DomainError('Elegí otra liga para inscribir los equipos.', 'BAD_TARGET');
  const draft = openSeasonOf(state,targetId);
  if (draft) requireSetup(draft);
  const ids = availableLeagueTeams(state,sourceId,source.participantIds).map(team=>team.id);
  if (!ids.length) throw new DomainError('Todos los equipos ya están anotados en una liga.', 'NO_TEAMS');
  return draft ? setSeasonParticipants(state,draft.id,[...draft.participantIds,...ids])
    : createSeason(state,targetId,{participantIds:ids});
}

export function updateSeasonConfig(state, seasonId, patch) {
  const season = getSeason(state, seasonId);
  requireSetup(season);
  const comp = state.competitions.get(season.competitionId);
  const rules = normalizeConfig(comp.kind, { ...season.config, titleMode: season.config.titleMode ?? (season.config.splitSeason ? 'annual' : 'both'), ...patch });
  checkLinks(state, comp.id, rules);
  season.config = rules;
  applyLabelPlaces(state,season);
  return state.put('seasons', season);
}

export function renameSeason(state, seasonId, label) {
  const season = getSeason(state, seasonId);
  if (season.status === 'finished') throw new DomainError('La temporada finalizada está archivada.', 'SEASON_FINISHED');
  const name = String(label ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!name) throw new DomainError('La temporada necesita un nombre.', 'NAME_REQUIRED');
  if (seasonsOf(state, season.competitionId).some((s) => s.id !== season.id && s.label.toLowerCase() === name.toLowerCase())) {
    throw new DomainError(`Ya existe una temporada llamada "${name}".`, 'NAME_TAKEN');
  }
  season.label = name;
  return state.put('seasons', season);
}

function removeSchedule(state, seasonId) {
  for (const m of seasonMatches(state, seasonId)) state.remove('matches', m.id);
  for (const t of seasonTies(state, seasonId)) state.remove('ties', t.id);
}

// Vuelve a "preparación" (borra fixture y sorteo). Solo si todavía no hay resultados.
export function resetSeason(state, seasonId) {
  const season = getSeason(state, seasonId);
  if (season.status === 'finished' || seasonHasResults(state, seasonId)) {
    throw new DomainError('La temporada ya tiene resultados y no se puede reiniciar.', 'SEASON_HAS_RESULTS');
  }
  removeSchedule(state, seasonId);
  season.structure = null;
  season.status = 'setup';
  season.startedSeq = null;
  delete season.thirdId;
  syncPreparingSeasons(state);
  season.drawNonce += 1; // el próximo sorteo será distinto
  return state.put('seasons', season);
}

export function discardSeason(state, seasonId, { activeConfirmed = false } = {}) {
  const season = getSeason(state, seasonId);
  if (season.status === 'finished' || (season.status === 'active' && !activeConfirmed)) {
    throw new DomainError('La temporada finalizada se conserva; para borrar una en curso hace falta confirmar.', 'SEASON_HAS_RESULTS');
  }
  removeSchedule(state, seasonId);
  state.remove('seasons', seasonId);
  if (season.qualificationAwards?.length) syncPreparingSeasons(state);
}

// ---------- Inicio ----------
export function validateStart(state, season) {
  const comp = state.competitions.get(season.competitionId);
  const level = divisionLevel(state, comp.id);
  if (level && season.number > level.number)
    throw new DomainError('Revisá y confirmá las listas en Sistema de divisiones.', 'DIVISIONS');
  if (level && season.divisionCapacity != null) {
    const peers = divisionLevels(state).map(l => l.id === comp.id ? season : seasonsOf(state,l.id).find(s => s.number === l.number));
    const issues = selectionIssues(state, peers.filter(s=>s?.divisionCapacity != null).map(s=>({
      name:state.competitions.get(s.competitionId).name, capacity:s.divisionCapacity
    })), peers.filter(s=>s?.divisionCapacity != null).map(s=>s.participantIds));
    if (issues.length) throw new DomainError(issues.join(' '), 'DIVISIONS');
  }
  const cfg = season.config;
  const ids = season.participantIds;
  const n = ids.length;
  if (n < 2) throw new DomainError('Hacen falta al menos 2 equipos para empezar.', 'NOT_ENOUGH_TEAMS');
  // Un plantel incompleto no frena el arranque si los agentes libres alcanzan para completarlo:
  // al empezar, el libro de pases le da lo que le falta.
  const byMarket = marketCanComplete(state, ids);
  for (const id of ids) {
    const team = state.teams.get(id);
    if (!team || team.archived) throw new DomainError('Uno de los equipos ya no existe.', 'TEAM_NOT_FOUND');
    const c = completeness(state, id);
    if (!c.complete && !byMarket) throw new DomainError(`${team.name} necesita ${c.missing.join(' y ')} para competir.`, 'TEAM_INCOMPLETE');
  }
  if (comp.kind === 'league') {
    if (cfg.relegateCount && cfg.qualifyCount + cfg.relegateCount > n) {
      throw new DomainError('Entre clasificados y descensos hay más equipos que participantes.', 'BAD_CONFIG');
    }
  } else if (cfg.groups > 0) {
    if (n < cfg.groups * 2) throw new DomainError(`Con ${cfg.groups} grupos hacen falta al menos ${cfg.groups * 2} equipos.`, 'NOT_ENOUGH_TEAMS');
    if (cfg.groupAdvanceByGroup) {
      const groups = knockoutDraw(state, season).groups;
      for (const [i, group] of groups.entries()) {
        if (group.teamIds.length < cfg.groupAdvanceByGroup[i]) {
          throw new DomainError(`${group.name} tiene ${group.teamIds.length} equipos y pide ${cfg.groupAdvanceByGroup[i]} clasificados.`, 'NOT_ENOUGH_TEAMS');
        }
      }
    } else if (Math.floor(n / cfg.groups) < cfg.groupAdvance) {
      throw new DomainError(`Con ${cfg.groupAdvance} clasificados por grupo, cada grupo necesita al menos ${cfg.groupAdvance} equipos (hacen falta ${cfg.groups * cfg.groupAdvance}).`, 'NOT_ENOUGH_TEAMS');
    }
  }
}

function addMatch(state, season, m) {
  return state.put('matches', {
    id: newId('m_'), seasonId: season.id, stage: m.stage, groupIndex: m.groupIndex ?? null, round: m.round, matchday: m.matchday,
    tieId: m.tieId ?? null, leg: m.leg ?? null, homeId: m.homeId, awayId: m.awayId, neutral: !!m.neutral, result: null,
  });
}

export function startSeason(state, seasonId) {
  const season = getSeason(state, seasonId);
  requireSetup(season);
  validateStart(state, season);
  freeAgentWindow(state, season.participantIds, season.id);
  captureStartingSetup(state);
  const comp = state.competitions.get(season.competitionId);
  const rng = createRng(`${state.meta.seed}|${season.id}|${season.drawNonce}`);
  if (comp.kind === 'league') buildLeague(state, season, rng);
  else buildKnockout(state, season, rng);
  if(comp.kind==='league') for(const id of season.participantIds){
    const team=state.teams.get(id);team.supporters=supporters(state,team);state.put('teams',team);
  }
  season.status = 'active';
  season.startedSeq = state.nextSeq();
  fillVacancies(state);
  state.put('seasons', season);
  return season;
}

function buildLeague(state, season, rng) {
  const order = rng.shuffle(season.participantIds);
  const rounds = roundRobin(order, { legs: season.config.splitSeason ? 2 : season.config.legs });
  season.structure = { kind: 'league', matchdays: rounds.length };
  if (season.config.splitSeason) {
    const half = rounds.length / 2;
    season.structure.phases = [
      { id: 'opening', name: 'Apertura', first: 1, last: half },
      { id: 'closing', name: 'Clausura', first: half + 1, last: rounds.length },
    ];
  }
  rounds.forEach((pairs, r) => pairs.forEach(([h, a]) => addMatch(state, season, { stage: 'league', round: r, matchday: r + 1, homeId: h, awayId: a })));
}

export function knockoutDraw(state, season, G = season.config.groups, rng = createRng(`${state.meta.seed}|${season.id}|${season.drawNonce}`)) {
  const pots = potsByTier(season.participantIds, (id) => tierOf(state, id), rng);
  const ranked = pots.flatMap((p) => p.teamIds);
  const draw = { pots, order: [] };
  const groups = Array.from({ length: G }, (_, i) => ({ id: `g${i + 1}`, name: `Grupo ${groupLetter(i)}`, teamIds: [] }));
  if (G > 0) {
    // Cada bloque de G equipos (ordenados por tier) reparte un equipo a cada grupo en orden aleatorio:
    // así todos los grupos reciben equipos de niveles parecidos.
    for (let start = 0; start < ranked.length; start += G) {
      const block = ranked.slice(start, start + G);
      const slots = rng.shuffle([...Array(G).keys()]).slice(0, block.length);
      block.forEach((teamId, k) => {
        groups[slots[k]].teamIds.push(teamId);
        draw.order.push({ teamId, groupIndex: slots[k] });
      });
    }
  }
  return { ranked, draw, groups };
}

function buildKnockout(state, season, rng) {
  const cfg = season.config;
  const G = cfg.groups;
  const { ranked, draw, groups } = knockoutDraw(state, season, G, rng);
  const st = { kind: 'knockout', groups, draw, groupMatchdays: 0, rounds: [], seeds: {}, totalMatchdays: 0 };
  const counts = qualifiersPerGroup(cfg);
  let Q = ranked.length;
  if (G > 0) {
    let M = 0;
    groups.forEach((g, gi) => {
      const rounds = roundRobin(g.teamIds, { legs: cfg.groupLegs });
      M = Math.max(M, rounds.length);
      rounds.forEach((pairs, r) => pairs.forEach(([h, a]) => addMatch(state, season, { stage: 'group', groupIndex: gi, round: r, matchday: r + 1, homeId: h, awayId: a })));
    });
    st.groupMatchdays = M;
    Q = counts.reduce((sum, count) => sum + count, 0);
  } else {
    ranked.forEach((id, i) => { st.seeds[id] = i + 1; });
  }

  const P = nextPow2(Q);
  const R = Math.log2(P);
  const ties = [];
  let base = st.groupMatchdays + 1;
  // Tercer puesto (opcional): los perdedores de las semifinales, a partido único en cancha neutral, la fecha antes de la final.
  const third = cfg.thirdPlace && R >= 2;
  for (let r = 0; r < R; r++) {
    const format = roundFormat(cfg, r === R - 1);
    const legs = legsFor(format, r, R);
    const playoff = format === 'two_legs_playoff';
    if (third && r === R - 1) {
      st.third = { index: R, name: 'Tercer puesto', legs: 1, baseMatchday: base, format: 'single_neutral', playoff: false, third: true };
      base += 1;
    }
    st.rounds.push({ index: r, name: roundName(r, R), legs, baseMatchday: base, format, playoff });
    base += legs + Number(playoff);
    ties[r] = Array.from({ length: P / 2 ** (r + 1) }, (_, j) => ({
      id: newId('k_'), seasonId: season.id, round: r, index: j, legs, a: null, b: null, seedA: null, seedB: null,
      srcA: null, srcB: null, bye: false, winnerId: null, decidedBy: null,
    }));
  }
  st.totalMatchdays = base - 1;

  const order = seedOrder(P);
  const slots = G ? groupQualifierSlots(counts, P) : null;
  ties[0].forEach((tie, j) => {
    const [s1, s2] = [order[2 * j], order[2 * j + 1]];
    tie.seedA = s1;
    tie.seedB = s2;
    if (G === 0) {
      tie.a = ranked[s1 - 1] || null;
      tie.b = ranked[s2 - 1] || null;
    } else {
      if (slots[s1]) tie.srcA = { type: 'group', ...slots[s1] };
      if (slots[s2]) tie.srcB = { type: 'group', ...slots[s2] };
      tie.bye = !tie.srcA || !tie.srcB;
    }
  });
  for (let r = 1; r < R; r++) {
    ties[r].forEach((tie, j) => {
      tie.srcA = { type: 'winner', tieId: ties[r - 1][2 * j].id };
      tie.srcB = { type: 'winner', tieId: ties[r - 1][2 * j + 1].id };
    });
  }
  if (third) ties.push([{ id: newId('k_'), seasonId: season.id, round: R, index: 0, legs: 1, a: null, b: null, seedA: null, seedB: null,
    srcA: { type: 'loser', tieId: ties[R - 2][0].id }, srcB: { type: 'loser', tieId: ties[R - 2][1].id }, bye: false, winnerId: null, decidedBy: null, third: true }]);
  for (const tie of ties.flat()) state.put('ties', tie);
  season.structure = st;

  if (G === 0) {
    for (const tie of ties[0]) openFirstTie(state, season, tie);
  }
}

function openFirstTie(state, season, tie) {
  if (tie.a && tie.b) return activateTie(state, season, tie);
  tie.bye = true;
  tie.legs = 0;
  settleTie(state, season, tie, tie.a || tie.b, 'bye');
}

// Crea los partidos de un cruce cuando ya se conocen los dos equipos. El mejor sembrado cierra de local.
function activateTie(state, season, tie) {
  const rd = roundInfo(season.structure, tie.round);
  const better = tie.seedA <= tie.seedB ? tie.a : tie.b;
  const worse = better === tie.a ? tie.b : tie.a;
  for (let leg = 1; leg <= rd.legs; leg++) {
    const homeId = rd.legs === 1 ? better : leg === 1 ? worse : better;
    // Una final a partido único siempre es en cancha neutral: nadie la juega de local.
    const singleFinal = rd.legs === 1 && tie.round === season.structure.rounds.length - 1;
    addMatch(state, season, {
      stage: 'knockout', round: tie.round, matchday: rd.baseMatchday + leg - 1, tieId: tie.id, leg,
      homeId, awayId: homeId === better ? worse : better, neutral: singleFinal || isNeutral(rd.format ?? season.config.format, leg, rd.legs),
    });
  }
}

function seedOf(season, teamId) {
  return season.structure.seeds[teamId] ?? 1e9;
}

const thirdTieOf = (state, season) => (season.structure.third ? seasonTies(state, season.id).find((t) => t.third) : null);

// Registra al ganador de un cruce y lo avanza al siguiente. En la final, define al campeón.
// Con tercer puesto, la copa cierra cuando están definidos la final y el tercer puesto.
function settleTie(state, season, tie, winnerId, decidedBy) {
  tie.winnerId = winnerId;
  tie.decidedBy = decidedBy;
  state.put('ties', tie);
  const R = season.structure.rounds.length;
  const third = thirdTieOf(state, season);
  if (tie.third) {
    season.thirdId = winnerId;
    state.put('seasons', season);
    const final = seasonTies(state, season.id).find((t) => t.round === R - 1);
    if (final?.winnerId) finishSeason(state, season, final.winnerId);
    return;
  }
  if (tie.round === R - 1) {
    if (third && !third.winnerId) {
      // Normalmente el tercer puesto ya se jugó (va la fecha anterior). Si no tiene rivales, se cierra ahora (y eso cierra la copa).
      if (!(third.a && third.b)) settleTie(state, season, third, third.a || third.b || null, 'bye');
      return;
    }
    finishSeason(state, season, winnerId);
    return;
  }
  if (third && tie.round === R - 2) {
    // El que pierde la semifinal va al tercer puesto.
    const loser = tie.a === winnerId ? tie.b : tie.a;
    const slot = tie.index % 2 === 0 ? 'a' : 'b';
    third[slot] = loser ?? null;
    third[slot === 'a' ? 'seedA' : 'seedB'] = loser ? seedOf(season, loser) : null;
    state.put('ties', third);
    const semis = seasonTies(state, season.id).filter((t) => t.round === R - 2);
    if (semis.every((t) => t.winnerId)) {
      if (third.a && third.b) activateTie(state, season, third);
      else { third.bye = true; third.legs = 0; settleTie(state, season, third, third.a || third.b || null, 'bye'); }
    }
  }
  const next = seasonTies(state, season.id).find((t) => t.round === tie.round + 1 && t.index === Math.floor(tie.index / 2));
  const slot = tie.index % 2 === 0 ? 'a' : 'b';
  next[slot] = winnerId;
  next[slot === 'a' ? 'seedA' : 'seedB'] = seedOf(season, winnerId);
  // el sembrado de las rondas siguientes se toma del equipo, no del puesto del cuadro
  const sa = next.a ? seedOf(season, next.a) : null;
  const sb = next.b ? seedOf(season, next.b) : null;
  next.seedA = sa;
  next.seedB = sb;
  state.put('ties', next);
  if (next.a && next.b) activateTie(state, season, next);
}

function finishSeason(state, season, championId) {
  season.status = 'finished';
  season.championId = championId;
  if (season.structure.kind === 'league') season.finalOrder = seasonStandings(state, season).map((row) => row.teamId);
  setPrestige(state,Math.min(100,prestigeOf(state)+seasonGain(season.participantIds.length)));
  season.finishedSeq = state.nextSeq();
  if (season.config.splitSeason) awardQualifications(state,season,'annual',season.finalOrder);
  season.celebrationPending = !!championId;
  state.put('seasons', season);
  const feedsRecopa = activeCompetitions(state).some((c) => c.recopa?.sourceIds.includes(season.competitionId));
  if (season.structure.kind === 'league' || season.config.cupTargetId || season.config.thirdPlaceTargetId || feedsRecopa) syncPreparingSeasons(state);
}

// ---------- Resultados ----------
// Esta función es la única vía para cargar un resultado.
// result: { home, away, extraTime?, pens?: { home, away } } (goles incluyen la prórroga; los penales van aparte).
function cleanResult(r) {
  const goal = (v, label) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 99) throw new DomainError(`Los goles de ${label} deben ser un entero entre 0 y 99.`, 'BAD_RESULT');
    return n;
  };
  const pens = r.pens ? { home: goal(r.pens.home, 'penales (local)'), away: goal(r.pens.away, 'penales (visitante)') } : null;
  if (pens && pens.home === pens.away) throw new DomainError('Los penales no pueden terminar empatados.', 'BAD_RESULT');
  return { home: goal(r.home, 'local'), away: goal(r.away, 'visitante'), extraTime: !!r.extraTime, pens };
}

function aggregate(tie, matches, current, res) {
  let ga = 0, gb = 0;
  for (const m of matches) {
    const r = m.id === current.id ? res : m.result;
    if (!r) continue;
    const homeIsA = m.homeId === tie.a;
    ga += homeIsA ? r.home : r.away;
    gb += homeIsA ? r.away : r.home;
  }
  return [ga, gb];
}

export function knockoutDecision(state, season, match) {
  if (match.stage !== 'knockout') return null;
  const tie = state.ties.get(match.tieId);
  const rd = roundInfo(season.structure, tie.round);
  if (rd.playoff && match.leg !== 3) return null;
  const others = matchesOfTie(state, tie.id).filter((m) => m.id !== match.id);
  if (others.some((m) => !m.result)) return null;
  const [ga, gb] = match.leg === 3 ? [0, 0] : aggregate(tie, others, { id: null }, null);
  const rule = !tie.third && tie.round === season.structure.rounds.length - 1 ? season.config.finalTieRule : season.config.tieRule;
  return { rule, margin: match.homeId === tie.a ? ga - gb : gb - ga };
}

function validateKnockoutResult(state, season, match, res) {
  const decision = knockoutDecision(state, season, match);
  if (!decision) {
    if (res.extraTime || res.pens) throw new DomainError('Solo el último partido del cruce puede tener prórroga o penales.', 'BAD_RESULT');
    return;
  }
  const { rule, margin } = decision;
  const level = margin + res.home === res.away;
  if (rule === 'none') {
    if (res.extraTime || res.pens) throw new DomainError('Con esta regla no hay prórroga ni penales.', 'BAD_RESULT');
  } else if (rule === 'pens') {
    if (res.extraTime) throw new DomainError('Con esta regla no hay prórroga: se define por penales.', 'BAD_RESULT');
    if (level && !res.pens) throw new DomainError('El cruce quedó empatado: hay que definirlo por penales.', 'BAD_RESULT');
    if (!level && res.pens) throw new DomainError('No hubo empate: no corresponden penales.', 'BAD_RESULT');
  } else {
    if (level && !res.pens) throw new DomainError('El cruce quedó empatado: hay que definirlo por penales después de la prórroga.', 'BAD_RESULT');
    if (!level && res.pens) throw new DomainError('No hubo empate: no corresponden penales.', 'BAD_RESULT');
    if (level && !res.extraTime) throw new DomainError('Antes de los penales se juega la prórroga.', 'BAD_RESULT');
  }
}

function tieOutcome(state, season, tie) {
  const ms = matchesOfTie(state, tie.id);
  if (!ms.length || ms.some((m) => !m.result)) return null;
  const last = ms[ms.length - 1];
  const [ga, gb] = aggregate(tie, last.leg === 3 ? [last] : ms, { id: null }, null);
  const rd = roundInfo(season.structure, tie.round);
  if (ga === gb && rd.playoff && last.leg !== 3) {
    addMatch(state, season, { stage: 'knockout', round: tie.round, matchday: rd.baseMatchday + 2, tieId: tie.id, leg: 3, homeId: last.homeId, awayId: last.awayId, neutral: true });
    return null;
  }
  if (ga !== gb) return { winnerId: ga > gb ? tie.a : tie.b, by: last.result.extraTime ? 'extra' : last.leg === 3 ? 'playoff' : 'goals' };
  if (last.result.pens) return { winnerId: last.result.pens.home > last.result.pens.away ? last.homeId : last.awayId, by: 'pens' };
  return { winnerId: seedOf(season, tie.a) <= seedOf(season, tie.b) ? tie.a : tie.b, by: 'seed' };
}

export function recordMatchResult(state, matchId, result, report = null) {
  const match = state.matches.get(matchId);
  if (!match) throw new DomainError('El partido no existe.', 'MATCH_NOT_FOUND');
  const season = getSeason(state, match.seasonId);
  if (season.status !== 'active') throw new DomainError('La temporada no está en curso.', 'SEASON_NOT_ACTIVE');
  if (match.result) throw new DomainError('Este partido ya tiene resultado.', 'MATCH_DONE');
  const phase = season.structure.phases?.find(p => match.matchday >= p.first && match.matchday <= p.last);
  if (phase?.id === 'closing' && !season.structure.phases[0].finalOrder)
    throw new DomainError('Primero completá el Apertura.', 'OPENING_PENDING');
  const res = cleanResult(result);
  if (match.stage === 'knockout') validateKnockoutResult(state, season, match, res);
  else if (res.extraTime || res.pens) throw new DomainError('En liga y grupos no hay prórroga ni penales.', 'BAD_RESULT');

  match.coaches = [match.homeId,match.awayId].map(id => coachSnapshot(state,id));
  match.result = res;
  match.playedSeq = state.nextSeq();
  if (report) match.report = { ...report, seq: match.playedSeq };
  state.put('matches', match);

  if (match.stage === 'league') {
    if (phase && !phase.finalOrder && seasonMatches(state, season.id)
      .filter(m => m.matchday >= phase.first && m.matchday <= phase.last).every(m => m.result)) {
      phase.finalOrder = seasonStandings(state, season, null, phase.id).map(row => row.teamId);
      awardQualifications(state,season,phase.id,phase.finalOrder);
      if (season.config.titleMode === 'both' || season.config.titleMode === phase.id) {
        const teamId = phase.finalOrder[0];
        phase.award = {teamId, seq:state.nextSeq(), matchId:match.id, coachId:coachSnapshot(state,teamId)?.id ?? null, celebrationPending:true};
      }
      state.put('seasons', season);
      if (phase.id==='opening') syncPreparingSeasons(state);
    }
    if (seasonMatches(state, season.id).every((m) => m.result)) {
      const annual = !phase || (season.config.titleMode ?? 'annual') === 'annual';
      finishSeason(state, season, annual ? seasonStandings(state, season)[0].teamId : null);
    }
  } else if (match.stage === 'group') {
    const groupMatches = seasonMatches(state, season.id).filter((m) => m.stage === 'group');
    if (groupMatches.every((m) => m.result)) fillKnockoutFromGroups(state, season);
  } else {
    const tie = state.ties.get(match.tieId);
    const out = tieOutcome(state, season, tie);
    if (out) settleTie(state, season, tie, out.winnerId, out.by);
  }
  evaluateCoaches(state,season,match);
  if (season.status === 'finished') closeCoachSeason(state,season);
  fillVacancies(state);
  if (season.status === 'active') freeAgentsAfterMatch(state,match);
  coverMatch(state,season,match);
  livesAfterMatch(state,match,season);
  coachLivesAfterMatch(state,match,season);
  retiredToCoaches(state,match,season);
  fansAfterMatch(state,match,season);
  economyAfterMatch(state,match,season);
  clubAfterMatch(state,match,season);
  fanClubsAfterMatch(state,match,season);
  decisionsAfterMatch(state,match);
  marketAfterMatch(state,match);
  youthAfterMatch(state,match,season);
  replaceRetiring(state,match,season);
  return { seasonFinished: season.status === 'finished' };
}

function fillKnockoutFromGroups(state, season) {
  const standings = season.structure.groups.map((_, gi) => seasonStandings(state, season, gi));
  season.finalGroupOrder = standings.map((rows) => rows.map((row) => row.teamId));
  const first = seasonTies(state, season.id).filter((t) => t.round === 0);
  const pick = (slot, seed) => {
    if (!slot) return null;
    const teamId = standings[slot.group][slot.pos - 1].teamId;
    season.structure.seeds[teamId] = seed;
    return teamId;
  };
  for (const tie of first) {
    tie.a = pick(tie.srcA, tie.seedA);
    tie.b = pick(tie.srcB, tie.seedB);
    state.put('ties', tie);
  }
  state.put('seasons', season);
  for (const tie of first) openFirstTie(state, season, tie);
}

// ---------- Próxima temporada: ascensos, descensos y clasificados ----------
// Sugiere los participantes de la siguiente edición a partir de las últimas temporadas terminadas.
// El usuario puede ajustarlos antes de empezar.
export function suggestParticipants(state, competitionId) {
  const comp = getCompetition(state, competitionId);
  if (comp.recopa) return recopaEntrants(state, comp);
  const level = divisionLevel(state, comp.id);
  if (level) {
    const sources = seasonsOf(state,comp.id);
    const current = sources.find(s => s.number === level.number);
    if (current?.status !== 'finished') return {ids:current?.participantIds ?? level.confirmed?.ids ?? [],notes:[]};
    const plan = divisionPreview(state);
    const row = plan.rows.find(r => r.id === comp.id);
    return {ids:row.ids,notes:plan.pending.length ? ['Pendiente de cierre: ' + plan.pending.join(', ')] : ['Propuesta del sistema de divisiones.']};
  }
  const prev = latestFinishedSeason(state, comp.id);
  const notes = [];
  const lastLabelPlaces = new Set(prev?.labelOnlyIds || []);
  let ids = (prev?.participantIds ?? []).filter(id=>!lastLabelPlaces.has(id));
  const table = (season) => seasonStandings(state, season).map((r) => r.teamId);
  const alive = (id) => state.teams.has(id) && !state.teams.get(id).archived;

  if (prev && comp.kind === 'league') {
    const ranking = table(prev);
    const cfg = prev.config;
    const target = cfg.relegateTargetId && state.competitions.get(cfg.relegateTargetId);
    if (cfg.relegateCount > 0) {
      const down = ranking.slice(ranking.length - cfg.relegateCount);
      ids = ids.filter((id) => !down.includes(id));
      notes.push(target && !target.archived ? `Descienden ${down.length} a ${target.name}.` : `Descienden ${down.length} equipos.`);
    }
    if (cfg.relegateCount > 0 && target && !target.archived) {
      // y suben los mejores de esa liga, la misma cantidad
      const targetPrev = latestFinishedSeason(state, target.id);
      if (targetPrev) {
        const lowerRules = targetPrev.config;
        const explicitRoute = (lowerRules.qualifyCount > 0 && lowerRules.qualifyTargetId === comp.id)
          || (lowerRules.secondaryEnabled && lowerRules.secondaryCount > 0 && lowerRules.secondaryTargetId === comp.id);
        if (!explicitRoute) {
        const up = table(targetPrev).slice(0, cfg.relegateCount);
        ids.push(...up.filter((id) => !ids.includes(id)));
        notes.push(`Suben ${up.length} desde ${target.name}.`);
        }
      } else notes.push(`${target.name} todavía no terminó una temporada: no se pueden traer sus ascendidos.`);
    }
    // Sube a otras ligas la misma cantidad que esas ligas descienden hacia ésta
    let offset = 0;
    for (const other of activeCompetitions(state)) {
      if (other.id === comp.id || other.kind !== 'league') continue;
      const otherPrev = latestFinishedSeason(state, other.id);
      const rules = otherPrev?.config ?? other.config;
      if (rules.relegateTargetId !== comp.id || rules.relegateCount < 1) continue;
      const k = rules.relegateCount;
      const up = ranking.slice(offset, offset + k).filter((id) => ids.includes(id));
      offset += k;
      ids = ids.filter((id) => !up.includes(id));
      if (otherPrev) {
        const down = table(otherPrev).slice(-k);
        ids.push(...down.filter((id) => !ids.includes(id)));
        notes.push(`Suben ${up.length} a ${other.name} y bajan ${down.length} desde esa liga.`);
      } else notes.push(`${other.name} todavía no terminó una temporada: no se pueden traer sus descendidos.`);
    }
  }

  const latestDest = seasonsOf(state,competitionId).at(-1);
  const destNumber = latestDest?.status==='setup' ? latestDest.number : (latestDest?.number || 0)+1;
  const lastYearOnly = (latestDest?.status==='setup' ? latestDest.config : comp.config)?.lastYearOnly === true;
  const origins = [];
  const incoming = new Set();
  let hasSource = false;
  for (const source of activeCompetitions(state)) {
    if (source.kind !== 'league' || source.id === comp.id) continue;
    const finished = latestFinishedSeason(state, source.id);
    const rules = finished?.config ?? source.config;
    if (!prev && finished && rules.relegateTargetId === comp.id && rules.relegateCount > 0) {
      ids.push(...table(finished).slice(-rules.relegateCount));
    }
    const editions = seasonsOf(state,source.id);
    const awardsHere = (edition) => (edition.qualificationAwards || []).some(a=>a.targetId===competitionId && a.targetNumber===destNumber);
    // "Clasificación del último año": si la copa se juega cada varios años, solo cuenta la última temporada de cada liga.
    const lastYear = lastYearOnly ? Math.max(0, ...editions.filter(awardsHere).map(yearOf)) : null;
    for (const edition of editions) {
      if (lastYear != null && yearOf(edition) !== lastYear) continue;
      for (const a of edition.qualificationAwards || []) {
        if (a.targetId!==competitionId || a.targetNumber!==destNumber || !alive(a.teamId)) continue;
        incoming.add(a.teamId);
        origins.push({...a,sourceId:source.id,sourceSeasonId:edition.id});
      }
    }
    if (editions.at(-1)?.config.splitSeason && qualificationRoutes(editions.at(-1).config).some(r=>r.targetId===comp.id)) hasSource=true;
    if (finished?.qualificationAwards) continue;
    const routes = [
      [rules.qualifyTargetId, 0, rules.qualifyCount],
      [rules.secondaryTargetId, rules.qualifyCount, rules.secondaryEnabled ? rules.secondaryCount : 0],
    ];
    for (const [target, start, count] of routes) {
      if (target !== comp.id || !count) continue;
      if (!finished) {
        notes.push(source.name + ' todavía no terminó una temporada.');
        continue;
      }
      hasSource = true;
      const eligible = table(finished).slice(0, Math.max(0, finished.participantIds.length - rules.relegateCount));
      const group = eligible.slice(start, start + count).filter(alive);
      group.forEach(teamId => {
        incoming.add(teamId);
        origins.push({teamId,scope:'annual',position:eligible.indexOf(teamId)+1,sourceId:source.id,sourceSeasonId:finished.id,targetId:comp.id,targetNumber:destNumber});
      });
      notes.push('Clasifican ' + group.length + ' desde ' + source.name + '.');
    }
  }
  // Copas que clasifican a esta competición: entra el campeón. Si ya estaba adentro, el cupo pasa al
  // subcampeón o al siguiente de la liga que clasifica acá, según lo que diga cada copa.
  for (const source of activeCompetitions(state)) {
    if (source.kind !== 'knockout' || source.id === comp.id) continue;
    const finished = latestFinishedSeason(state, source.id);
    const rules = finished?.config ?? source.config;
    if (rules.cupTargetId !== comp.id) continue;
    hasSource = true;
    if (!finished?.championId) { notes.push(source.name + ' todavía no terminó una edición.'); continue; }
    // Una copa vieja no vuelve a dar el cupo: tiene que haber terminado después de que empezó la edición anterior.
    const prevTarget = seasonsOf(state, comp.id).filter((x) => x.status !== 'setup').at(-1);
    if (prevTarget && (finished.finishedSeq ?? 0) < (prevTarget.startedSeq ?? 0)) { notes.push(`${source.name} todavía no jugó una edición nueva.`); continue; }
    const inside = (id) => incoming.has(id) || (comp.kind === 'league' && ids.includes(id));
    const add = (teamId, via, extra = {}) => {
      incoming.add(teamId);
      origins.push({ teamId, scope: 'cup', position: 1, via, sourceId: source.id, sourceSeasonId: finished.id, targetId: comp.id, targetNumber: destNumber, ...extra });
    };
    const champ = finished.championId;
    if (alive(champ) && !inside(champ)) { add(champ, 'champion'); notes.push(`Clasifica el campeón de ${source.name}.`); continue; }
    const runnerUp = cupRunnerUp(state, finished);
    if ((rules.cupSlotRule ?? 'runnerUp') === 'runnerUp' && runnerUp && alive(runnerUp) && !inside(runnerUp)) {
      add(runnerUp, 'runnerUp', { championId: champ });
      notes.push(`El campeón de ${source.name} ya estaba clasificado: entra el subcampeón.`);
      continue;
    }
    const next = nextFromLeague(state, comp.id, inside, alive, champ, table);
    if (next) {
      add(next.teamId, 'league', { championId: champ, leagueId: next.leagueId, leaguePosition: next.position });
      notes.push(`El campeón de ${source.name} ya estaba clasificado: el cupo pasa al ${next.position}.º de ${state.competitions.get(next.leagueId)?.name}.`);
    } else notes.push(`El campeón de ${source.name} ya estaba clasificado y no hay a quién pasarle el cupo.`);
  }
  // Copas cuyo tercer puesto clasifica acá: entra el tercero. Si ya estaba adentro, el cuarto (el que perdió ese partido).
  for (const source of activeCompetitions(state)) {
    if (source.kind !== 'knockout' || source.id === comp.id) continue;
    const finished = latestFinishedSeason(state, source.id);
    const rules = finished?.config ?? source.config;
    if (!rules.thirdPlace || rules.thirdPlaceTargetId !== comp.id) continue;
    hasSource = true;
    if (!finished) { notes.push(source.name + ' todavía no terminó una edición.'); continue; }
    const prevTarget = seasonsOf(state, comp.id).filter((x) => x.status !== 'setup').at(-1);
    if (prevTarget && (finished.finishedSeq ?? 0) < (prevTarget.startedSeq ?? 0)) { notes.push(`${source.name} todavía no jugó una edición nueva.`); continue; }
    const tie = seasonTies(state, finished.id).find((t) => t.third);
    if (!tie?.winnerId) { notes.push(`${source.name} no jugó un tercer puesto en su última edición.`); continue; }
    const fourth = tie.a === tie.winnerId ? tie.b : tie.a;
    const inside = (id) => incoming.has(id) || (comp.kind === 'league' && ids.includes(id));
    const pick = [[tie.winnerId, 'third'], [fourth, 'fourth']].find(([id]) => id && alive(id) && !inside(id));
    if (!pick) { notes.push(`El tercero de ${source.name} ya estaba clasificado y no hay a quién pasarle el cupo.`); continue; }
    incoming.add(pick[0]);
    origins.push({ teamId: pick[0], scope: 'cup', position: pick[1] === 'third' ? 3 : 4, via: pick[1], sourceId: source.id, sourceSeasonId: finished.id, targetId: comp.id, targetNumber: destNumber });
    notes.push(pick[1] === 'third' ? `Clasifica el tercero de ${source.name}.` : `El tercero de ${source.name} ya estaba clasificado: entra el cuarto.`);
  }
  if (hasSource || incoming.size) ids = comp.kind === 'league' ? [...new Set([...ids, ...incoming])] : [...incoming];
  return { ids: [...new Set(ids.filter(alive))], notes, origins };
}

// Subcampeón de una copa: el que perdió la final.
export function cupRunnerUp(state, season) {
  if (season.structure?.kind !== 'knockout' || !season.championId) return null;
  const last = (season.structure.rounds?.length ?? 0) - 1;
  const final = seasonTies(state, season.id).find((t) => t.round === last && t.winnerId);
  if (!final) return null;
  return final.a === final.winnerId ? final.b : final.a;
}

// El siguiente de la tabla de una liga que clasifica a esta competición (el primero que no está adentro).
// Se prefiere la liga donde juega el campeón de la copa.
function nextFromLeague(state, targetId, inside, alive, championId, table) {
  const options = [];
  for (const league of activeCompetitions(state)) {
    if (league.kind !== 'league') continue;
    const finished = latestFinishedSeason(state, league.id);
    if (!finished) continue;
    const routes = qualificationRoutes(finished.config).filter((r) => r.targetId === targetId && r.scope === 'annual');
    if (!routes.length) continue;
    const ranking = table(finished).slice(0, Math.max(0, finished.participantIds.length - (finished.config.relegateCount ?? 0)));
    const from = Math.min(...routes.map((r) => r.first)) - 1;
    const teamId = ranking.slice(from).find((id) => alive(id) && !inside(id));
    if (teamId) options.push({ teamId, leagueId: league.id, position: ranking.indexOf(teamId) + 1, home: finished.participantIds.includes(championId) });
  }
  return options.sort((a, b) => b.home - a.home)[0] ?? null;
}

// Apply only changes in automatic suggestions, preserving manual selections between updates.
export function syncPreparingSeasons(state) {
  let changed = false;
  for (const season of state.seasons.values()) {
    if (season.status !== 'setup') continue;
    const level = divisionLevel(state, season.competitionId);
    if (level) {
      if (season.number <= level.number) continue;
      const plan = divisionPreview(state);
      if (plan.pending.length) continue;
      const row = plan.rows.find(r => r.id === level.id);
      if (!season.divisionReasons) {
        season.participantIds = [...row.ids];
        season.selectionBase = [...row.ids];
      }
      season.divisionReasons = row.reasons;
      state.put('seasons',season);
    }
    const proposal = suggestParticipants(state, season.competitionId);
    const next = proposal.ids;
    if (JSON.stringify(season.qualificationOrigins || []) !== JSON.stringify(proposal.origins || [])) {
      season.qualificationOrigins = proposal.origins || [];
      state.put('seasons',season);
      changed=true;
    }
    const previous = new Set(season.selectionBase || []);
    const current = new Set(next);
    if (season.selectionBase && previous.size === current.size && next.every(id => previous.has(id))) continue;
    // Older drafts have no selection baseline. Remove known relegations unless they earned a return.
    if (!season.selectionBase) {
      const prior = latestFinishedSeason(state, season.competitionId);
      if (prior?.config.relegateCount) {
        for (const row of seasonStandings(state, prior).slice(-prior.config.relegateCount)) previous.add(row.teamId);
      }
    }
    const selected = new Set(season.participantIds.filter(id => !previous.has(id) || current.has(id)));
    for (const id of next) {
      if (!previous.has(id)) selected.add(id);
    }
    season.participantIds = [...selected];
    season.selectionBase = next;
    applyLabelPlaces(state,season);
    state.put('seasons', season);
    changed = true;
  }
  return changed;
}

export function confirmDivisions(state, selections, sourceIds) {
  const plan = divisionPreview(state);
  const {rows,pending,errors} = plan;
  if (!rows.length || pending.length || rows.some((r,i)=>r.source?.id !== sourceIds[i]))
    throw new DomainError('Revisá el cierre de las ligas vinculadas.', 'DIVISIONS');
  const issues = [...errors,...selectionIssues(state,rows,selections)];
  if (issues.length) throw new DomainError(issues.join(' '), 'DIVISIONS');
  const labels = rows.map(r => {
    if (r.draft && r.draft.status !== 'setup') throw new DomainError(r.name + ' ya empezó.', 'DIVISIONS');
    let label = 'Temporada ' + (r.number + 1);
    const existing = seasonsOf(state,r.id);
    while (existing.some(s=>s.label.toLowerCase()===label.toLowerCase())) label += ' ·';
    return label;
  });
  for (const [i,row] of rows.entries()) {
    const season = row.draft ?? createSeason(state,row.id,{label:labels[i],participantIds:selections[i]});
    season.participantIds = [...selections[i]];
    season.selectionBase = [...row.ids];
    season.divisionReasons = row.reasons;
    season.divisionCapacity = row.capacity;
    state.put('seasons',season);
  }
  state.meta.divisions = divisionLevels(state).map((l,i)=>({...l,number:l.number+1,confirmed:{ids:[...selections[i]],reasons:rows[i].reasons}}));
  state.touchMeta();
}
