// Panel del año del universo (en Competiciones): qué se está jugando, qué espera y qué terminó,
// con los botones para avanzar todo el año junto y el cierre con campeones, ascensos y descensos.
import { h, toast } from './dom.js';
import { wrappedButton } from './awardsParts.js';
import { app } from './app-context.js';
import { icon } from './icons.js';
import { crest } from './components.js';
import { compEmblem } from './compParts.js';
import { suspendBulletins } from './pressDesk.js';
import { divisionsPanel } from './divisionsPanel.js';
import { performanceMode, devMode } from './settings.js';
import { activeCompetitions, currentMatchday } from '../core/compQueries.js';
import { seasonTitles } from '../core/titles.js';
import { ruleText, startNewYear, yearStatus, yearSummary } from '../core/calendar.js';
import { playYearDate } from '../core/yearRun.js';

const STEP_PAUSE_MS = 90;
const run = { session: null, running: false, stop: false, text: '' };

const compName = (state, id) => state.competitions.get(id)?.name ?? '—';
const totalDays = (season) => season.structure?.kind === 'league' ? season.structure.matchdays : season.structure?.totalMatchdays ?? 0;

function rowDetail(state, row) {
  const { season, status } = row;
  if (status === 'active') {
    const cur = currentMatchday(state, season), total = totalDays(season);
    return { chip: 'En juego', tone: 'live', text: cur ? `Fecha ${cur} de ${total}` : 'Última fecha jugada', progress: total ? ((cur ?? total + 1) - 1) / total : 0 };
  }
  if (status === 'waiting') {
    const names = row.missing.map((t) => (t.phase === 'opening' ? 'el Apertura de ' : '') + compName(state, t.id));
    const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' y ' + names.at(-1) : names[0];
    return { chip: 'Espera', tone: 'wait', text: (names.length > 1 ? 'Arranca cuando terminen ' : 'Arranca cuando termine ') + list };
  }
  if (status === 'ready') return { chip: 'Lista', tone: 'ready', text: 'Arranca con la próxima fecha del año' };
  if (status === 'blocked') return { chip: 'Frenada', tone: 'warn', text: 'No pudo arrancar: ' + season.calendarBlocked };
  if (status === 'finished') {
    const champs = seasonTitles(season).map((t) => state.teams.get(t.championId)?.name).filter(Boolean);
    return { chip: 'Terminada', tone: 'done', text: champs.length ? 'Campeón: ' + [...new Set(champs)].join(' · ') : 'Terminada', progress: 1 };
  }
  return { chip: 'Este año no', tone: 'off', text: ruleText(state, row.rule) };
}

function timeline(state, rows) {
  const uid = state.meta.id;
  return h('ol', { class: 'year-rows' }, rows.map((row) => {
    const d = rowDetail(state, row);
    const href = row.season ? `#/u/${uid}/season/${row.season.id}` : `#/u/${uid}/comp/${row.comp.id}`;
    return h('li', { class: `year-row is-${d.tone}` },
      h('a', { class: 'year-row-link', href },
        compEmblem(state, row.comp, 'sm'),
        h('span', { class: 'year-row-text' }, h('strong', null, row.comp.name), h('small', null, d.text)),
        h('span', { class: `chip year-chip is-${d.tone}` }, d.chip)),
      d.progress != null ? h('span', { class: 'year-bar', 'aria-hidden': 'true' }, h('span', { style: `width:${Math.round(d.progress * 100)}%` })) : null);
  }));
}

async function playDates(session, toEnd) {
  if (run.running) return;
  Object.assign(run, { session, running: true, stop: false, text: 'Jugando…' });
  const hash = location.hash, resume = suspendBulletins(session);
  let dates = 0, last = null;
  try {
    await app.refresh();
    do {
      // En modo rendimiento se juegan varias fechas de corrido (hasta ~¼ de segundo) antes de redibujar y guardar.
      const batch = toEnd && performanceMode();
      last = await session.run((s) => {
        const t0 = performance.now();
        let r;
        do {
          r = playYearDate(s);
          if (r.played) dates++;
        } while (batch && r.played && !r.status.done && r.status.playable && performance.now() - t0 < 250);
        return r;
      });
      run.text = toEnd ? `Simulando el Año ${last.status.year}… ${dates} ${dates === 1 ? 'fecha jugada' : 'fechas jugadas'}` : '';
      if (app.session !== session || location.hash !== hash) break;
      await app.refresh();
      if (!toEnd || (!last.played && !last.started.length) || last.status.done || !last.status.playable) break;
      await new Promise((r) => setTimeout(r, performanceMode() ? 0 : STEP_PAUSE_MS));
    } while (!run.stop);
    if (last && !last.played && !last.started.length && !last.status.done) toast('No hay fechas para jugar: revisá las competiciones frenadas.', 'info');
    for (const b of last?.blocked ?? []) toast(`${compName(session.state, b.compId ?? session.state.seasons.get(b.seasonId)?.competitionId)}: ${b.message}`, 'error');
  } catch (error) {
    toast(error.message || 'No se pudo jugar la fecha.', 'error');
  } finally {
    Object.assign(run, { running: false, stop: false, text: '' });
    resume();
    if (app.session === session && location.hash === hash) app.refresh();
  }
}

