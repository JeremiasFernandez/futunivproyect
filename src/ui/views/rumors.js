import { h } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell, transferTabs } from '../shell.js';
import { emptyState, crest, avatar, personLink, teamLink, roleLabel } from '../components.js';
import { infoTip } from '../infoTip.js';
import { allRumors, liveRumors, marketTick, RUMOR_LEVELS } from '../../core/rumors.js';
import { marketOn } from '../../core/transferMarket.js';
import { money } from '../../core/economy.js';
import { activeStintOf } from '../../core/selectors.js';

// Tablero de rumores: cada jugador (o DT) con líneas hacia los clubes que lo quieren.
// La línea dice el nivel: 1 gris punteada · 2 celeste · 3 naranja · 4 dorada.

const view = { level: 1, kind: 'all', team: '', limit: 24, open: null };
const KINDS = { all: 'Todo', buy: 'Compras', loan: 'Préstamos', coach: 'DT' };
const KIND_ICON = { buy: '💰', loan: '🔁', coach: '📋', noise: '👀' };
const SVG = 'http://www.w3.org/2000/svg';

const set = (patch) => { Object.assign(view, patch); app.refresh(); };

function matches(r) {
  if (r.level < view.level) return false;
  if (view.kind !== 'all' && (view.kind === 'buy' ? r.kind !== 'buy' && r.kind !== 'noise' : r.kind !== view.kind)) return false;
  if (view.team && r.teamId !== view.team && r.fromTeamId !== view.team) return false;
  return true;
}

// Agrupa por persona; ordena por el rumor más avanzado y, a igual nivel, por el más reciente.
function groups(state) {
  const by = new Map();
  for (const r of liveRumors(state)) {
    if (!matches(r) || !state.persons.get(r.personId)) continue;
    if (!by.has(r.personId)) by.set(r.personId, []);
    by.get(r.personId).push(r);
  }
  return [...by.entries()].map(([personId, list]) => ({ personId, list: list.sort((a, b) => b.level - a.level),
    top: Math.max(...list.map((r) => r.level)), last: Math.max(...list.map((r) => r.moved)) }))
    .sort((a, b) => b.top - a.top || b.list.length - a.list.length || b.last - a.last);
}

const ago = (state, t) => {
  const d = Math.round((marketTick(state) - t) / Math.max(1, state.teams.size / 2));
  return d <= 0 ? 'en esta fecha' : d === 1 ? 'hace 1 fecha' : `hace ${d} fechas`;
};

// La "constelación": la persona en el centro y los clubes alrededor, unidos por líneas.
function constellation(state, g) {
  const n = g.list.length;
  const W = 260, H = n <= 2 ? 96 : 190, cx = n === 1 ? W * 0.2 : W / 2, cy = H / 2;
  const spots = g.list.map((r, i) => {
    // 1 o 2 clubes: en línea a los costados. Más: en ronda alrededor.
    const a = n === 1 ? 0 : n === 2 ? i * Math.PI : -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const rx = n === 1 ? W * 0.6 : 100, ry = n <= 2 ? 0 : 66;
    return { r, x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry };
  });
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'rumor-lines');
  svg.setAttribute('aria-hidden', 'true');
  for (const s of spots) {
    const line = document.createElementNS(SVG, 'line');
    for (const [k, v] of Object.entries({ x1: cx, y1: cy, x2: s.x, y2: s.y })) line.setAttribute(k, v);
    line.setAttribute('class', `rumor-line lv-${s.r.kind === 'noise' ? 'noise' : s.r.level}`);
    // Del nivel 2 en adelante, solo flechitas hacia el club (tantas como el nivel). El nivel 1 y el humo, punteados.
    if (s.r.kind !== 'noise' && s.r.level >= 2) svg.append(chevrons(cx, cy, s.x, s.y, s.r.level));
    else svg.append(line);
  }
  const person = state.persons.get(g.personId);
  return h('div', { class: 'rumor-map', style: `aspect-ratio:${W}/${H}` }, svg,
    h('div', { class: 'rumor-node rumor-person', style: `left:${(cx / W) * 100}%;top:${(cy / H) * 100}%` }, avatar(state, person, 'sm')),
    spots.map((s) => {
      const t = state.teams.get(s.r.teamId);
      return h('div', { class: `rumor-node rumor-club lv-${s.r.level}`, style: `left:${(s.x / W) * 100}%;top:${(s.y / H) * 100}%`,
        title: `${t?.name ?? ''} · ${RUMOR_LEVELS[s.r.level].label}` }, t ? crest(state, t, 'sm') : null, h('b', { class: 'rumor-lv' }, s.r.level));
    }));
}

