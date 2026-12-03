import { h } from './dom.js';
import { app } from './app-context.js';
import { runLeagueBatch, leagueBatchRunning } from '../core/leagueBatch.js';
import { suspendBulletins } from './pressDesk.js';

const reports = new WeakMap();
export function leagueActions(session) {
  const menu = h('details', { class: 'league-actions' });
  const status = h('div', { class: 'league-report', role: 'status' });
  const controls = ['simulate', 'start'].map((action, index) => h('button', {
    type: 'button', class: 'btn', disabled: leagueBatchRunning(session), onclick: () => execute(action)
  }, ['Simular una fecha de todas las ligas activas', 'Comenzar todas las ligas inactivas'][index]));
  function draw() {
    const report = reports.get(session);
    if (report) status.replaceChildren(h('strong', null, report.message), ...report.pending.map(reason => h('div', null, reason)));
  }
  async function execute(action) {
    if (leagueBatchRunning(session)) return;
    menu.open = false;
    controls.forEach(button => button.disabled = true);
    const resume = suspendBulletins(session);
    try {
      const report = await runLeagueBatch(session, action, (done, total) => {
        reports.set(session, { message: done + ' de ' + total + ' ligas procesadas', pending: [] });
        draw();
      }, () => app.session === session);
      reports.set(session, report);
    } catch (error) {
      reports.set(session, { message: 'El lote se interrumpió. ' + error.message, pending: [] });
    } finally {
      resume();
      controls.forEach(button => button.disabled = false);
      draw();
      if (app.session === session) await app.refresh();
    }
  }
  menu.append(h('summary', { class: 'btn' }, 'Acciones de ligas ▾'), h('div', { class: 'league-options' }, controls));
  draw();
  return h('section', { class: 'league-tools' }, menu, status);
}
