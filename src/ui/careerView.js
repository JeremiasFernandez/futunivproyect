import { yearOf } from '../core/years.js';
import { personAwards } from './awardsParts.js';
import { h, replace } from './dom.js';
import { crest, teamLink, link } from './components.js';
import { icon } from './icons.js';
import { gradeColor } from './playerTimeline.js';
import { seasonLink } from './statsParts.js';
import { bondChip } from './lifeParts.js';
import { GOALKEEPER, ROLES } from '../core/constants.js';
import { playerCareer } from '../core/history.js';
import { scopedHistory, statsByEntity } from '../core/statistics.js';
import { orderedHonors } from '../core/prestige.js';
import { gloryOf } from '../core/importance.js';
import { trophyCup } from './trophyParts.js';

// ---------- Carrera del jugador ----------
// Tres vistas: Resumen (números, momentos, perfil de juego y vitrina), Trayectoria (clubes y temporadas)
// y Evolución (gráfico interactivo, forma reciente y rachas).

const fmt = (n, digits = 2) => (Number.isFinite(n) ? n.toLocaleString('es-AR', { maximumFractionDigits: digits }) : '—');
const fixed = (n, digits = 1) => (Number.isFinite(n) ? n.toLocaleString('es-AR', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—');
const per = (a, b) => (b ? a / b : null);
const seqOf = (log) => log.match.playedSeq ?? log.match.report?.seq ?? 0;
const plural = (n, one, many) => `${fmt(n, 0)} ${n === 1 ? one : many}`;
const resultOf = (l) => (l.gf > l.ga ? 'W' : l.gf < l.ga ? 'L' : 'D');

function grade(n, size = 'md') {
  return h('span', { class: `cv-grade cv-grade-${size} grade-${gradeColor(n)}`, title: 'Nota' }, Number.isFinite(n) ? fixed(n, size === 'xs' ? 1 : 2) : '—');
}

function mainRole(state, id, logs) {
  const count = new Map();
  for (const log of logs) count.set(log.player.role, (count.get(log.player.role) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? state.persons.get(id)?.role;
}

// ----- Resumen -----

function heroTiles(career, keeper, logs) {
  const t = career.totals;
  const elos = logs.map((l) => l.player.eloAfter).filter(Number.isFinite);
  const peak = elos.length ? Math.max(...elos) : null;
  const tiles = keeper ? [
    ['Partidos', fmt(t.played, 0), `${fmt(t.minutes, 0)} minutos`],
    ['Vallas invictas', fmt(t.cleanSheets, 0), `${fixed(100 * per(t.cleanSheets, t.goalkeepingMatches || t.played), 0)} % de sus partidos`],
    ['Atajadas', fmt(t.saves, 0), Number.isFinite(t.savePercentage) ? `${fixed(t.savePercentage, 0)} % de efectividad` : `${fixed(per(t.saves, t.played), 2)} por partido`],
    ['Goles', fmt(t.goals, 0), `${fmt(t.assists, 0)} asistencias`],
  ] : [
    ['Partidos', fmt(t.played, 0), `${fmt(t.minutes, 0)} minutos`],
    ['Goles', fmt(t.goals, 0), `${fixed(per(t.goals, t.played), 2)} por partido`],
    ['Asistencias', fmt(t.assists, 0), `${fmt(t.involvement, 0)} participaciones de gol`],
    ['Tiros al arco', fmt(t.onTarget, 0), Number.isFinite(t.xg) ? `${fixed(t.xg, 1)} goles esperados` : `${fmt(t.shots, 0)} tiros`],
  ];
  return h('div', { class: 'cv-hero' },
    h('div', { class: 'cv-hero-main' },
      h('small', null, 'Nota media'),
      grade(t.rating, 'xl'),
      h('p', null, `ELO ${fmt(elos.at(-1) ?? null, 0)}`, peak ? h('span', null, ` · pico ${fmt(peak, 0)}`) : null)),
    h('div', { class: 'cv-tiles' },
      tiles.map(([label, value, sub]) => h('div', { class: 'cv-tile' }, h('small', null, label), h('strong', null, value), h('span', null, sub))),
      h('div', { class: 'cv-tile cv-tile-gold' }, h('small', null, 'Títulos'), h('strong', null, fmt(career.titles.length, 0)),
        h('span', null, career.titles.length ? `${fmt(career.glory, 0)} de gloria` : 'todavía ninguno'))));
}

const FIELD_PROFILE = [
  ['Gol', (r) => per(r.goals, r.played), (v) => `${fixed(v, 2)} por partido`],
  ['Asistencia', (r) => per(r.assists, r.played), (v) => `${fixed(v, 2)} por partido`],
  ['Llegada al arco', (r) => (Number.isFinite(r.onTarget) ? per(r.onTarget, r.played) : null), (v) => `${fixed(v, 2)} tiros al arco por partido`],
  ['Peligro', (r) => (Number.isFinite(r.xg) ? per(r.xg, r.played) : null), (v) => `${fixed(v, 2)} xG por partido`],
  ['Regularidad', (r) => r.rating, (v) => `nota media ${fixed(v, 2)}`],
  ['Juego limpio', (r) => -per(r.yellows + 3 * r.reds, r.played), (v) => `${fixed(-v, 2)} tarjetas por partido`],
];
const KEEPER_PROFILE = [
  ['Valla invicta', (r) => per(r.cleanSheets, r.goalkeepingMatches || r.played), (v) => `${fixed(100 * v, 0)} % de sus partidos`],
  ['Atajadas', (r) => per(r.saves, r.goalkeepingMatches || r.played), (v) => `${fixed(v, 2)} por partido`],
  ['Efectividad', (r) => r.savePercentage, (v) => `${fixed(v, 0)} % de los tiros al arco`],
  ['Regularidad', (r) => r.rating, (v) => `nota media ${fixed(v, 2)}`],
  ['Juego limpio', (r) => -per(r.yellows + 3 * r.reds, r.played), (v) => `${fixed(-v, 2)} tarjetas por partido`],
];

// Percentiles contra jugadores del mismo puesto (con al menos 5 partidos) en todo el universo.
function profilePanel(state, id, role) {
  const keeper = role === GOALKEEPER;
  const rows = statsByEntity(scopedHistory(state), 'players').filter((r) => r.played >= 5);
  const me = rows.find((r) => r.id === id);
  const head = (sub) => h('div', { class: 'panel-head' }, h('h2', null, 'Perfil de juego'), sub ? h('small', { class: 'muted' }, sub) : null);
  if (!me) return h('section', { class: 'panel cv-profile' }, head(), h('p', { class: 'muted' }, 'Se arma a partir de los 5 partidos jugados.'));
  let peers = rows.filter((r) => state.persons.get(r.id)?.role === role);
  let peerName = (ROLES[role]?.plural ?? 'jugadores').toLowerCase();
  if (peers.length < 4) {
    peers = rows.filter((r) => (state.persons.get(r.id)?.role === GOALKEEPER) === keeper);
    peerName = keeper ? 'arqueros' : 'jugadores de campo';
  }
  const bars = (keeper ? KEEPER_PROFILE : FIELD_PROFILE).map(([label, read, explain]) => {
    const mine = read(me);
    const values = peers.map(read).filter(Number.isFinite);
    if (!Number.isFinite(mine) || values.length < 2) return null;
    const below = values.filter((v) => v < mine).length, same = values.filter((v) => v === mine).length;
    const pct = Math.round(100 * (below + Math.max(0, same - 1) / 2) / Math.max(1, values.length - 1));
    const tier = pct >= 90 ? 'elite' : pct >= 70 ? 'high' : pct >= 40 ? 'mid' : 'low';
    return h('li', { class: `cv-bar cv-${tier}` },
      h('div', { class: 'cv-bar-head' }, h('strong', null, label), h('b', null, `${pct}`), h('small', null, 'percentil')),
      h('div', { class: 'cv-bar-track' }, h('span', { style: `--pct:${Math.max(3, pct)}%` })),
      h('small', { class: 'muted' }, explain(mine)));
  }).filter(Boolean);
  return h('section', { class: 'panel cv-profile' }, head(`Comparado con ${peers.length} ${peerName} del universo`), h('ul', { class: 'cv-bars' }, bars),
    h('p', { class: 'muted small' }, 'El percentil dice a cuántos supera: 90 significa que es mejor que el 90 % de su puesto.'));
}

function matchLine(state, log) {
  return h('a', { class: 'cv-matchline', href: `#/u/${state.meta.id}/match/${log.match.id}` },
    crest(state, state.teams.get(log.opponentId), 'sm'),
    h('span', null, `vs ${state.teams.get(log.opponentId)?.name ?? 'Rival'}`), h('b', { class: `cv-res cv-res-${resultOf(log)}` }, `${log.gf}–${log.ga}`));
}

function momentsPanel(state, career, logs) {
  const rated = logs.filter((l) => Number.isFinite(l.player.rating));
  const best = rated.reduce((a, l) => (!a || l.player.rating > a.player.rating || (l.player.rating === a.player.rating && l.player.goals > a.player.goals) ? l : a), null);
  const goals = logs.reduce((a, l) => (!a || l.player.goals > a.player.goals ? l : a), null);
  const periods = career.periods.filter((p) => p.played >= 3 && Number.isFinite(p.rating)).sort((a, b) => b.rating - a.rating);
  const elo = logs.reduce((a, l) => (Number.isFinite(l.player.eloAfter) && (!a || l.player.eloAfter > a.player.eloAfter) ? l : a), null);
  const card = (kicker, emoji, title, ...body) => h('article', { class: 'cv-moment' },
    h('span', { class: 'cv-moment-emoji', 'aria-hidden': 'true' }, emoji), h('small', null, kicker), h('strong', null, title), ...body);
  const contribution = (l) => [l.player.goals && plural(l.player.goals, 'gol', 'goles'), l.player.assists && plural(l.player.assists, 'asistencia', 'asistencias')].filter(Boolean).join(' · ');
  return h('div', { class: 'cv-moments' },
    best ? card('El partido de su vida', '🌟', `Nota ${fixed(best.player.rating, 2)}`, matchLine(state, best),
      h('p', { class: 'muted small' }, contribution(best) || seasonLink(state, best.season))) : null,
    goals?.player.goals >= 2 ? card('Su mayor tarde de gol', '⚽', plural(goals.player.goals, 'gol', 'goles'), matchLine(state, goals), h('p', { class: 'muted small' }, seasonLink(state, goals.season))) : null,
    periods[0] ? card('Su mejor temporada', '📈', `Nota ${fixed(periods[0].rating, 2)}`,
      h('p', { class: 'cv-moment-club' }, crest(state, state.teams.get(periods[0].logs[0].teamId), 'sm'), teamLink(state, periods[0].logs[0].teamId)),
      h('p', { class: 'muted small' }, seasonLink(state, periods[0].logs[0].season), ` · ${periods[0].played} PJ · ${periods[0].goals} G`)) : null,
    elo ? card('Pico de ELO', '🚀', fmt(elo.player.eloAfter, 0), matchLine(state, elo), h('p', { class: 'muted small' }, seasonLink(state, elo.season))) : null);
}

// Distinciones por temporada terminada: goleador, máximo asistidor y mejor nota.
function seasonHonors(state, id, career) {
  const out = [];
  const seen = new Set(career.bySeason.map((r) => r.id));
  for (const season of state.seasons.values()) {
    if (season.status !== 'finished' || !seen.has(season.id)) continue;
    const rows = statsByEntity(scopedHistory(state, { seasonId: season.id }), 'players');
    const me = rows.find((r) => r.id === id);
    if (!me) continue;
    const top = (key, list = rows) => {
      const max = Math.max(...list.map((r) => r[key] ?? -Infinity));
      return max > 0 && me[key] === max;
    };
    const regular = Math.max(3, Math.ceil(0.5 * Math.max(...rows.map((r) => r.played))));
    if (top('goals')) out.push({ season, emoji: '👟', label: 'Goleador', detail: plural(me.goals, 'gol', 'goles') });
    if (top('assists')) out.push({ season, emoji: '🎯', label: 'Máximo asistidor', detail: plural(me.assists, 'asistencia', 'asistencias') });
    if (me.played >= regular && top('rating', rows.filter((r) => r.played >= regular))) out.push({ season, emoji: '⭐', label: 'Mejor nota', detail: fixed(me.rating, 2) });
  }
  return out.sort((a, b) => (b.season.finishedSeq ?? 0) - (a.season.finishedSeq ?? 0));
}

function showcase(state, id, career) {
  const prizes = personAwards(state, id);
  const honors = seasonHonors(state, id, career);
  return h('section', { class: 'panel cv-showcase' },
    h('div', { class: 'panel-head' }, h('h2', null, 'Vitrina'), h('small', { class: 'muted' }, `${plural(career.titles.length, 'título', 'títulos')}${career.titles.length ? ` · ${fmt(gloryOf(state, career.titles), 0)} de gloria` : ''} · ${plural(honors.length + prizes.length, 'distinción', 'distinciones')}`)),
    career.titles.length || honors.length || prizes.length ? h('div', { class: 'cv-shelf' },
      prizes.map((x) => h('div', { class: 'cv-trophy cv-honor cv-prize' }, h('span', { class: 'cv-trophy-cup', 'aria-hidden': 'true' }, x.emoji),
        h('strong', null, x.label), h('small', null, `Año ${x.year}`))),
      orderedHonors(state, career.titles).map(({ season: title, importance: imp }) => h('div', { class: `cv-trophy tier-${imp.level}` }, h('span', { class: 'cv-trophy-cup' }, trophyCup(imp.level, { size: imp.level === 5 ? 'lg' : 'md' })),
        h('span', { class: 'tier-label' }, imp.label), h('strong', null, state.competitions.get(title.competitionId)?.name ?? 'Título'),
        h('small', null, title.label), h('span', { class: 'cv-trophy-club' }, crest(state, state.teams.get(title.championId), 'sm'), teamLink(state, title.championId)))),
      honors.map((x) => h('div', { class: 'cv-trophy cv-honor' }, h('span', { class: 'cv-trophy-cup', 'aria-hidden': 'true' }, x.emoji),
        h('strong', null, x.label), h('small', null, seasonLink(state, x.season)), h('span', { class: 'cv-trophy-club' }, x.detail))))
      : h('p', { class: 'muted' }, 'La vitrina espera su primer trofeo. Acá aparecen los títulos y las distinciones de cada temporada: goleador, máximo asistidor y mejor nota.'));
}

function summaryView(state, id, career, logs, role) {
  career.glory = gloryOf(state, career.titles);
  return [heroTiles(career, role === GOALKEEPER, logs), momentsPanel(state, career, logs),
    h('div', { class: 'cv-two' }, profilePanel(state, id, role), showcase(state, id, career))];
}

// ----- Trayectoria -----

function trajectoryView(state, id, career) {
  const person = state.persons.get(id);
  const bonds = person?.life?.bonds ?? {};
  const champions = new Set(career.titles.map((t) => t.id + '|' + t.championId));
  // Etapas: temporadas consecutivas en el mismo club.
  const blocks = [];
  for (const row of career.periods) {
    const { teamId } = row.logs[0];
    if (blocks.at(-1)?.teamId !== teamId) blocks.push({ teamId, periods: [] });
    blocks.at(-1).periods.push(row);
  }
  const sum = (list, key) => list.reduce((n, r) => n + (r[key] ?? 0), 0);
  const avg = (list) => {
    const rated = list.filter((r) => Number.isFinite(r.rating));
    const p = sum(rated, 'played');
    return p ? rated.reduce((n, r) => n + r.rating * r.played, 0) / p : null;
  };
  const current = state.index().activeByPerson.get(id)?.teamId;
  const path = h('ol', { class: 'cv-path' }, blocks.slice().reverse().map((block, i) => {
    const team = state.teams.get(block.teamId);
    const now = i === 0 && current === block.teamId;
    const first = block.periods[0].logs[0].season, last = block.periods.at(-1).logs[0].season;
    const titles = block.periods.filter((r) => champions.has(r.logs[0].season.id + '|' + block.teamId)).length;
    return h('li', { class: `cv-stop${now ? ' is-now' : ''}` },
      h('div', { class: 'cv-stop-head' },
        crest(state, team, 'md'),
        h('div', { class: 'cv-stop-name' }, h('h3', null, teamLink(state, block.teamId)),
          h('small', { class: 'muted' }, yearOf(first) === yearOf(last) ? `Año ${yearOf(first)}` : `Año ${yearOf(first)} → Año ${yearOf(last)}`, now ? ' · actualidad' : '', titles ? ` · ${'🏆'.repeat(Math.min(titles, 5))}` : '')),
        bonds[block.teamId] !== undefined ? bondChip(bonds[block.teamId]) : null),
      h('dl', { class: 'cv-stop-stats' },
        [['Partidos', sum(block.periods, 'played')], ['Goles', sum(block.periods, 'goals')], ['Asist.', sum(block.periods, 'assists')]].map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, fmt(v, 0)))),
        h('div', null, h('dt', null, 'Nota'), h('dd', null, grade(avg(block.periods), 'sm')))),
      h('ul', { class: 'cv-seasons' }, block.periods.slice().reverse().map((row) => {
        const season = row.logs[0].season;
        const champion = champions.has(season.id + '|' + block.teamId);
        return h('li', { class: champion ? 'is-champion' : '' },
          h('span', { class: 'cv-season-name' }, champion ? h('span', { title: 'Campeón', 'aria-label': 'Campeón' }, '🏆 ') : null, seasonLink(state, season)),
          h('span', { class: 'cv-season-nums' }, h('span', null, `${row.played} PJ`), h('span', null, `${row.goals} G`), h('span', null, `${row.assists} A`)),
          grade(row.rating, 'xs'));
      })));
  }));
  const comps = career.byCompetition.slice().sort((a, b) => b.played - a.played);
  const maxPlayed = Math.max(1, ...comps.map((c) => c.played));
  return [
    h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, 'Recorrido'),
      h('small', { class: 'muted' }, `${plural(blocks.length, 'etapa', 'etapas')} · ${plural(new Set(blocks.map((b) => b.teamId)).size, 'club', 'clubes')}`)), path),
    h('section', { class: 'panel' }, h('h2', null, 'Por competición'), h('ul', { class: 'cv-comps' }, comps.map((c) => h('li', null,
      h('div', { class: 'cv-comp-head' }, link(`#/u/${state.meta.id}/comp/${c.id}/stats`, state.competitions.get(c.id)?.name ?? 'Competición', 'text-link'),
        h('span', { class: 'muted small' }, `${c.played} PJ · ${c.goals} G · ${c.assists} A`), grade(c.rating, 'xs')),
      h('div', { class: 'cv-bar-track' }, h('span', { style: `--pct:${Math.max(4, 100 * c.played / maxPlayed)}%` })))))),
  ];
}

