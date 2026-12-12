import { h, replace } from './dom.js';
import { personAwards } from './awardsParts.js';
import { crest, teamLink, personLink, avatar } from './components.js';
import { seasonLink } from './statsParts.js';
import { bondChip, milestoneList } from './lifeParts.js';
import { trophyCup } from './trophyParts.js';
import { isCoach } from '../core/constants.js';
import { coachCareers } from '../core/coachCareer.js';
import { coachLifeOf, coachRivals } from '../core/coachLife.js';
import { reputationOf, reputationLevel } from '../core/coachReputation.js';
import { STYLES, PHILOSOPHIES, philosophyOf } from '../core/coachStyle.js';
import { orderedHonors } from '../core/prestige.js';
import { gloryOf } from '../core/importance.js';
import { money } from '../core/economy.js';
import { isCup, cupReached, cupGoalText, cupReachedText } from '../core/coachGoals.js';
import { yearOf } from '../core/years.js';

// ---------- Carrera del DT: Trayectoria y Evolución ----------
// Misma estética que la carrera de los jugadores (clases cv-*): palmarés, recorrido por clubes con los
// objetivos de cada temporada, cara a cara con otros DT y un gráfico interactivo partido a partido.

const fmt = (n, d = 0) => (Number.isFinite(n) ? n.toLocaleString('es-AR', { maximumFractionDigits: d }) : '—');
const fixed = (n, d = 1) => (Number.isFinite(n) ? n.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
const resultOf = (l) => (l.gf > l.ga ? 'W' : l.gf < l.ga ? 'L' : 'D');
const pointsOf = (l) => (l.gf > l.ga ? 3 : l.gf === l.ga ? 1 : 0);
const END = {
  expired: ['Contrato cumplido', 'end-neutral'], dismissed: ['Despedido', 'end-bad'], resigned: ['Renunció', 'end-bad'],
  transfer: ['Se lo llevó otro club', 'end-good'], replaced: ['Reemplazado', 'end-neutral'], release: ['Liberado', 'end-neutral'],
  interim_end: ['Fin del interinato', 'end-neutral'], retired: ['Se retiró', 'end-neutral'], role_change: ['Cambio de rol', 'end-neutral'],
  removed: ['Baja', 'end-neutral'], team_removed: ['Club archivado', 'end-neutral'],
};
const goalText = (g) => (g === 1 ? 'Pelear el título' : `Top ${g}`);
const record = (list) => {
  const w = list.filter((l) => l.gf > l.ga).length, d = list.filter((l) => l.gf === l.ga).length;
  return { played: list.length, w, d, l: list.length - w - d, pts: list.length ? Math.round(100 * (3 * w + d) / (3 * list.length)) : 0 };
};
// Temporadas en orden cronológico (el mapa de la carrera viene en el orden en que se cargaron los partidos).
const chrono = (state, list) => list.slice().sort((a, b) => yearOf(state.seasons.get(a.seasonId)) - yearOf(state.seasons.get(b.seasonId)) || (state.seasons.get(a.seasonId)?.startedSeq ?? 0) - (state.seasons.get(b.seasonId)?.startedSeq ?? 0)
  || (state.seasons.get(a.seasonId)?.finishedSeq ?? Infinity) - (state.seasons.get(b.seasonId)?.finishedSeq ?? Infinity));
// Período en años del universo (no en "Temporada N" de cada competición, que se mezclan).
const spanOf = (state, seasons) => {
  if (!seasons.length) return 'Sin partidos';
  const years = seasons.map((x) => yearOf(state.seasons.get(x.seasonId)));
  const a = Math.min(...years), b = Math.max(...years);
  return a === b ? `Año ${a}` : `Año ${a} → Año ${b}`;
};
const endOf = (stint) => (stint.toSeq == null ? [stint.contract?.interim ? 'Interino' : 'Actual', 'end-now'] : END[stint.endReason] ?? ['Terminó', 'end-neutral']);
const titlesInStint = (titles, stint) => titles.filter((t) => t.championId === stint.teamId && (t.finishedSeq ?? 0) >= stint.fromSeq && (stint.toSeq == null || (t.finishedSeq ?? 0) <= stint.toSeq));

// Todos los partidos dirigidos, en orden, con ELO, reputación y promedio de puntos después de cada uno.
export function coachLogs(state, personId) {
  const logs = [];
  for (const match of state.matches.values()) {
    if (!match.result) continue;
    for (const i of [0, 1]) {
      const coach = match.coaches?.[i] ?? match.report?.sides?.[i]?.coach;
      if (coach?.id !== personId) continue;
      const side = match.report?.sides?.[i], other = match.report?.sides?.[1 - i];
      logs.push({
        match, season: state.seasons.get(match.seasonId), teamId: i === 0 ? match.homeId : match.awayId, opponentId: i === 0 ? match.awayId : match.homeId,
        gf: i === 0 ? match.result.home : match.result.away, ga: i === 0 ? match.result.away : match.result.home,
        stintId: coach.stintId, eloBefore: coach.eloBefore, eloAfter: coach.eloAfter, style: side?.style ?? null, rivalStyle: other?.style ?? null,
        seq: match.playedSeq ?? 0,
      });
    }
  }
  logs.sort((a, b) => a.seq - b.seq);
  const person = state.persons.get(personId);
  const repLog = person?.coachRepLog ?? [];
  let elo = person?.initialCoachElo ?? 500, k = 0, rep = repLog[0]?.[1] ?? reputationOf(state, person), points = [];
  for (const l of logs) {
    while (k < repLog.length && repLog[k][0] <= l.seq) rep = repLog[k++][1];
    if (Number.isFinite(l.eloAfter)) elo = l.eloAfter;
    l.elo = elo; l.rep = rep;
    points = [...points.slice(-9), pointsOf(l)];
    l.ppg = points.reduce((a, b) => a + b, 0) / points.length;
  }
  if (logs.length) logs.at(-1).rep = reputationOf(state, person);
  return logs;
}

// ----- Palmarés -----
function showcase(state, person, career) {
  const awards = [...state.seasons.values()].filter((s) => s.coachOfSeason?.id === person.id).sort((a, b) => (b.finishedSeq ?? 0) - (a.finishedSeq ?? 0));
  const titles = career?.titles ?? [];
  const prizes = personAwards(state, person.id);
  return h('section', { class: 'panel cv-showcase' },
    h('div', { class: 'panel-head' }, h('h2', null, 'Palmarés'),
      h('small', { class: 'muted' }, `${plural(titles.length, 'título', 'títulos')}${titles.length ? ` · ${fmt(gloryOf(state, titles))} de gloria` : ''} · ${plural(awards.length + prizes.length, 'distinción', 'distinciones')}`)),
    titles.length || awards.length || prizes.length ? h('div', { class: 'cv-shelf' },
      prizes.map((x) => h('div', { class: 'cv-trophy cv-honor cv-prize' }, h('span', { class: 'cv-trophy-cup', 'aria-hidden': 'true' }, x.emoji),
        h('strong', null, x.label), h('small', null, `Año ${x.year}`))),
      orderedHonors(state, titles).map(({ season: t, importance: imp }) => h('div', { class: `cv-trophy tier-${imp.level}` },
        h('span', { class: 'cv-trophy-cup' }, trophyCup(imp.level, { size: imp.level === 5 ? 'lg' : 'md' })),
        h('span', { class: 'tier-label' }, imp.label), h('strong', null, state.competitions.get(t.competitionId)?.name ?? 'Título'),
        h('small', null, t.label), h('span', { class: 'cv-trophy-club' }, crest(state, state.teams.get(t.championId), 'sm'), teamLink(state, t.championId)))),
      awards.map((s) => h('div', { class: 'cv-trophy cv-honor' }, h('span', { class: 'cv-trophy-cup', 'aria-hidden': 'true' }, '🎖️'),
        h('strong', null, 'DT de la temporada'), h('small', null, seasonLink(state, s)),
        h('span', { class: 'cv-trophy-club' }, crest(state, state.teams.get(s.coachOfSeason.teamId), 'sm'), teamLink(state, s.coachOfSeason.teamId)))))
      : h('p', { class: 'muted' }, 'La vitrina espera su primer trofeo. Acá aparecen los títulos que ganó como DT y las veces que fue el DT de la temporada.'));
}

// ----- Recorrido por clubes -----
// Objetivo de la temporada y si lo cumplió: { met, done, goal, result } o null.
function seasonGoal(state, stint, seasonId) {
  const season = state.seasons.get(seasonId), c = stint?.contract;
  if (!season || !c) return null;
  const done = season.status === 'finished';
  if (isCup(season)) {
    const k = c.cupGoals?.[seasonId];
    if (!k) return null;
    const r = cupReached(state, season, stint.teamId);
    return { met: r.steps >= k, done: done || r.out, goal: cupGoalText(season, k), result: cupReachedText(season, r), cup: true };
  }
  const g = c.goals?.[seasonId];
  if (!g) return null;
  const place = (season.finalOrder?.indexOf(stint.teamId) ?? -1) + 1;
  return { met: place > 0 && place <= g, done: done && place > 0, goal: goalText(g), result: place ? `${place}°` : null };
}

function seasonRow(state, row, stint, champion, award) {
  const season = state.seasons.get(row.seasonId);
  const g = seasonGoal(state, stint, row.seasonId);
  let verdict;
  if (g) {
    // En la copa, llegar al objetivo ya lo cumple; en la liga se sabe al final.
    const ok = g.met && (g.done || g.cup);
    const cls = ok ? 'is-met' : g.done ? 'is-miss' : 'is-live';
    verdict = h('span', { class: `ct-goal ${cls}`, title: `Objetivo de la directiva: ${g.goal}${g.result ? ` · ${g.cup ? 'llegó a' : 'terminó'} ${g.result}` : ''}` },
      h('b', null, ok ? '✓' : g.done ? '✗' : '…'), h('span', null, g.goal), g.result ? h('em', { class: g.cup ? 'is-cup' : '' }, g.result) : null);
  } else verdict = h('span', { class: 'ct-goal is-cup' }, h('b', null, isCup(season) ? '🏟️' : '·'), h('span', null, isCup(season) ? 'Copa' : 'Sin objetivo'));
  return h('li', { class: champion ? 'is-champion' : '' },
    h('span', { class: 'cv-season-name' }, champion ? h('span', { title: 'Campeón' }, '🏆 ') : null, award ? h('span', { title: 'DT de la temporada' }, '🎖️ ') : null,
      season ? seasonLink(state, season) : 'Temporada', season ? h('small', { class: 'muted' }, ` · Año ${yearOf(season)}`) : null),
    h('span', { class: 'ct-wdl', title: `${row.won} ganados · ${row.drawn} empatados · ${row.lost} perdidos` },
      h('i', { class: 'w' }, row.won), h('i', { class: 'd' }, row.drawn), h('i', { class: 'l' }, row.lost)),
    verdict);
}

function pathPanel(state, person, career, logs) {
  const life = coachLifeOf(state, person);
  const stints = (state.index().stintsByPerson.get(person.id) ?? []).filter((s) => isCoach(s));
  const titles = career?.titles ?? [];
  const awards = new Set([...state.seasons.values()].filter((s) => s.coachOfSeason?.id === person.id).map((s) => s.id));
  const rows = [...(career?.seasons.values() ?? [])];
  const stops = stints.slice().reverse().map((stint) => {
    const team = state.teams.get(stint.teamId);
    const r = record(logs.filter((l) => l.stintId === stint.id));
    const seasons = chrono(state, rows.filter((x) => x.stintId === stint.id));
    const won = titlesInStint(titles, stint);
    const now = stint.toSeq == null;
    const c = stint.contract;
    const [endText, endClass] = endOf(stint);
    const goals = seasons.map((x) => seasonGoal(state, stint, x.seasonId)).filter((g) => g?.done);
    const judged = goals, met = goals.filter((g) => g.met).length;
    const champSeasons = new Set(won.map((t) => t.id));
    return h('li', { class: `cv-stop${now ? ' is-now' : ''}` },
      h('div', { class: 'cv-stop-head' }, crest(state, team, 'md'),
        h('div', { class: 'cv-stop-name' }, h('h3', null, teamLink(state, stint.teamId)),
          h('small', { class: 'muted' }, spanOf(state, seasons), won.length ? ` · ${'🏆'.repeat(Math.min(won.length, 5))}` : '')),
        h('div', { class: 'ct-stop-tags' }, life.bonds[stint.teamId] !== undefined ? bondChip(life.bonds[stint.teamId]) : null, h('span', { class: `ct-end ${endClass}` }, endText))),
      h('dl', { class: 'cv-stop-stats' },
        [['Partidos', fmt(r.played)], ['G-E-P', `${r.w}-${r.d}-${r.l}`], ['Puntos', `${r.pts}%`], ['Objetivos', judged.length ? `${met}/${judged.length}` : '—']]
          .map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))),
      c ? h('p', { class: 'ct-contract' },
        h('span', null, c.interim ? `📝 Interino · ${c.interim.played} de 5 partidos de prueba` : `📝 Contrato de ${c.duration} ${c.duration === 1 ? 'temporada' : 'temporadas'}`),
        c.renewals ? h('span', null, `✍️ Renovó ${c.renewals} ${c.renewals === 1 ? 'vez' : 'veces'}`) : null,
        c.salary ? h('span', null, `💵 ${money(c.salary)} por temporada`) : null,
        !now && c.exitReason ? h('span', null, `🚪 ${c.exitReason}`) : null) : null,
      seasons.length ? h('ul', { class: 'cv-seasons ct-seasons' }, seasons.slice().reverse().map((x) =>
        seasonRow(state, x, stint, champSeasons.has(x.seasonId), awards.has(x.seasonId)))) : null);
  });
  return h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, 'Recorrido'),
    h('small', { class: 'muted' }, `${plural(stints.length, 'etapa', 'etapas')} · ${plural(new Set(stints.map((s) => s.teamId)).size, 'club', 'clubes')}`)),
    stops.length ? h('ol', { class: 'cv-path' }, stops) : h('p', { class: 'muted' }, 'Todavía no dirigió ningún club.'),
    stops.length ? h('p', { class: 'muted small' }, 'En cada temporada: ganados, empatados y perdidos, y el objetivo que le puso la directiva (✓ cumplido, ✗ no cumplido, … en juego). En las ligas, un puesto; en las copas, hasta qué ronda llegar.') : null);
}