async function newYear(session) {
  try {
    const report = await session.run((s) => startNewYear(s));
    for (const note of report.skipped) toast(note, 'info');
    for (const b of report.blocked) toast(`${compName(session.state, b.compId ?? session.state.seasons.get(b.seasonId)?.competitionId)}: ${b.message}`, 'error');
    toast(`¡Arrancó el Año ${yearStatus(session.state).year}!`, 'ok', { sound: 'newgame' });
  } catch (error) { toast(error.message, 'error'); }
  app.refresh();
}

// En el cierre, quien quiera puede mover equipos entre divisiones antes de arrancar el año (opcional).
function divisionsBox() {
  const panel = divisionsPanel(app.session, { adjustOnly: true });
  return panel ? h('details', { class: 'year-divisions' }, h('summary', null, '🔺 Ajustar a mano quién sube y quién baja'), panel) : null;
}

function closing(state, Y) {
  const sum = yearSummary(state, Y);
  const team = (id) => state.teams.get(id);
  return h('div', { class: 'year-closing' },
    h('h3', null, `🏁 Cierre del Año ${Y}`),
    sum.titles.length ? h('ul', { class: 'year-titles' }, sum.titles.map((t) => team(t.teamId) ? h('li', null, icon('crown', 16), crest(state, team(t.teamId), 'sm'),
      h('span', null, h('b', null, team(t.teamId).name), ' · ', compName(state, t.compId), t.label ? ` (${t.label})` : '')) : null)) : null,
    sum.moves.length ? h('ul', { class: 'year-moves' }, sum.moves.map((m) => team(m.teamId) ? h('li', { class: m.up ? 'is-up' : 'is-down' },
      h('span', { 'aria-hidden': 'true' }, m.up ? '⬆️' : '⬇️'), crest(state, team(m.teamId), 'sm'),
      h('span', null, team(m.teamId).name, m.up ? ' asciende' : ' desciende', m.toId ? ' a ' + compName(state, m.toId) : '')) : null)) : null,
    divisionsBox(),
    wrappedButton(app.session, Y),
    h('p', { class: 'muted small' }, 'Antes de seguir podés fichar, cambiar planteles o ajustar las competiciones.'));
}

export function yearPanel(session) {
  const state = session.state;
  if (!activeCompetitions(state).length) return null;
  const status = yearStatus(state);
  if (!status.rows.length) return null;
  const busy = run.running && run.session === session;
  const head = h('div', { class: 'year-head' },
    h('div', null, h('p', { class: 'kicker' }, 'Calendario'), h('h2', null, status.fresh ? 'Tu primer año' : `Año ${status.year}`)),
    h('a', { class: 'btn btn-small', href: `#/u/${state.meta.id}/year` }, '🗓️ Armar el año'));
  let actions;
  if (status.fresh || status.done) {
    actions = h('div', { class: 'actions actions-wrap' },
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => newYear(session) }, icon('whistle', 18), status.fresh ? 'Empezar el Año 1' : `Empezar el Año ${status.year + 1}`));
  } else if (busy) {
    actions = h('div', { class: 'actions actions-wrap' }, h('span', { class: 'muted small', role: 'status' }, run.text),
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => { run.stop = true; } }, '⏸ Pausar'));
  } else {
    actions = h('div', { class: 'actions actions-wrap' },
      h('button', { class: 'btn btn-primary', type: 'button', disabled: !status.playable, onclick: () => playDates(session, false) }, icon('play', 18), 'Jugar la próxima fecha del año'),
      devMode() ? h('button', { class: 'btn', type: 'button', disabled: !status.playable, title: 'Modo desarrollador: juega fecha por fecha hasta que termine el año', onclick: () => playDates(session, true) }, '⏩ Simular hasta fin de año') : null);
  }
  return h('section', { class: 'panel year-panel' }, head,
    status.fresh ? h('p', { class: 'muted' }, 'Las ligas arrancan juntas y cada copa cuando termina lo que la clasifica. En «Armar el año» lo acomodás arrastrando.') : null,
    status.done ? closing(state, status.year) : timeline(state, status.rows),
    actions);
}
