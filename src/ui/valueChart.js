import { h } from './dom.js';
import { money } from '../core/economy.js';
import { valueHistory } from '../core/marketValue.js';

// Gráfico del valor de mercado de un jugador a lo largo del tiempo (una sola línea).
// Los pases se marcan con un punto; al pasar el mouse (o tocar) se ve el valor de cada momento.

const SVG = 'http://www.w3.org/2000/svg';
const W = 640, H = 220, PAD = { l: 64, r: 16, t: 16, b: 30 };

function el(tag, attrs = {}, ...kids) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs ?? {})) if (v != null) node.setAttribute(k, v);
  for (const k of kids) if (k) node.append(k);
  return node;
}

// Tres o cuatro marcas "redondas" para el eje del valor.
function ticks(max) {
  const raw = max / 3;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw);
  const out = [0];
  while (out.at(-1) < max) out.push(out.at(-1) + step); // la última marca queda por encima del máximo
  return out;
}

export function valueChart(state, person) {
  const points = valueHistory(person);
  if (points.length < 2) return null;
  const top = ticks(Math.max(...points.map((p) => p.v)) * 1.08);
  const maxV = top.at(-1) || 1;
  const n = points.length;
  const x = (i) => PAD.l + (i / (n - 1)) * (W - PAD.l - PAD.r);
  const y = (v) => H - PAD.b - (v / maxV) * (H - PAD.t - PAD.b);

  const grid = top.map((v) => el('g', null,
    el('line', { x1: PAD.l, x2: W - PAD.r, y1: y(v), y2: y(v), class: 'vc-grid' }),
    el('text', { x: PAD.l - 8, y: y(v) + 4, class: 'vc-axis', 'text-anchor': 'end' }, document.createTextNode(money(v)))));
  // Un rótulo por año, donde empieza.
  const years = points.map((p, i) => (i === 0 || p.y !== points[i - 1].y ? el('text', { x: x(i), y: H - 8, class: 'vc-axis', 'text-anchor': i === 0 ? 'start' : 'middle' }, document.createTextNode(`Año ${p.y}`)) : null));
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const moves = points.map((p, i) => (p.t !== undefined ? el('circle', { cx: x(i), cy: y(p.v), r: 5, class: 'vc-move' }) : null));
  const peakIndex = points.reduce((b, p, i) => (p.v > points[b].v ? i : b), 0);
  const peak = el('text', { x: Math.min(Math.max(x(peakIndex), PAD.l + 40), W - PAD.r - 40), y: Math.max(y(points[peakIndex].v) - 10, 12), class: 'vc-label', 'text-anchor': 'middle' },
    document.createTextNode(`Máximo: ${money(points[peakIndex].v)}`));

  const cross = el('line', { y1: PAD.t, y2: H - PAD.b, class: 'vc-cross', visibility: 'hidden' });
  const dot = el('circle', { r: 5, class: 'vc-dot', visibility: 'hidden' });
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'vc-svg', role: 'img', 'aria-label': `Valor de mercado de ${person.name} a lo largo del tiempo` },
    ...grid, ...years, el('path', { d: path, class: 'vc-line' }), ...moves, peak, cross, dot);

  const tip = h('div', { class: 'vc-tip', hidden: true });
  const wrap = h('div', { class: 'vc-wrap' }, svg, tip);
  const show = (clientX) => {
    const box = svg.getBoundingClientRect();
    const sx = ((clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.round(((sx - PAD.l) / (W - PAD.l - PAD.r)) * (n - 1))));
    const p = points[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(p.v)); dot.setAttribute('visibility', 'visible');
    const to = p.t !== undefined ? state.teams.get(p.t)?.name : null;
    tip.textContent = '';
    tip.append(h('strong', null, money(p.v)), h('span', null, ` · Año ${p.y}`));
    if (to) tip.append(h('div', null, p.f ? `Pase a ${to} por ${money(p.f)}` : `Llegó a ${to}`));
    tip.hidden = false;
    const left = (x(i) / W) * box.width;
    tip.style.left = `${Math.min(Math.max(left, 70), box.width - 70)}px`;
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
  svg.addEventListener('pointermove', (e) => show(e.clientX));
  svg.addEventListener('pointerdown', (e) => show(e.clientX));
  svg.addEventListener('pointerleave', hide);

  const first = points[0].v, last = points.at(-1).v;
  const change = first ? Math.round((last / first - 1) * 100) : 0;
  const rows = points.filter((p, i) => p.t !== undefined || i === n - 1 || i === 0 || i === peakIndex);
  return h('section', { class: 'panel value-chart' },
    h('div', { class: 'panel-head' }, h('h2', null, 'Valor de mercado'),
      h('span', { class: 'muted small' }, `Hoy ${money(last)} · ${change >= 0 ? '+' : ''}${change} % desde Año ${points[0].y}`)),
    wrap,
    h('p', { class: 'vc-legend muted small' }, h('i', { class: 'vc-key' }), 'Pase o préstamo'),
    h('details', { class: 'vc-table' }, h('summary', null, 'Ver como tabla'),
      h('table', { class: 'table' }, h('thead', null, h('tr', null, h('th', null, 'Año'), h('th', null, 'Valor'), h('th', null, 'Qué pasó'))),
        h('tbody', null, rows.map((p) => h('tr', null, h('td', null, `Año ${p.y}`), h('td', null, money(p.v)),
          h('td', null, p.t !== undefined ? `${p.f ? `Pase por ${money(p.f)}` : 'Llegó'} a ${state.teams.get(p.t)?.name ?? '—'}` : p === points[peakIndex] ? 'Su valor más alto' : '')))))));
}
