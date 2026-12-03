import { h } from './dom.js';
import { leaguePointsPerDate } from '../core/statistics.js';

const selectedTeams = new WeakMap();
const COLORS = ['#6ce7bb', '#ffc75f', '#80b9ff', '#f48fa7', '#c7a4ff', '#ffd4a6', '#8de2ff', '#f7ed77'];
const colorAt = (i) => COLORS[i] ?? `hsl(${(i * 137.508) % 360} 85% 72%)`;

export function pointsChart(state, season) {
  const { totalDates, teams, rules } = leaguePointsPerDate(state, season);
  return seriesChart(state, season.id, { totalDates, teams, ticks: Object.values(rules), title: 'Puntos por fecha', axis: 'Puntos obtenidos', unit: 'pts' });
}

export function seriesChart(state, key, { totalDates, teams, ticks, title, axis, unit, reverse = false, labels, names, xAxis = 'Fecha', select = true }) {
  if (!totalDates) return null;
  const dateName = d => labels?.[d-1] ?? `${xAxis} ${d}`;
  const teamName = (id) => names?.get(id) ?? state.teams.get(id)?.name ?? id;
  const ids = [...teams.keys()].sort((a, b) => teamName(a).localeCompare(teamName(b), 'es'));
  const seasons = selectedTeams.get(state) ?? new Map();
  selectedTeams.set(state, seasons);
  const selected = seasons.get(key) ?? new Set([ids.find((id) => teams.get(id).size) ?? ids[0]]);
  seasons.set(key, selected);
  const view = h('div', { class: 'points-view' });
  const label = h('summary');
  const picker = h('details', { class: 'points-picker' }, label,
    h('div', { class: 'points-team-options' }, ids.map((id, i) => {
      const checkbox = h('input', { type: 'checkbox', checked: selected.has(id), onchange: () => {
        if (checkbox.checked) selected.add(id);
        else selected.delete(id);
        draw();
      } });
      return h('label', null, checkbox, h('i', { class: 'points-key', style: `--series:${colorAt(i)}`, 'aria-hidden': true }), teamName(id));
    })));

  function draw() {
    label.textContent = `Equipos para comparar (${selected.size})`;
    const visible = ids.map((id, i) => ({ id, color: colorAt(i), values: teams.get(id) })).filter((s) => selected.has(s.id));
    const legend = h('ul', { class: 'points-legend', 'aria-label': 'Leyenda del gráfico' },
      visible.map((s) => h('li', null, h('i', { class: 'points-key', style: `--series:${s.color}`, 'aria-hidden': true }), teamName(s.id))));
    if (!visible.some((s) => s.values.size)) {
      view.replaceChildren(legend, h('p', { class: 'muted' }, selected.size ? 'Los equipos seleccionados todavía no tienen fechas jugadas.' : 'Elegí uno o más equipos para ver el gráfico.'));
      return;
    }

    const width = Math.max(460, 56 + totalDates * 58);
    const height = 252;
    const range = visible.reduce(([low,high],s) => {
      for (const n of s.values.values()) { low = Math.min(low,n); high = Math.max(high,n); }
      return [low,high];
    }, [Infinity,-Infinity]);
    const min = ticks ? Math.min(0,...ticks) : Math.floor(range[0]);
    const max = Math.max(min+1,ticks ? Math.max(...ticks) : Math.ceil(range[1]));
    const levels = ticks ?? Array.from({length:5},(_,i)=>Math.round(min+(max-min)*i/4));
    const x = (date) => 64 + (date - 1) * (width - 100) / Math.max(1, totalDates - 1);
    const y = (value) => 24 + (reverse ? value - min : max - value) * 174 / (max - min);
    const pointLabel = (s, date, value) => `${teamName(s.id)} · ${dateName(date)} · ${value} ${unit}`;
    const tip = h('p', { class: 'points-tooltip', 'aria-live': 'polite' }, 'Seleccioná un punto para ver su resultado.');
    const ratio = Math.min(2, devicePixelRatio || 1, 8192 / width);
    const canvas = h('canvas', { width: Math.floor(width * ratio), height: Math.floor(height * ratio), style: `width:${width}px;height:${height}px`, 'aria-hidden': true });
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.font = '12px system-ui';
    for (const score of [...new Set([min, max, ...levels])].sort((a, b) => a - b)) {
      ctx.strokeStyle = '#36527d';
      ctx.beginPath();
      ctx.moveTo(48, y(score));
      ctx.lineTo(width - 20, y(score));
      ctx.stroke();
      ctx.fillStyle = '#c6d7ed';
      ctx.textAlign = 'right';
      ctx.fillText(String(score), 42, y(score) + 4);
    }
    const dates = Array.from({ length: totalDates }, (_, i) => i + 1);
    ctx.textAlign = 'center';
    for (const date of dates) {
      ctx.fillStyle = '#cfddf2';
      ctx.fillText(labels ? String(date) : dateName(date), x(date), 222);
    }
    const marks = new Map();
    for (const s of visible) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      let previous = null;
      for (const date of dates) {
        if (!s.values.has(date)) { previous = null; continue; }
        const value = s.values.get(date);
        if (previous === null) ctx.moveTo(x(date), y(value));
        else ctx.lineTo(x(date), y(value));
        previous = date;
        const key = `${date}:${value}`;
        if (!marks.has(key)) marks.set(key, []);
        marks.get(key).push({ s, date, value });
      }
      ctx.stroke();
    }
    const plot = h('div', { class: 'points-plot', style: `width:${width}px;height:${height}px` }, canvas);
    for (const entries of marks.values()) {
      const { s, date, value } = entries[0];
      const info = entries.length === 1 ? pointLabel(s, date, value)
        : `${dateName(date)} · ${value} ${unit} · ${entries.map((entry) => teamName(entry.s.id)).join(', ')}`;
      const show = () => { tip.textContent = info; };
      const colors = entries.map((entry, i) => `${entry.s.color} ${100 * i / entries.length}% ${100 * (i + 1) / entries.length}%`);
      plot.append(h('button', { class: 'points-mark', type: 'button', title: info, 'aria-label': info,
        dataset: { date: String(date), points: String(value) }, style: `left:${x(date)}px;top:${y(value)}px;--series:${s.color}`,
        onpointerenter: show, onfocus: show, onclick: show },
      h('span', { 'aria-hidden': true, style: entries.length > 1 ? `background:conic-gradient(${colors.join(',')})` : null },
        entries.length > 1 ? String(entries.length) : '')));
    }
    const table = h('details', { class: 'points-data' }, h('summary', null, 'Ver datos del gráfico'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'history-table' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, xAxis), visible.map((s) => h('th', { scope: 'col' }, teamName(s.id))))),
        h('tbody', null, dates.map((date) => h('tr', null, h('th', { scope: 'row' }, dateName(date)),
          visible.map((s) => h('td', null, s.values.has(date) ? s.values.get(date) : '—'))))))));
    view.replaceChildren(legend, tip, h('span', { class: 'points-axis' }, axis),
      h('div', { class: 'points-scroll', tabindex: '0', 'aria-label': title }, plot),
      h('p', { class: 'field-hint' }, `${xAxis} · Los espacios vacíos indican que no hay un valor registrado.`), table);
  }
  draw();
  return h('section', { class: 'panel points-panel' }, h('h2', null, title), select ? picker : null, view);
}
