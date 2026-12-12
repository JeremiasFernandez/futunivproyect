import { activeCompetitions, seasonsOf, openSeasonOf, currentMatchday } from './compQueries.js';
import { qualificationRoutes } from './qualification.js';
import { createSeason, startSeason, confirmDivisions } from './seasons.js';
import { divisionLevels, divisionPreview } from './divisions.js';
import { yearOf, currentYear as universeYear } from './years.js';
import { seasonTitles } from './titles.js';
import { DomainError } from './errors.js';
import { contractsYearTick } from './transferMarket.js';

// ---------- Calendario del año ----------
// Cada competición dice cuándo arranca dentro del año del universo:
//   year   → al empezar el año (las ligas, en simultáneo);
//   after  → cuando terminan otras (la Supercopa tras el Apertura, la Copa tras la liga, la Recopa al final);
//   manual → fuera del calendario: se arranca a mano, como siempre.
// Sin regla guardada (comp.calendar), el juego la deduce de cómo se clasifica a cada competición.
// Todas las competiciones en juego avanzan una fecha a la vez; al terminar el año, se espera al usuario.

export const CALENDAR_STARTS = { auto: 'Automático', year: 'Al empezar el año', after: 'Cuando termina otra', manual: 'A mano (fuera del calendario)' };

const alive = (state, id) => { const c = state.competitions.get(id); return !!c && !c.archived; };
const lastConfig = (state, comp) => (openSeasonOf(state, comp.id) ?? seasonsOf(state, comp.id).at(-1))?.config ?? comp.config;

// De qué competiciones sale cada equipo de esta: ligas que clasifican, copas que dan su cupo, fuentes de la recopa.
export function feedersOf(state, comp) {
  if (comp.recopa) return comp.recopa.sourceIds.filter((id) => alive(state, id)).map((id) => ({ id, phase: null }));
  const out = [];
  for (const other of activeCompetitions(state)) {
    if (other.id === comp.id) continue;
    const cfg = lastConfig(state, other);
    if (other.kind === 'league') {
      const routes = qualificationRoutes(cfg).filter((r) => r.targetId === comp.id);
      if (routes.length) out.push({ id: other.id, phase: routes.every((r) => r.scope === 'opening') ? 'opening' : null });
    } else if (cfg.cupTargetId === comp.id || (cfg.thirdPlace && cfg.thirdPlaceTargetId === comp.id)) out.push({ id: other.id, phase: null });
  }
  return out;
}

// La regla vigente de una competición: { start, after: [{id, phase}], auto }.
export function calendarRule(state, comp) {
  const saved = comp.calendar;
  if (saved?.start === 'manual' || saved?.start === 'year') return { start: saved.start, after: [], auto: false };
  if (saved?.start === 'after') {
    const after = (saved.after ?? []).filter((t) => alive(state, t.id) && t.id !== comp.id);
    if (after.length) return { start: 'after', after, auto: false };
  }
  if (comp.kind === 'league' && !comp.recopa) return { start: 'year', after: [], auto: true };
  const after = feedersOf(state, comp).filter((t) => state.competitions.get(t.id)?.kind === 'league' || !feedersOf(state, state.competitions.get(t.id)).some((x) => x.id === comp.id));
  return after.length ? { start: 'after', after, auto: true } : { start: 'year', after: [], auto: true };
}

export function ruleText(state, rule) {
  if (rule.start === 'manual') return 'A mano';
  if (rule.start === 'year') return 'Al empezar el año';
  const names = rule.after.map((t) => (t.phase === 'opening' ? 'el Apertura de ' : '') + (state.competitions.get(t.id)?.name ?? '—'));
  return 'Cuando ' + (names.length > 1 ? 'terminan ' + names.slice(0, -1).join(', ') + ' y ' + names.at(-1) : 'termina ' + names[0]);
}

