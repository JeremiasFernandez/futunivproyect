// Simulación rápida desde la tabla: se juega la fecha al instante y la tabla se reacomoda con animación
// (los equipos suben y bajan). "Hasta el final" sigue fecha por fecha hasta que termina la temporada.
import { h, toast } from './dom.js';
import { icon } from './icons.js';
import { app } from './app-context.js';
import { motion, devMode } from './settings.js';
import { simulateMatchday } from '../core/simulation.js';
import { currentMatchday, seasonMatches } from '../core/compQueries.js';
import { pinFixtureDate } from './fixtureDate.js';

const STEP_PAUSE_MS = 1100;
const auto = { seasonId: null, running: false };
let busy = false;

function snapshot() {
  const out = new Map();
  const table = document.querySelector('.quick-sim-table table');
  if (!table) return out;
  const top = table.getBoundingClientRect().top;
  for (const tr of table.querySelectorAll('tr[data-team]')) out.set(tr.dataset.team, { y: tr.getBoundingClientRect().top - top, pos: [...tr.parentNode.children].indexOf(tr) });
  return out;
}

function animate(before) {
  const table = document.querySelector('.quick-sim-table table');
  if (!table || !before.size || motion() === 'off') return;
  const top = table.getBoundingClientRect().top;
  for (const tr of table.querySelectorAll('tr[data-team]')) {
    const old = before.get(tr.dataset.team);
    if (!old) continue;
    const pos = [...tr.parentNode.children].indexOf(tr);
    const dy = old.y - (tr.getBoundingClientRect().top - top);
    if (pos !== old.pos) tr.classList.add(pos < old.pos ? 'qs-up' : 'qs-down');
    if (Math.abs(dy) > 1) tr.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }],
      { duration: motion() === 'reduced' ? 250 : 900, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

const stillHere = (hash) => location.hash === hash && app.session;

async function step(seasonId) {
  const before = snapshot();
  await app.session.run((s) => simulateMatchday(s, seasonId));
  const s = app.session.state, season = s.seasons.get(seasonId);
  const next = season?.status === 'active' ? currentMatchday(s, season) : null;
  if (next) pinFixtureDate(s.meta.id, seasonId, next);
  await app.refresh();
  animate(before);
  return !!next;
}

async function run(seasonId, toEnd, button) {
  if (busy) return;
  busy = true;
  if (button) button.disabled = true;
  const hash = location.hash;
  try {
    if (!toEnd) { await step(seasonId); return; }
    auto.seasonId = seasonId; auto.running = true;
    await app.refresh();
    while (auto.running && stillHere(hash)) {
      const more = await step(seasonId);
      if (!more) break;
      await new Promise((r) => setTimeout(r, motion() === 'off' ? 150 : STEP_PAUSE_MS));
    }
  } catch (error) {
    toast(error.message || 'No se pudo simular la fecha.', 'error');
  } finally {
    auto.running = false; auto.seasonId = null; busy = false;
    if (toEnd && stillHere(hash)) app.refresh();
  }
}

export function quickSimBar(state, season) {
  if (season.status !== 'active') return null;
  const day = currentMatchday(state, season);
  if (!day) return null;
  const total = Math.max(...seasonMatches(state, season.id).map((m) => m.matchday));
  const running = auto.running && auto.seasonId === season.id;
  return h('div', { class: 'quick-sim' },
    h('span', { class: 'quick-sim-status muted small', role: 'status' }, running ? `Simulando… fecha ${day} de ${total}` : `Próxima: fecha ${day} de ${total}`),
    h('div', { class: 'quick-sim-actions' },
      running
        ? h('button', { class: 'btn btn-small', type: 'button', onclick: () => { auto.running = false; } }, '⏸ Pausar')
        : [
          h('button', { class: 'btn btn-small btn-primary', type: 'button', title: 'Juega la fecha sin transmisión y reacomoda la tabla', onclick: (e) => run(season.id, false, e.currentTarget) }, icon('play', 16), 'Simular fecha'),
          devMode() ? h('button', { class: 'btn btn-small', type: 'button', title: 'Modo desarrollador: juega fecha por fecha hasta que termine la temporada', onclick: (e) => run(season.id, true, e.currentTarget) }, '⏩ Hasta el final') : null,
        ]));
}
