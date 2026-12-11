import { h } from './dom.js';
import { app } from './app-context.js';
import { icon } from './icons.js';
import { runLeagueBatch, leagueBatchRunning } from '../core/leagueBatch.js';
import { activeCompetitions, openSeasonOf, seasonsOf, currentMatchday } from '../core/compQueries.js';
import { suspendBulletins } from './pressDesk.js';

const reports = new WeakMap();

// Cuántas ligas tocaría cada acción, con la misma regla que runLeagueBatch.
function counts(state) {
  let live = 0, idle = 0;
  for (const league of activeCompetitions(state)) {
    if (league.kind !== 'league') continue;
    const season = openSeasonOf(state, league.id);
    if (season?.status === 'active' && currentMatchday(state, season) !== null) live++;
    if (season?.status === 'setup' || !seasonsOf(state, league.id).length) idle++;
  }
  return { live, idle };
}

// Barra "Todas las ligas a la vez": dos botones claros con la cantidad de ligas que afecta cada uno.
export function leagueActions(session) {
  const { live, idle } = counts(session.state);
  // El resultado del último lote se muestra una sola vez: al volver a la pantalla ya no queda colgado.
  const last = reports.get(session);
  reports.delete(session);
  if (!live && !idle && !last) return null;
  const status = h('div', { class: 'league-report', role: 'status' });
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const controls = [
    h('button', { type: 'button', class: 'btn btn-small', disabled: !live || leagueBatchRunning(session), onclick: () => execute('simulate') },
      icon('play', 16), 'Jugar una fecha', h('span', { class: 'qa-count' }, plural(live, 'liga', 'ligas'))),
    h('button', { type: 'button', class: 'btn btn-small', disabled: !idle || leagueBatchRunning(session), onclick: () => execute('start') },
      icon('whistle', 16), 'Arrancar ligas', h('span', { class: 'qa-count' }, plural(idle, 'en espera', 'en espera'))),
  ];
  function draw(report = reports.get(session)) {
    if (report) status.replaceChildren(h('strong', null, report.message), ...report.pending.map(reason => h('div', null, reason)));
  }
  async function execute(action) {
    if (leagueBatchRunning(session)) return;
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
      draw();
      if (app.session === session) await app.refresh();
    }
  }
  draw(last);
  return h('section', { class: 'league-tools' },
    h('span', { class: 'qa-label' }, 'Todas las ligas a la vez'),
    h('div', { class: 'qa-buttons' }, controls), status);
}