// ----- Cara a cara con otros DT -----
function rivalsPanel(state, person) {
  const vs = Object.entries(coachLifeOf(state, person).vs ?? {}).filter(([id]) => state.persons.get(id))
    .map(([id, r]) => ({ id, w: r[0], d: r[1], l: r[2], n: r[0] + r[1] + r[2] })).filter((r) => r.n >= 2)
    .sort((a, b) => b.n - a.n || (b.w - b.l) - (a.w - a.l)).slice(0, 8);
  const { nemesis, victim } = coachRivals(state, person);
  return h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, 'Cara a cara'), h('small', { class: 'muted' }, 'Contra otros DT')),
    vs.length ? h('ul', { class: 'ct-h2h' }, vs.map((r) => h('li', null,
      avatar(state, state.persons.get(r.id), 'sm'),
      h('div', { class: 'ct-h2h-name' }, personLink(state, r.id),
        r.id === nemesis?.id ? h('span', { class: 'ct-tag ct-tag-bad' }, '😈 Bestia negra') : r.id === victim?.id ? h('span', { class: 'ct-tag ct-tag-good' }, '🎯 Víctima favorita') : null),
      h('div', { class: 'ct-h2h-bar', title: `${r.w} ganados · ${r.d} empatados · ${r.l} perdidos` },
        r.w ? h('span', { class: 'w', style: `flex:${r.w}` }) : null, r.d ? h('span', { class: 'd', style: `flex:${r.d}` }) : null, r.l ? h('span', { class: 'l', style: `flex:${r.l}` }) : null),
      h('small', { class: 'ct-h2h-nums' }, `${r.w}-${r.d}-${r.l}`))))
      : h('p', { class: 'muted' }, 'Con un par de cruces contra el mismo DT aparece el historial.'));
}