// ----- Evolución -----

const SVG = 'http://www.w3.org/2000/svg';
function el(name, attrs, parent) {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  parent.append(node);
  return node;
}

function evolutionView(state, career, logs) {
  const W = 860, H = 280, PAD = { l: 46, r: 18, t: 30, b: 34 };
  const modes = [['elo', 'ELO'], ['rating', 'Nota']];
  let mode = 'elo', index = logs.length - 1, y = null, cursor = null, dot = null;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'cv-chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Evolución partido a partido');
  const detail = h('div', { class: 'cv-detail', 'aria-live': 'polite' });
  const slider = h('input', { type: 'range', min: 0, max: Math.max(0, logs.length - 1), value: index, 'aria-label': 'Elegir partido', class: 'cv-slider' });
  const switcher = h('div', { class: 'cv-switch', role: 'group', 'aria-label': 'Qué mostrar' });
  const x = (i) => PAD.l + (logs.length < 2 ? (W - PAD.l - PAD.r) / 2 : (i / (logs.length - 1)) * (W - PAD.l - PAD.r));
  const step = logs.length < 2 ? 0 : (W - PAD.l - PAD.r) / (logs.length - 1);
  // Etapas por club, para pintar el fondo.
  const stages = [];
  logs.forEach((l, i) => {
    if (!i || logs[i - 1].teamId !== l.teamId) stages.push({ teamId: l.teamId, from: i, to: i });
    else stages.at(-1).to = i;
  });

  function draw() {
    svg.replaceChildren();
    const values = logs.map((l) => (mode === 'elo' ? l.player.eloAfter : l.rollingRating));
    const valid = values.filter(Number.isFinite);
    let lo = valid.length ? Math.min(...valid) : 0, hi = valid.length ? Math.max(...valid) : 1;
    if (mode === 'rating') { lo = Math.min(lo, 5.5); hi = Math.max(hi, 7.5); }
    if (hi - lo < 1) { hi += 0.5; lo -= 0.5; }
    const span = hi - lo;
    lo -= span * 0.1; hi += span * 0.1;
    y = (v) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
    stages.forEach((s, k) => {
      const left = Math.max(PAD.l - 4, x(s.from) - step / 2), right = Math.min(W - PAD.r + 4, x(s.to) + step / 2);
      el('rect', { x: left, y: PAD.t - 18, width: Math.max(2, right - left), height: H - PAD.t - PAD.b + 18, class: `cv-band cv-band-${k % 2}` }, svg);
      if (right - left > 60) el('text', { x: left + 8, y: PAD.t - 5, class: 'cv-band-label' }, svg).textContent = state.teams.get(s.teamId)?.name ?? '';
    });
    for (let k = 0; k <= 3; k++) {
      const v = lo + (k / 3) * (hi - lo);
      el('line', { x1: PAD.l, x2: W - PAD.r, y1: y(v), y2: y(v), class: 'cv-grid' }, svg);
      el('text', { x: PAD.l - 8, y: y(v) + 4, class: 'cv-axis', 'text-anchor': 'end' }, svg).textContent = fmt(v, mode === 'elo' ? 0 : 1);
    }
    const pts = values.map((v, i) => (Number.isFinite(v) ? [x(i), y(v)] : null)).filter(Boolean);
    if (pts.length) {
      const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
      el('path', { d: `${line} L${pts.at(-1)[0]},${H - PAD.b} L${pts[0][0]},${H - PAD.b} Z`, class: `cv-area cv-area-${mode}` }, svg);
      el('path', { d: line, class: `cv-line cv-line-${mode}` }, svg);
    }
    if (mode === 'rating') logs.forEach((l, i) => {
      if (Number.isFinite(l.player.rating)) el('circle', { cx: x(i), cy: y(Math.max(lo, Math.min(hi, l.player.rating))), r: logs.length > 60 ? 2.2 : 3.4, class: `cv-pt cv-pt-${gradeColor(l.player.rating)}` }, svg);
    });
    for (const t of career.titles) {
      const at = logs.findLastIndex((l) => seqOf(l) <= (t.finishedSeq ?? 0) && l.teamId === t.championId);
      if (at >= 0) el('text', { x: x(at), y: H - 8, class: 'cv-cup', 'text-anchor': 'middle' }, svg).textContent = '🏆';
    }
    cursor = el('line', { y1: PAD.t - 18, y2: H - PAD.b, class: 'cv-cursor' }, svg);
    dot = el('circle', { r: 6.5, class: `cv-dot cv-dot-${mode}` }, svg);
    focus(index);
  }

  function focus(i) {
    index = Math.max(0, Math.min(logs.length - 1, i));
    slider.value = index;
    const l = logs[index];
    const v = mode === 'elo' ? l.player.eloAfter : l.rollingRating;
    cursor.setAttribute('x1', x(index));
    cursor.setAttribute('x2', x(index));
    dot.style.display = Number.isFinite(v) ? '' : 'none';
    if (Number.isFinite(v)) { dot.setAttribute('cx', x(index)); dot.setAttribute('cy', y(v)); }
    const delta = Number.isFinite(l.player.eloAfter) && Number.isFinite(l.player.eloBefore) ? l.player.eloAfter - l.player.eloBefore : null;
    replace(detail,
      h('div', { class: 'cv-detail-match' },
        h('small', null, `Partido ${index + 1} de ${logs.length} · `, seasonLink(state, l.season), ` · Fecha ${l.match.matchday}`),
        h('div', { class: 'cv-detail-score' }, crest(state, state.teams.get(l.teamId), 'sm'), h('strong', null, state.teams.get(l.teamId)?.name),
          h('a', { class: `cv-res cv-res-${resultOf(l)}`, href: `#/u/${state.meta.id}/match/${l.match.id}` }, `${l.gf}–${l.ga}`),
          h('strong', null, state.teams.get(l.opponentId)?.name), crest(state, state.teams.get(l.opponentId), 'sm'))),
      h('dl', { class: 'cv-detail-stats' },
        h('div', null, h('dt', null, 'Nota'), h('dd', null, grade(l.player.rating, 'sm'))),
        h('div', null, h('dt', null, 'Goles'), h('dd', null, fmt(l.player.goals, 0))),
        h('div', null, h('dt', null, 'Asist.'), h('dd', null, fmt(l.player.assists, 0))),
        h('div', null, h('dt', null, 'ELO'), h('dd', null, fmt(l.player.eloAfter, 0),
          delta !== null ? h('small', { class: delta >= 0 ? 'is-up' : 'is-down' }, ` ${delta >= 0 ? '+' : ''}${fmt(delta, 1)}`) : null)),
        h('div', null, h('dt', null, 'Prom. 10'), h('dd', null, fixed(l.rollingRating, 2)))));
  }
  const pick = (event) => {
    const box = svg.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * W;
    focus(logs.length < 2 ? 0 : Math.round((px - PAD.l) / step));
  };
  svg.addEventListener('pointermove', pick);
  svg.addEventListener('pointerdown', pick);
  slider.oninput = () => focus(Number(slider.value));
  for (const [key, label] of modes) {
    switcher.append(h('button', { type: 'button', 'aria-pressed': String(key === mode), onclick: (e) => {
      mode = key;
      for (const b of switcher.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      draw();
    } }, label));
  }
  draw();
  return [
    h('section', { class: 'panel cv-chart-panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'Partido a partido'), switcher),
      h('div', { class: 'cv-chart-wrap' }, svg), slider, detail,
      h('p', { class: 'muted small' }, 'Pasá el dedo o el mouse por el gráfico. En Nota, la línea es el promedio de los últimos 10 partidos y cada punto, la nota de un partido. 🏆 marca los títulos y el fondo cambia con cada club.')),
    h('div', { class: 'cv-two' }, formPanel(state, logs), streaksPanel(logs)),
  ];
}

function formPanel(state, logs) {
  const recent = logs.slice(-10).reverse();
  return h('section', { class: 'panel' }, h('h2', null, 'Forma reciente'),
    h('ol', { class: 'cv-form' }, recent.map((l) => {
      const res = resultOf(l);
      return h('li', null, h('a', { href: `#/u/${state.meta.id}/match/${l.match.id}`, title: `${state.teams.get(l.opponentId)?.name ?? ''} · ${l.gf}–${l.ga}` },
        grade(l.player.rating, 'sm'), crest(state, state.teams.get(l.opponentId), 'sm'), h('b', { class: `cv-res cv-res-${res}` }, { W: 'G', D: 'E', L: 'P' }[res]),
        h('small', null, l.player.goals ? '⚽'.repeat(Math.min(3, l.player.goals)) : ' ')));
    })),
    h('p', { class: 'muted small' }, 'Del más reciente al más viejo. G: ganó · E: empató · P: perdió.'));
}

function streak(logs, test) {
  let best = 0, run = 0, now = 0;
  for (const l of logs) { run = test(l) ? run + 1 : 0; best = Math.max(best, run); }
  for (let i = logs.length - 1; i >= 0 && test(logs[i]); i--) now++;
  return { best, now };
}

function streaksPanel(logs) {
  const rows = [
    ['⚽', 'Partidos seguidos convirtiendo', streak(logs, (l) => l.player.goals > 0)],
    ['🛡️', 'Partidos seguidos sin perder', streak(logs, (l) => l.gf >= l.ga)],
    ['⭐', 'Partidos seguidos con nota 7 o más', streak(logs, (l) => l.player.rating >= 7)],
  ];
  const best10 = logs.reduce((m, l) => (Number.isFinite(l.rollingRating) && l.rollingRating > m ? l.rollingRating : m), -Infinity);
  return h('section', { class: 'panel' }, h('h2', null, 'Rachas'),
    h('ul', { class: 'cv-streaks' },
      rows.map(([emoji, label, s]) => h('li', null, h('span', { class: 'life-emoji-sm', 'aria-hidden': 'true' }, emoji),
        h('div', null, h('small', null, label), h('p', null, h('strong', null, `Récord: ${s.best}`), s.now ? h('span', { class: 'cv-live' }, ` · en curso: ${s.now}`) : null)))),
      h('li', null, h('span', { class: 'life-emoji-sm', 'aria-hidden': 'true' }, '📈'),
        h('div', null, h('small', null, 'Mejor promedio en 10 partidos'), h('p', null, h('strong', null, Number.isFinite(best10) ? fixed(best10, 2) : '—'))))));
}

// ----- Armado -----

export function careerView(state, id) {
  const career = playerCareer(state, id);
  const logs = career.evolution.slice().reverse(); // del primer partido al último
  const person = state.persons.get(id);
  if (!career.totals.played) {
    return h('section', { class: 'panel cv-empty' }, h('span', { class: 'life-emoji', 'aria-hidden': 'true' }, '👟'),
      h('h2', null, 'Su carrera todavía no empezó'),
      h('p', { class: 'muted' }, `${person?.name ?? 'El jugador'} espera su debut. Cuando juegue, acá vas a ver sus números, su recorrido y su evolución partido a partido.`));
  }
  const role = mainRole(state, id, logs);
  const views = [
    ['Resumen', 'star', () => summaryView(state, id, career, logs, role)],
    ['Trayectoria', 'teams', () => trajectoryView(state, id, career)],
    ['Evolución', 'chart', () => evolutionView(state, career, logs)],
  ];
  const body = h('div', { class: 'cv-body' });
  const nav = h('nav', { class: 'cv-nav', 'aria-label': 'Carrera del jugador' });
  const buttons = views.map(([label, art], i) => h('button', { type: 'button', onclick: () => open(i) }, icon(art, 18), label));
  function open(i) {
    buttons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
    replace(body, h('div', { class: 'cv-page' }, views[i][2]()));
  }
  nav.append(...buttons);
  open(0);
  return h('section', { class: 'cv' }, nav, body);
}