// value: 'auto' | 'year' | 'manual' | 'after:<compId>' | 'after:<compId>:opening'
export function setCalendarRule(state, compId, value) {
  const comp = state.competitions.get(compId);
  if (!comp) throw new DomainError('La competición no existe.', 'COMP_NOT_FOUND');
  if (value === 'auto') delete comp.calendar;
  else if (value === 'year' || value === 'manual') comp.calendar = { start: value };
  else {
    const [, id, phase] = String(value).split(':');
    if (!alive(state, id) || id === compId) throw new DomainError('Elegí otra competición.', 'BAD_CALENDAR');
    if (wouldLoop(state, compId, id)) throw new DomainError(`${state.competitions.get(id).name} ya espera a ${comp.name}: se esperarían entre las dos.`, 'CALENDAR_LOOP');
    comp.calendar = { start: 'after', after: [{ id, phase: phase === 'opening' ? 'opening' : null }] };
  }
  state.put('competitions', comp);
}

export const calendarComps = (state) => activeCompetitions(state).filter((c) => calendarRule(state, c).start !== 'manual');

// El año en juego según el calendario (las competiciones a mano no lo mueven).
export function currentYear(state) {
  const seasons = calendarComps(state).flatMap((c) => seasonsOf(state, c.id));
  if (!seasons.length) return universeYear(state);
  const open = seasons.filter((s) => s.status !== 'finished');
  return Math.max(...(open.length ? open : seasons).map(yearOf));
}

// La edición de una competición en el año Y (la última, si hubo más de una).
const seasonIn = (state, compId, Y) => seasonsOf(state, compId).filter((s) => yearOf(s) === Y).at(-1) ?? null;

// ¿Ya terminó lo que esta competición espera? Una competición que no se juega este año no frena a nadie.
function triggerDone(state, t, Y) {
  const s = seasonIn(state, t.id, Y);
  if (!s) {
    if (openSeasonOf(state, t.id)) return false;
    const comp = state.competitions.get(t.id);
    return !(comp && joinsYear(state, comp, calendarRule(state, comp), Y));
  }
  if (s.status === 'finished') return true;
  return t.phase === 'opening' && !!s.structure?.phases?.[0]?.finalOrder;
}

function tryStart(state, season, report) {
  try {
    startSeason(state, season.id);
    delete season.calendarBlocked;
    state.put('seasons', season);
    report.started.push(season.id);
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    season.calendarBlocked = error.message;
    state.put('seasons', season);
    report.blocked.push({ seasonId: season.id, message: error.message });
  }
}

// Una competición que espera y todavía no tiene temporada este año (por ejemplo, la Supercopa de una plantilla):
// es parte del año si algo de lo que espera se juega este año. Su temporada se crea cuando le toca.
const joinsYear = (state, comp, rule, Y) => rule.start === 'after' && !openSeasonOf(state, comp.id) && !seasonIn(state, comp.id, Y)
  && rule.after.some((t) => seasonIn(state, t.id, Y));

function createIn(state, comp, Y, report) {
  try {
    const season = createSeason(state, comp.id);
    season.year = Y;
    state.put('seasons', season);
    return season;
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    report.blocked.push({ compId: comp.id, message: error.message });
    return null;
  }
}

// La competición arranca si le toca: crea su temporada si hace falta. Devuelve la temporada que sigue esperando.
function startIfDue(state, comp, rule, Y, report, create = true) {
  let season = openSeasonOf(state, comp.id);
  const due = rule.start === 'year' || rule.after.every((t) => triggerDone(state, t, Y));
  if (!season) {
    if (!create || !due || !joinsYear(state, comp, rule, Y)) return null;
    season = createIn(state, comp, Y, report);
    if (!season) return null;
  }
  if (season.status !== 'setup' || yearOf(season) !== Y) return null;
  if (due) { tryStart(state, season, report); return null; }
  return season;
}

// Arranca lo que ya puede arrancar en el año: las que esperan y ya terminó lo que esperaban.
// Si nada está en juego y todavía hay competiciones esperando (una cadena rota o circular), arrancan igual.
export function startTriggered(state, Y = currentYear(state), report = { started: [], blocked: [] }) {
  const waiting = [];
  for (const comp of calendarComps(state)) {
    const season = startIfDue(state, comp, calendarRule(state, comp), Y, report);
    if (season) waiting.push(season);
  }
  const playing = calendarComps(state).some((c) => openSeasonOf(state, c.id)?.status === 'active');
  if (!playing && waiting.length && !report.forced) {
    report.forced = true;
    for (const season of waiting) if (season.status === 'setup') tryStart(state, season, report);
  }
  return report;
}