function chevrons(x1, y1, x2, y2, count) {
  const g = document.createElementNS(SVG, 'g');
  g.setAttribute('class', `rumor-chevrons lv-${count}`);
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.hypot(x2 - x1, y2 - y1);
  const size = 11, gap = 17;
  // Centradas en el tramo libre de la línea (entre el avatar y el escudo).
  const mid = len / 2, start = mid - ((count - 1) * gap) / 2;
  for (let i = 0; i < count; i++) {
    const d = start + i * gap;
    const px = x1 + Math.cos(ang) * d, py = y1 + Math.sin(ang) * d;
    const pts = [[-size / 2, -size], [size / 2, 0], [-size / 2, size]].map(([u, v]) =>
      `${(px + u * Math.cos(ang) - v * Math.sin(ang)).toFixed(1)},${(py + u * Math.sin(ang) + v * Math.cos(ang)).toFixed(1)}`).join(' ');
    const c = document.createElementNS(SVG, 'polyline');
    c.setAttribute('points', pts);
    g.append(c);
  }
  return g;
}

function detail(state, g) {
  return h('ul', { class: 'rumor-detail' }, g.list.map((r) => {
    return h('li', null,
      h('span', { class: `rumor-pill lv-${r.kind === 'noise' ? 'noise' : r.level}` }, `${r.level} · ${RUMOR_LEVELS[r.level].short}`),
      ' ', KIND_ICON[r.kind] ?? '', ' ', teamLink(state, r.teamId), ` ${r.note}`,
      r.kind === 'coach' && r.fee ? h('small', { class: 'muted' }, ` · indemnización ${money(r.fee)}`)
        : r.fee && r.level >= 3 ? h('small', { class: 'muted' }, ` · se habla de ${money(r.fee)}`) : null,
      r.kind === 'noise' ? h('small', { class: 'muted' }, ' · puede ser humo') : null,
      r.pending || (r.level >= 4 && r.kind !== 'coach') ? h('small', { class: 'rumor-wait' }, ' · espera tu OK en Pedidos') : null,
      h('small', { class: 'muted' }, ` · ${ago(state, r.moved)}`));
  }));
}

function card(state, g) {
  const person = state.persons.get(g.personId);
  const st = activeStintOf(state, person.id);
  const open = view.open === g.personId;
  const rivals = g.list.filter((r) => r.kind === 'buy' && r.level >= 2).length;
  return h('article', { class: `panel rumor-card top-${g.top}${open ? ' is-open' : ''}` },
    h('header', { class: 'rumor-head' },
      h('div', null, h('strong', null, personLink(state, person.id)),
        h('div', { class: 'muted small' }, roleLabel(person), ' · ', st ? teamLink(state, st.teamId) : 'Libre')),
      rivals >= 2 ? h('span', { class: 'rumor-fight' }, `⚔️ Pulseada (${rivals})`) : null),
    constellation(state, g),
    h('button', { type: 'button', class: 'text-link link-button rumor-more', 'aria-expanded': String(open),
      onclick: () => set({ open: open ? null : g.personId }) }, open ? 'Ocultar detalle' : `Ver detalle (${g.list.length})`),
    open ? detail(state, g) : null);
}

// Muestra chiquita de las flechitas para la leyenda.
function chevronSample(level) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '-8 -12 76 24');
  svg.setAttribute('class', 'rumor-swatch-arrows');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(chevrons(0, 0, 60, 0, level));
  return svg;
}