export function coachTrajectoryView(state, person) {
  const career = coachCareers(state).get(person.id);
  const logs = coachLogs(state, person.id);
  const life = coachLifeOf(state, person);
  return [
    showcase(state, person, career),
    pathPanel(state, person, career, logs),
    h('div', { class: 'cv-two' }, rivalsPanel(state, person),
      h('section', { class: 'panel' }, h('h2', null, 'Biografía'), milestoneList(state, life.milestones, { empty: 'Su historia como DT empieza con el primer partido.' }))),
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

function chartPanel(state, career, logs) {
  // En el celular el gráfico es más alto (si no, queda una tira finita).
  const narrow = typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches;
  const W = narrow ? 420 : 860, H = narrow ? 300 : 280, PAD = { l: narrow ? 44 : 52, r: 12, t: 30, b: 34 };
  const modes = [['rep', 'Reputación'], ['elo', 'ELO'], ['ppg', 'Puntos']];
  let mode = 'rep', index = logs.length - 1, y = null, cursor = null, dot = null;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'cv-chart'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Evolución del DT partido a partido');
  const detail = h('div', { class: 'cv-detail', 'aria-live': 'polite' });
  const slider = h('input', { type: 'range', min: 0, max: Math.max(0, logs.length - 1), value: index, 'aria-label': 'Elegir partido', class: 'cv-slider' });
  const switcher = h('div', { class: 'cv-switch', role: 'group', 'aria-label': 'Qué mostrar' });
  const x = (i) => PAD.l + (logs.length < 2 ? (W - PAD.l - PAD.r) / 2 : (i / (logs.length - 1)) * (W - PAD.l - PAD.r));
  const step = logs.length < 2 ? 0 : (W - PAD.l - PAD.r) / (logs.length - 1);
  const stages = [];
  logs.forEach((l, i) => {
    if (!i || logs[i - 1].stintId !== l.stintId) stages.push({ teamId: l.teamId, from: i, to: i });
    else stages.at(-1).to = i;
  });
  const valueOf = (l) => (mode === 'rep' ? l.rep : mode === 'elo' ? l.elo : l.ppg);
  function draw() {
    svg.replaceChildren();
    const values = logs.map(valueOf);
    let lo = Math.min(...values), hi = Math.max(...values);
    if (mode === 'ppg') { lo = 0; hi = 3; }
    else {
      const min = mode === 'rep' ? 160 : 24;
      if (hi - lo < min) { const mid = (hi + lo) / 2; lo = mid - min / 2; hi = mid + min / 2; }
      const span = hi - lo; lo -= span * 0.12; hi += span * 0.12;
    }
    y = (v) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
    stages.forEach((s, k) => {
      const left = Math.max(PAD.l - 4, x(s.from) - step / 2), right = Math.min(W - PAD.r + 4, x(s.to) + step / 2);
      el('rect', { x: left, y: PAD.t - 18, width: Math.max(2, right - left), height: H - PAD.t - PAD.b + 18, class: `cv-band cv-band-${k % 2}` }, svg);
      if (right - left > (narrow ? 50 : 60)) el('text', { x: left + 8, y: PAD.t - 5, class: 'cv-band-label' }, svg).textContent = state.teams.get(s.teamId)?.name ?? '';
    });
    const grid = mode === 'ppg' ? [0, 1, 2, 3] : [0, 1, 2, 3].map((k) => lo + (k / 3) * (hi - lo));
    for (const v of grid) {
      el('line', { x1: PAD.l, x2: W - PAD.r, y1: y(v), y2: y(v), class: 'cv-grid' }, svg);
      el('text', { x: PAD.l - 8, y: y(v) + 4, class: 'cv-axis', 'text-anchor': 'end' }, svg).textContent = mode === 'ppg' ? fixed(v, 0) : fmt(v);
    }
    if (mode === 'rep') for (const lv of [600, 1000, 1500, 2000, 2700]) {
      if (lv <= lo || lv >= hi) continue;
      el('line', { x1: PAD.l, x2: W - PAD.r, y1: y(lv), y2: y(lv), class: 'ct-level-line' }, svg);
      el('text', { x: W - PAD.r - 6, y: y(lv) - 5, class: 'ct-level-label', 'text-anchor': 'end' }, svg).textContent = `${reputationLevel(lv).emoji} ${reputationLevel(lv).label}`;
    }
    if (mode === 'ppg') {
      el('line', { x1: PAD.l, x2: W - PAD.r, y1: y(1.5), y2: y(1.5), class: 'ct-level-line' }, svg);
      el('text', { x: W - PAD.r - 6, y: y(1.5) - 5, class: 'ct-level-label', 'text-anchor': 'end' }, svg).textContent = '1,5 por partido';
    }
    const pts = values.map((v, i) => [x(i), y(v)]);
    const cls = mode === 'elo' ? 'elo' : mode === 'rep' ? 'rep' : 'ppg';
    // La reputación cambia a saltos (títulos, temporadas, despidos): se dibuja en escalones.
    const line = mode === 'rep'
      ? pts.map(([px, py], i) => (i ? `H${px.toFixed(1)} V${py.toFixed(1)}` : `M${px.toFixed(1)},${py.toFixed(1)}`)).join(' ')
      : pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
    el('path', { d: `${line} L${pts.at(-1)[0]},${H - PAD.b} L${pts[0][0]},${H - PAD.b} Z`, class: `cv-area ct-area-${cls}` }, svg);
    el('path', { d: line, class: `cv-line ct-line-${cls}` }, svg);
    if (mode === 'ppg') logs.forEach((l, i) => el('circle', { cx: x(i), cy: y(pointsOf(l)), r: logs.length > 80 ? 2 : 3.2, class: `ct-pt ct-pt-${resultOf(l)}` }, svg));
    for (const t of career?.titles ?? []) {
      const at = logs.findLastIndex((l) => l.seq <= (t.finishedSeq ?? Infinity) && l.teamId === t.championId);
      if (at >= 0) el('text', { x: x(at), y: H - 8, class: 'cv-cup', 'text-anchor': 'middle' }, svg).textContent = '🏆';
    }
    cursor = el('line', { y1: PAD.t - 18, y2: H - PAD.b, class: 'cv-cursor' }, svg);
    dot = el('circle', { r: 6.5, class: `cv-dot ct-dot-${cls}` }, svg);
    focus(index);
  }
  function focus(i) {
    index = Math.max(0, Math.min(logs.length - 1, i));
    slider.value = index;
    const l = logs[index], prev = logs[index - 1];
    cursor.setAttribute('x1', x(index)); cursor.setAttribute('x2', x(index));
    dot.setAttribute('cx', x(index)); dot.setAttribute('cy', y(valueOf(l)));
    const dElo = Number.isFinite(l.eloAfter) && Number.isFinite(l.eloBefore) ? l.eloAfter - l.eloBefore : null;
    const dRep = prev ? l.rep - prev.rep : 0;
    const delta = (d, digits = 1) => (d ? h('small', { class: d > 0 ? 'is-up' : 'is-down' }, ` ${d > 0 ? '+' : ''}${fixed(d, digits)}`) : null);
    const res = resultOf(l);
    replace(detail,
      h('div', { class: 'cv-detail-match' },
        h('small', null, `Partido ${index + 1} de ${logs.length} · `, l.season ? seasonLink(state, l.season) : '', ` · Fecha ${l.match.matchday}`),
        h('div', { class: 'cv-detail-score' }, crest(state, state.teams.get(l.teamId), 'sm'), h('strong', null, state.teams.get(l.teamId)?.name),
          h('a', { class: `cv-res cv-res-${res}`, href: `#/u/${state.meta.id}/match/${l.match.id}` }, `${l.gf}–${l.ga}`),
          h('strong', null, state.teams.get(l.opponentId)?.name), crest(state, state.teams.get(l.opponentId), 'sm'))),
      h('dl', { class: 'cv-detail-stats' },
        l.style ? h('div', null, h('dt', null, 'Estilo'), h('dd', { title: STYLES[l.style].label + (l.rivalStyle ? ' contra ' + STYLES[l.rivalStyle].label : '') }, STYLES[l.style].emoji, l.rivalStyle ? h('small', { class: 'muted' }, ` vs ${STYLES[l.rivalStyle].emoji}`) : null)) : null,
        h('div', null, h('dt', null, 'ELO'), h('dd', null, fmt(l.elo), delta(dElo))),
        h('div', null, h('dt', null, 'Reputación'), h('dd', null, fmt(l.rep), delta(dRep, 0))),
        h('div', null, h('dt', null, 'Prom. 10'), h('dd', null, fixed(l.ppg, 2)))));
  }
  const pick = (event) => {
    const box = svg.getBoundingClientRect();
    focus(logs.length < 2 ? 0 : Math.round((((event.clientX - box.left) / box.width) * W - PAD.l) / step));
  };
  svg.addEventListener('pointermove', pick);
  svg.addEventListener('pointerdown', pick);
  slider.oninput = () => focus(Number(slider.value));
  for (const [key, label] of modes) switcher.append(h('button', { type: 'button', 'aria-pressed': String(key === mode), onclick: (e) => {
    mode = key;
    for (const b of switcher.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    draw();
  } }, label));
  draw();
  return h('section', { class: 'panel cv-chart-panel' },
    h('div', { class: 'panel-head' }, h('h2', null, 'Partido a partido'), switcher),
    h('div', { class: 'cv-chart-wrap' }, svg), slider, detail,
    h('p', { class: 'muted small' }, 'Pasá el dedo o el mouse por el gráfico. La reputación sube y baja a saltos (títulos, temporadas, renovaciones, despidos) y las líneas marcan cada nivel. En Puntos, la línea es el promedio de los últimos 10 partidos y cada puntito, un resultado. 🏆 marca los títulos y el fondo cambia con cada club.'));
}

function heroTiles(state, person, logs) {
  const r = record(logs);
  const rep = reputationOf(state, person), level = reputationLevel(rep);
  const peakRep = Math.max(rep, ...logs.map((l) => l.rep));
  const peakElo = Math.max(...logs.map((l) => l.elo));
  const titles = coachLifeOf(state, person).titles ?? 0;
  const tiles = [
    ['Partidos', fmt(r.played), `${r.w} G · ${r.d} E · ${r.l} P`],
    ['Puntos', `${r.pts}%`, 'de los puntos en juego'],
    ['ELO de DT', fmt(logs.at(-1)?.elo), `pico ${fmt(peakElo)}`],
  ];
  return h('div', { class: 'cv-hero' },
    h('div', { class: `cv-hero-main ct-hero-rep rep-${level.id}` }, h('small', null, 'Reputación'),
      h('strong', { class: 'ct-rep-big' }, h('span', { 'aria-hidden': 'true' }, level.emoji), fmt(rep)),
      h('p', null, level.label, h('span', null, ` · pico ${fmt(peakRep)}`))),
    h('div', { class: 'cv-tiles' },
      tiles.map(([label, value, sub]) => h('div', { class: 'cv-tile' }, h('small', null, label), h('strong', null, value), h('span', null, sub))),
      h('div', { class: 'cv-tile cv-tile-gold' }, h('small', null, 'Títulos'), h('strong', null, fmt(titles)), h('span', null, titles ? 'como DT' : 'todavía ninguno'))));
}

function formPanel(state, logs) {
  const recent = logs.slice(-10).reverse();
  return h('section', { class: 'panel' }, h('h2', null, 'Forma reciente'),
    h('ol', { class: 'cv-form' }, recent.map((l) => {
      const res = resultOf(l);
      return h('li', null, h('a', { href: `#/u/${state.meta.id}/match/${l.match.id}`, title: `${state.teams.get(l.opponentId)?.name ?? ''} · ${l.gf}–${l.ga}` },
        crest(state, state.teams.get(l.opponentId), 'sm'), h('b', { class: `cv-res cv-res-${res}` }, { W: 'G', D: 'E', L: 'P' }[res]),
        h('small', null, `${l.gf}–${l.ga}`), h('small', { title: l.style ? STYLES[l.style].label : '' }, l.style ? STYLES[l.style].emoji : ' ')));
    })),
    h('p', { class: 'muted small' }, 'Del más reciente al más viejo, con el estilo que eligió en cada partido.'));
}

function streak(logs, test) {
  let best = 0, run = 0, now = 0;
  for (const l of logs) { run = test(l) ? run + 1 : 0; best = Math.max(best, run); }
  for (let i = logs.length - 1; i >= 0 && test(logs[i]); i--) now++;
  return { best, now };
}

function streaksPanel(logs) {
  const rows = [
    ['🔥', 'Victorias seguidas', streak(logs, (l) => l.gf > l.ga)],
    ['🛡️', 'Partidos seguidos sin perder', streak(logs, (l) => l.gf >= l.ga)],
    ['🧱', 'Partidos seguidos con el arco en cero', streak(logs, (l) => l.ga === 0)],
    ['🥶', 'Partidos seguidos sin ganar', streak(logs, (l) => l.gf <= l.ga)],
  ];
  return h('section', { class: 'panel' }, h('h2', null, 'Rachas'),
    h('ul', { class: 'cv-streaks' }, rows.map(([emoji, label, s]) => h('li', null, h('span', { class: 'life-emoji-sm', 'aria-hidden': 'true' }, emoji),
      h('div', null, h('small', null, label), h('p', null, h('strong', null, `Récord: ${s.best}`), s.now ? h('span', { class: 'cv-live' }, ` · en curso: ${s.now}`) : null))))));
}

function stylesPanel(state, person, logs) {
  const philo = PHILOSOPHIES[philosophyOf(state, person)];
  const rows = ['def', 'bal', 'off'].map((st) => ({ st, ...record(logs.filter((l) => l.style === st)) }));
  const total = Math.max(1, rows.reduce((n, r) => n + r.played, 0));
  const beats = { def: 'off', bal: 'def', off: 'bal' };
  const duels = logs.filter((l) => l.style && l.rivalStyle);
  const won = duels.filter((l) => beats[l.style] === l.rivalStyle), lost = duels.filter((l) => beats[l.rivalStyle] === l.style);
  return h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, 'Estilos'), h('small', { class: 'muted' }, `${philo.emoji} ${philo.label}`)),
    h('ul', { class: 'ct-styles' }, rows.map((r) => h('li', null,
      h('span', { class: 'ct-style-name' }, `${STYLES[r.st].emoji} ${STYLES[r.st].label}`),
      h('div', { class: 'cv-bar-track' }, h('span', { style: `--pct:${r.played ? Math.max(4, 100 * r.played / total) : 0}%` })),
      h('small', { class: 'muted' }, r.played ? `${r.played} PJ · ${r.w}-${r.d}-${r.l} · ${r.pts}% de los puntos` : 'No lo usó')))),
    duels.length ? h('div', { class: 'ct-duels' },
      h('div', { class: 'ct-duel is-won' }, h('small', null, 'Ganó la pulseada táctica'), h('strong', null, fmt(won.length)), h('span', null, `${record(won).pts}% de los puntos`)),
      h('div', { class: 'ct-duel' }, h('small', null, 'Empate en la pizarra'), h('strong', null, fmt(duels.length - won.length - lost.length)), h('span', null, `${record(duels.filter((l) => !won.includes(l) && !lost.includes(l))).pts}% de los puntos`)),
      h('div', { class: 'ct-duel is-lost' }, h('small', null, 'Perdió la pulseada'), h('strong', null, fmt(lost.length)), h('span', null, `${record(lost).pts}% de los puntos`))) : null);
}