// Después de cada partido: si terminó una temporada (o su Apertura), arranca lo que la esperaba y ya estaba armado.
// Las temporadas que faltan crear las arma la próxima fecha del año (playYearDate), no un partido suelto.
export function calendarAfterMatch(state, seasonId) {
  const season = state.seasons.get(seasonId);
  if (!season) return null;
  const opening = season.structure?.phases?.[0];
  const openingNow = opening?.finalOrder && !season.calendarOpeningDone;
  if (season.status !== 'finished' && !openingNow) return null;
  if (openingNow) { season.calendarOpeningDone = true; state.put('seasons', season); }
  const comp = state.competitions.get(season.competitionId);
  if (!comp || calendarRule(state, comp).start === 'manual') return null;
  const Y = yearOf(season);
  const report = { started: [], blocked: [], forced: true };
  for (const other of calendarComps(state)) {
    const rule = calendarRule(state, other);
    if (rule.start === 'after' && rule.after.some((t) => t.id === comp.id)) startIfDue(state, other, rule, Y, report, false);
  }
  return report;
}

// ---------- Estado del año ----------
// Cada competición del calendario en el año en curso:
//   active (en juego) · ready (armada, arranca con el año) · waiting (espera a otra) · blocked (no pudo arrancar)
//   finished · none (no se juega este año).
export function yearStatus(state) {
  const Y = currentYear(state);
  const rows = calendarComps(state).map((comp) => {
    const rule = calendarRule(state, comp);
    const open = openSeasonOf(state, comp.id);
    const season = open && yearOf(open) <= Y ? open : seasonIn(state, comp.id, Y);
    let status = 'none';
    if (season?.status === 'active') status = 'active';
    else if (season?.status === 'finished') status = 'finished';
    else if (season?.status === 'setup') {
      const missing = rule.start === 'after' ? rule.after.filter((t) => !triggerDone(state, t, Y)) : [];
      status = missing.length ? 'waiting' : season.calendarBlocked ? 'blocked' : 'ready';
      return { comp, rule, season, status, missing };
    }
    if (status === 'none' && joinsYear(state, comp, rule, Y)) {
      const missing = rule.after.filter((t) => !triggerDone(state, t, Y));
      return { comp, rule, season: null, status: missing.length ? 'waiting' : 'ready', missing };
    }
    return { comp, rule, season, status, missing: [] };
  });
  const fresh = !rows.some((r) => r.season || r.status !== 'none');
  // Terminado: no queda nada en juego ni esperando. Lo que no pudo arrancar no frena el cierre (se avisa).
  const done = !fresh && rows.some((r) => r.status === 'finished') && rows.every((r) => ['finished', 'none', 'blocked'].includes(r.status));
  const playable = rows.some((r) => r.status === 'ready' || (r.status === 'active' && currentMatchday(state, r.season) !== null));
  return { year: Y, rows, fresh, done, playable };
}

// ---------- Cierre del año ----------
export function yearSummary(state, Y) {
  const seasons = [...state.seasons.values()].filter((s) => yearOf(s) === Y && alive(state, s.competitionId));
  const titles = seasons.flatMap((s) => seasonTitles(s).map((t) => ({ compId: s.competitionId, seasonId: s.id, label: t.tournament ?? null, teamId: t.championId })))
    .filter((t) => t.teamId);
  const moves = [];
  const levels = divisionLevels(state);
  if (levels.length) {
    const plan = divisionPreview(state);
    if (!plan.pending.length) for (const row of plan.rows) for (const [teamId, reason] of Object.entries(row.reasons)) {
      if (reason.startsWith('Asciende')) moves.push({ teamId, up: true, toId: row.id });
      else if (reason.startsWith('Desciende')) moves.push({ teamId, up: false, toId: row.id });
    }
  } else {
    for (const s of seasons) {
      const cfg = s.config, comp = state.competitions.get(s.competitionId);
      if (comp?.kind !== 'league' || s.status !== 'finished' || !cfg.relegateCount || !s.finalOrder) continue;
      const k = cfg.relegateCount, target = cfg.relegateTargetId && alive(state, cfg.relegateTargetId) ? cfg.relegateTargetId : null;
      s.finalOrder.slice(-k).forEach((teamId) => moves.push({ teamId, up: false, fromId: comp.id, toId: target }));
      const lower = target && seasonIn(state, target, Y);
      if (lower?.status === 'finished' && lower.finalOrder) lower.finalOrder.slice(0, k).forEach((teamId) => moves.push({ teamId, up: true, fromId: target, toId: comp.id }));
    }
  }
  return { year: Y, titles, moves };
}