function legend() {
  return h('div', { class: 'rumor-legend' }, [1, 2, 3, 4].map((l) =>
    h('span', null, l === 1 ? h('i', { class: 'rumor-swatch lv-1' }) : chevronSample(l), `${l} · ${RUMOR_LEVELS[l].label}`)),
  h('span', null, h('i', { class: 'rumor-swatch lv-noise' }), 'Humo (puede no ser nada)'));
}

function toolbar(state) {
  const clubs = [...state.teams.values()].filter((t) => !t.archived && !t.national && !t.soloPlayerId).sort((a, b) => a.name.localeCompare(b.name));
  const select = (label, value, options, onchange) => h('label', { class: 'rumor-filter' }, h('span', null, label),
    h('select', { onchange: (e) => onchange(e.target.value) }, options.map(([v, text]) => h('option', { value: v, selected: String(v) === String(value) }, text))));
  return h('div', { class: 'rumor-toolbar' },
    h('div', { class: 'rumor-tabs', role: 'group', 'aria-label': 'Tipo de rumor' }, Object.entries(KINDS).map(([k, label]) =>
      h('button', { type: 'button', class: `rumor-tab${view.kind === k ? ' is-active' : ''}`, 'aria-pressed': String(view.kind === k), onclick: () => set({ kind: k, limit: 24 }) }, label))),
    select('Desde nivel', view.level, [1, 2, 3, 4].map((l) => [l, `${l} · ${RUMOR_LEVELS[l].short}`]), (v) => set({ level: Number(v), limit: 24 })),
    select('Club', view.team, [['', 'Todos los clubes'], ...clubs.map((t) => [t.id, t.name])], (v) => set({ team: v, limit: 24 })));
}

// Lo último que se cayó o se cerró, para que se entienda que no todo rumor termina en pase.
function recent(state) {
  const ended = allRumors(state).filter((r) => r.end && r.kind !== 'noise' && matches({ ...r, level: 4 })).sort((a, b) => b.end.at - a.end.at).slice(0, 8);
  if (!ended.length) return null;
  const OUT = { done: '✅ Se hizo', fell: '❌ Se cayó', denied: '✋ Lo frenaste' };
  return [h('h2', { class: 'section-title' }, 'Cómo terminaron los últimos'),
    h('ul', { class: 'rumor-ended' }, ended.map((r) => h('li', null,
      h('b', null, OUT[r.end.outcome] ?? ''), ' ', personLink(state, r.personId), ' → ', teamLink(state, r.teamId),
      r.end.text ? h('small', { class: 'muted' }, ` · ${r.end.text}`) : null,
      h('small', { class: 'muted' }, ` · llegó a nivel ${r.level}`))))];
}

export function rumorsView() {
  const state = app.session.state;
  const head = h('div', { class: 'page-head' }, h('div', null,
    h('h1', null, 'Rumores ', infoTip('Antes de cada pase hay un rumor que crece: 1 se lo nombra, 2 hay posibilidad, 3 es probable (ya hay precio) y 4 casi confirmado. Muchos se caen en el camino. Con "Te piden permiso", los de nivel 4 te esperan en Pedidos.'))));
  if (!marketOn(state)) return universeShell({ active: 'rumors', content: [transferTabs(state.meta.id, 'rumors'), head, emptyState('El mercado está apagado', 'Prendé "Mercado entre clubes" en Configuración para que haya rumores y pases entre clubes.', null, 'transfer')] });
  const list = groups(state);
  const shown = list.slice(0, view.limit);
  return universeShell({
    active: 'rumors',
    content: [transferTabs(state.meta.id, 'rumors'), head, toolbar(state), legend(),
      list.length ? h('div', { class: 'rumor-grid' }, shown.map((g) => card(state, g)))
        : emptyState('No hay rumores con ese filtro', 'Jugá algunas fechas: los rumores aparecen cuando los clubes juegan.', null, 'transfer'),
      list.length > view.limit ? h('div', { class: 'more-row' }, h('button', { type: 'button', class: 'btn btn-small', onclick: () => set({ limit: view.limit + 24 }) }, `Ver más (${list.length - view.limit})`)) : null,
      recent(state)],
  });
}
