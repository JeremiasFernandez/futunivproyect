import { h } from './dom.js';
import { mediaBadge, link } from './components.js';

const formatter = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
export const statNumber = (value) => Number.isFinite(value) ? formatter.format(value) : '—';

export const PLAYER_METRICS = [
  ['played', 'PJ', 'Partidos jugados'], ['goals', 'Goles'], ['assists', 'Asistencias'], ['involvement', 'G+A'],
  ['minutes', 'Minutos'], ['rating', 'Nota media'], ['yellows', 'TA', 'Tarjetas amarillas'], ['reds', 'TR', 'Tarjetas rojas'],
  ['penaltiesScored', 'Pen. convertidos'], ['penaltiesMissed', 'Pen. fallados'],
  ['xg', 'xG', 'Goles esperados'], ['shots', 'Tiros'], ['onTarget', 'Al arco', 'Tiros al arco'],
  ['cleanSheets', 'Vallas invictas'], ['saves', 'Atajadas'], ['savePercentage', '% atajadas'],
  ['penaltiesSaved', 'Pen. atajados'], ['media', 'Media actual'],
];
export const TEAM_METRICS = [
  ['played', 'PJ', 'Partidos jugados'], ['won', 'PG', 'Victorias'], ['drawn', 'PE', 'Empates'], ['lost', 'PP', 'Derrotas'],
  ['gf', 'GF', 'Goles a favor'], ['ga', 'GC', 'Goles en contra'], ['gd', 'DG', 'Diferencia de gol'], ['points', 'Puntos'],
  ['goalsAverage', 'GF/PJ'], ['concededAverage', 'GC/PJ'], ['cleanSheets', 'Vallas invictas'],
  ['possession', 'Posesión %'], ['distance', 'Km/PJ'], ['attendance', 'Público/PJ'], ['penaltiesFor', 'Pen. a favor'], ['elo', 'ELO'],
];

export function statsEntityLink(state, id, type, fallback = 'Sin nombre') {
  const player = type === 'players';
  const entity = (player ? state.persons : state.teams).get(id);
  return entity ? link(`#/u/${state.meta.id}/${player ? 'person' : 'team'}/${id}/history`, entity.name) : fallback;
}

export function seasonLink(state, season, tab = 'stats') {
  const name = state.competitions.get(season.competitionId)?.name ?? 'Competición';
  return link(`#/u/${state.meta.id}/season/${season.id}/${tab}`, `${name} · ${season.label}`);
}

export function historyTable(headers, rows, { className = '' } = {}) {
  return h('div', { class: 'table-wrap history-table-wrap', tabindex: '0', 'aria-label': 'Tabla con desplazamiento horizontal' },
    h('table', { class: `history-table ${className}` },
      h('thead', null, h('tr', null, headers.map((title) => h('th', { scope: 'col' }, title)))),
      h('tbody', null, rows.map(([name, ...cells]) => h('tr', null, h('th', { scope: 'row' }, name),
        cells.map((cell) => h('td', null, cell)))))));
}

export function metricTable(rows, columns, nameFor, { label = 'Nombre', sortBy = null } = {}) {
  const list = h('div');
  let metric = sortBy;
  let direction = -1;
  function draw() {
    const optionalCompare = (a, b) => {
      if (!Number.isFinite(a)) return Number.isFinite(b) ? 1 : 0;
      if (!Number.isFinite(b)) return -1;
      return (a - b) * direction;
    };
    const ordered = metric ? rows.slice().sort((a, b) => optionalCompare(a[metric], b[metric])) : rows;
    const headers = columns.map(([key, text, title]) => sortBy === null ? h('span', { title }, text) :
      h('button', { type: 'button', class: 'stat-sort', title: title ?? text, onclick: (event) => {
        direction = metric === key ? -direction : (key === 'concededAverage' ? 1 : -1);
        metric = key;
        draw();
        list.querySelector(`[data-sort="${event.currentTarget.dataset.sort}"]`)?.focus();
      }, dataset: { sort: key } }, text, metric === key ? (direction < 0 ? ' ↓' : ' ↑') : ''));
    const scrollLeft = list.querySelector('.table-wrap')?.scrollLeft ?? 0;
    list.replaceChildren(historyTable([label, ...headers], ordered.map((row) => [nameFor(row), ...columns.map(([key]) => key==='media' && Number.isFinite(row.media)?mediaBadge(row.media):statNumber(row[key]))])));
    list.firstChild.scrollLeft = scrollLeft;
  }
  if (!rows.length) return h('p', { class: 'muted' }, 'Todavía no hay partidos registrados para este período.');
  draw();
  return list;
}