// ---------- Año nuevo ----------
// Arma las temporadas del año que viene (con ascensos, descensos y clasificados) y arranca las que van al empezar.
export function startNewYear(state) {
  const status = yearStatus(state);
  if (!status.fresh && !status.done) throw new DomainError(`Todavía se está jugando el Año ${status.year}.`, 'YEAR_OPEN');
  const report = { started: [], blocked: [], created: [], skipped: [] };
  if (!status.fresh && divisionLevels(state).length) {
    const plan = divisionPreview(state);
    const already = plan.rows.every((r) => r.draft);
    if (!plan.pending.length && !plan.errors.length && !already) {
      try { confirmDivisions(state, plan.rows.map((r) => r.ids), plan.rows.map((r) => r.source?.id)); }
      catch (error) { if (!(error instanceof DomainError)) throw error; report.skipped.push('Divisiones: ' + error.message); }
    }
  }
  for (const comp of calendarComps(state)) {
    if (openSeasonOf(state, comp.id)) continue;
    try { report.created.push(createSeason(state, comp.id).id); }
    catch (error) { if (!(error instanceof DomainError)) throw error; report.skipped.push(comp.name + ': ' + error.message); }
  }
  const open = calendarComps(state).map((c) => openSeasonOf(state, c.id)).filter(Boolean);
  const Y = Math.max(...open.map(yearOf), status.fresh ? 1 : status.year + 1);
  // Lo que quedó armado sin jugarse el año pasado pasa al año nuevo.
  for (const season of open) if (season.status === 'setup' && yearOf(season) < Y) { season.year = Y; delete season.calendarBlocked; state.put('seasons', season); }
  startTriggered(state, Y, report);
  report.contracts = contractsYearTick(state); // vencen contratos y arrancan las charlas de renovación
  state.meta.calendarYear = Y;
  state.touchMeta();
  return report;
}

// ---------- Armado del año (tablero) ----------
// Etapa de cada competición en el año: 0 = arranca con el año, 1 = espera a una de la etapa 0, y así.
// Las que van a mano quedan afuera (etapa null).
export function calendarStages(state) {
  const depth = new Map();
  const visit = (comp, seen = new Set()) => {
    if (depth.has(comp.id)) return depth.get(comp.id);
    const rule = calendarRule(state, comp);
    if (rule.start === 'manual') { depth.set(comp.id, null); return null; }
    if (rule.start === 'year') { depth.set(comp.id, 0); return 0; }
    if (seen.has(comp.id)) return 0;
    seen.add(comp.id);
    let d = 0;
    for (const t of rule.after) {
      const other = state.competitions.get(t.id);
      const od = other ? visit(other, seen) : null;
      d = Math.max(d, (od ?? -1) + 1);
    }
    depth.set(comp.id, d);
    return d;
  };
  for (const comp of activeCompetitions(state)) visit(comp);
  return depth;
}

// ¿Esperar a targetId haría un círculo? (target ya espera, directa o indirectamente, a compId)
export function wouldLoop(state, compId, targetId) {
  const stack = [targetId], seen = new Set();
  while (stack.length) {
    const id = stack.pop();
    if (id === compId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    const comp = state.competitions.get(id);
    if (comp) stack.push(...calendarRule(state, comp).after.map((t) => t.id));
  }
  return false;
}