export function coachEvolutionView(state, person) {
  const career = coachCareers(state).get(person.id);
  const logs = coachLogs(state, person.id);
  if (!logs.length) {
    return h('section', { class: 'panel cv-empty' }, h('span', { class: 'life-emoji', 'aria-hidden': 'true' }, '📋'),
      h('h2', null, 'Todavía no dirigió'), h('p', { class: 'muted' }, `Cuando ${person.name} dirija su primer partido, acá vas a ver su reputación, su ELO y sus puntos partido a partido.`));
  }
  return [heroTiles(state, person, logs), chartPanel(state, career, logs),
    h('div', { class: 'cv-two' }, formPanel(state, logs), streaksPanel(logs)),
    stylesPanel(state, person, logs)];
}

// ----- Historial de DT de un club -----
export function clubCoachHistory(state, team) {
  const stints = [...state.stints.values()].filter((s) => s.teamId === team.id && isCoach(s)).sort((a, b) => b.fromSeq - a.fromSeq);
  if (!stints.length) return null;
  const careers = coachCareers(state);
  const rows = stints.map((stint) => {
    const person = state.persons.get(stint.personId);
    if (!person) return null;
    const career = careers.get(person.id);
    const seasons = chrono(state, [...(career?.seasons.values() ?? [])].filter((r) => r.stintId === stint.id));
    const r = seasons.reduce((a, x) => ({ played: a.played + x.played, w: a.w + x.won, d: a.d + x.drawn, l: a.l + x.lost }), { played: 0, w: 0, d: 0, l: 0 });
    const pts = r.played ? Math.round(100 * (3 * r.w + r.d) / (3 * r.played)) : 0;
    const titles = titlesInStint(career?.titles ?? [], stint).length;
    const bond = person.coachLife?.bonds?.[team.id];
    const [endText, endClass] = endOf(stint);
    return h('li', { class: `ct-club-coach${stint.toSeq == null ? ' is-now' : ''}` },
      h('a', { class: 'ct-club-coach-face', href: `#/u/${state.meta.id}/person/${person.id}`, 'aria-hidden': 'true', tabindex: '-1' }, avatar(state, person, 'md')),
      h('div', { class: 'ct-club-coach-main' },
        h('div', { class: 'ct-club-coach-head' }, h('strong', null, personLink(state, person.id)), titles ? h('span', { class: 'ct-cups', title: `${titles} ${titles === 1 ? 'título' : 'títulos'}` }, '🏆'.repeat(Math.min(titles, 5))) : null),
        h('small', { class: 'muted' }, spanOf(state, seasons)),
        r.played ? h('div', { class: 'ct-club-coach-rec' },
          h('span', { class: 'ct-wdl' }, h('i', { class: 'w' }, r.w), h('i', { class: 'd' }, r.d), h('i', { class: 'l' }, r.l)),
          h('span', { class: 'ct-pts' }, h('span', { style: `--pct:${pts}%` })), h('small', null, `${pts}%`)) : h('small', { class: 'muted' }, 'Sin partidos')),
      h('div', { class: 'ct-club-coach-tags' }, bond !== undefined ? bondChip(bond) : null, h('span', { class: `ct-end ${endClass}` }, endText)));
  }).filter(Boolean);
  return h('section', { class: 'panel ct-club-history' },
    h('div', { class: 'panel-head' }, h('h2', null, 'Historial de DT'), h('small', { class: 'muted' }, `${plural(stints.length, 'etapa', 'etapas')} · del más nuevo al más viejo`)),
    h('ol', { class: 'ct-club-coaches' }, rows),
    h('p', { class: 'muted small' }, 'G-E-P y porcentaje de puntos con el club. El chip dice cómo lo recuerda la hinchada: de 🗑️ Basura a 👑 Leyenda.'));
}
