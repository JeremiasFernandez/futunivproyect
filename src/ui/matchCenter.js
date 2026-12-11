// Piezas visuales de la ficha del partido: marcador grande, crónica, línea de tiempo,
// cancha con las formaciones y las notas, barras de estadísticas y planillas.
import { h } from './dom.js';
import { crest, entityImage, link, posClass, ROLE_SHORT, mediaBadge } from './components.js';
import { statNumber } from './statsParts.js';
import { EVENT_TEXT } from './matchPlayback.js';
import { GOALKEEPER } from '../core/constants.js';
import { shownTeamElo, shownTeamEloDelta } from '../core/elo.js';
import { STYLES, PHILOSOPHIES } from '../core/coachStyle.js';
import { formationOf, pitchSpots, averageRating, ratingBand, ratingText, GOAL_TYPES } from '../core/matchStory.js';

const decimal = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const short = (name) => {
  const words = String(name ?? '').trim().split(/\s+/);
  return words.length > 1 ? `${words[0][0]}. ${words.slice(1).join(' ')}` : words[0];
};
const personHref = (state, id) => state.persons.has(id) ? `#/u/${state.meta.id}/person/${id}` : null;

export function ratingBubble(rating, { size = 'sm', star = false } = {}) {
  if (!Number.isFinite(rating)) return null;
  return h('span', { class: `rating-bubble rb-${size} rb-${ratingBand(rating)}`, title: `Nota del partido: ${ratingText(rating)}` },
    star ? h('span', { class: 'rb-star', 'aria-hidden': 'true' }, '★') : null, ratingText(rating));
}

function personFace(state, p, size = 'md') {
  const entity = state.persons.get(p.id) ?? { id: p.id, name: p.name };
  return h('span', { class: `mc-face mc-face-${size}` }, entityImage(state, entity, false));
}

// Íconos chicos de lo que hizo cada jugador: goles, asistencias, tarjetas, lesión.
function playerMarks(p, injured) {
  const marks = [];
  for (let i = 0; i < Math.min(p.goals, 4); i++) marks.push(h('span', { class: 'mk mk-goal', title: 'Gol' }, '⚽'));
  if (p.goals > 4) marks.push(h('span', { class: 'mk mk-more' }, `×${p.goals}`));
  for (let i = 0; i < Math.min(p.assists, 3); i++) marks.push(h('span', { class: 'mk mk-assist', title: 'Asistencia' }, 'A'));
  if (p.yellows && p.red !== 'secondYellow') marks.push(h('span', { class: 'mk mk-yellow', title: 'Amarilla' }));
  if (p.red) marks.push(h('span', { class: 'mk mk-red', title: p.red === 'secondYellow' ? 'Doble amarilla' : 'Roja' }));
  if (injured) marks.push(h('span', { class: 'mk mk-injury', title: 'Se lesionó' }, '✚'));
  return marks.length ? h('span', { class: 'pp-marks' }, marks) : null;
}

// ---------- Marcador grande ----------
export function scoreHero(state, match, { label, compName, story, host, actions, extras }) {
  const result = match.result;
  const report = match.report;
  const teams = [match.homeId, match.awayId].map((id) => state.teams.get(id));
  const scorers = (teamId) => {
    if (!report) return null;
    const goals = report.events.filter((e) => !e.kick && GOAL_TYPES.has(e.type) && e.teamId === teamId);
    if (!goals.length) return null;
    const names = new Map(report.sides.flatMap((s) => s.players.map((p) => [p.id, p.name])));
    const byPlayer = new Map();
    for (const g of goals) {
      const key = g.playerId;
      if (!byPlayer.has(key)) byPlayer.set(key, []);
      byPlayer.get(key).push(g.minute + '′' + (g.type === 'penaltyGoal' ? ' (p)' : ''));
    }
    return h('ul', { class: 'hero-scorers' }, [...byPlayer].map(([id, mins]) => h('li', null, h('span', { 'aria-hidden': 'true' }, '⚽ '), short(names.get(id)), ' ', h('small', null, mins.join(', ')))));
  };
  const outcome = (teamId) => !story ? '' : story.winnerId === teamId ? ' is-winner' : story.loserId === teamId ? ' is-loser' : '';
  const side = (t, cls) => h('div', { class: `hero-team ${cls}${outcome(t.id)}` },
    h('a', { class: 'hero-team-link', href: `#/u/${state.meta.id}/team/${t.id}` }, crest(state, t, 'lg'), h('strong', null, t.name)),
    scorers(t.id));
  const status = !result ? 'Por jugarse' : result.pens ? 'Final · penales' : result.extraTime ? 'Final · prórroga' : 'Final';
  return h('section', { class: 'match-hero' + (result ? ' is-played' : ' is-pending') },
    h('div', { class: 'hero-glow', 'aria-hidden': 'true' }),
    h('div', { class: 'hero-top' }, extras.back, h('span', { class: 'hero-league' }, compName)),
    h('h1', { id: 'match-heading', tabindex: '-1', class: 'hero-title' }, label),
    extras.badges.length ? h('div', { class: 'hero-badges' }, extras.badges) : null,
    host,
    h('div', { class: 'detail-score hero-board' },
      side(teams[0], 'hero-home'),
      h('div', { class: 'hero-center' },
        result ? h('div', { class: 'hero-score' },
          h('span', { class: 'hero-digit' + outcome(match.homeId) }, result.home), h('span', { class: 'hero-dash' }, '–'), h('span', { class: 'hero-digit' + outcome(match.awayId) }, result.away))
          : h('div', { class: 'hero-vs' }, 'VS'),
        h('span', { class: 'hero-status' + (result ? ' is-final' : '') }, status),
        result?.extraTime && report ? h('small', { class: 'hero-sub' }, `90′: ${report.regular.home}–${report.regular.away}`) : null,
        result?.pens ? h('small', { class: 'hero-sub hero-pens' }, `Penales ${result.pens.home}–${result.pens.away}`) : null),
      side(teams[1], 'hero-away')),
    actions);
}

// ---------- Crónica ----------
export function storyCard(story) {
  if (!story) return null;
  return h('section', { class: 'panel mc-story' },
    h('p', { class: 'mc-kicker' }, story.kicker),
    h('h2', { class: 'mc-headline' }, story.headline),
    story.tags.length ? h('ul', { class: 'mc-tags' }, story.tags.slice(0, 8).map((t) => h('li', { class: `mc-tag tag-${t.tone}` }, t.text))) : null);
}

// ---------- Línea de tiempo ----------
export function momentumBar(report, homeId) {
  const total = report.minutes ?? 90;
  const events = report.events.filter((e) => !e.kick);
  // Goles muy cercanos se apilan en otra fila para que no se tapen.
  const lanes = { home: [], away: [] };
  const used = { home: 0, away: 0 };
  const laneOf = (e, key) => {
    const at = (e.minute / total) * 100;
    let lane = lanes[key].findIndex((last) => at - last >= 7);
    if (lane === -1) { lane = lanes[key].length; lanes[key].push(at); } else lanes[key][lane] = at;
    used[key] = Math.max(used[key], lane + 1);
    return lane;
  };
  const mark = (e) => {
    const goal = GOAL_TYPES.has(e.type);
    const home = e.teamId === homeId;
    const kind = goal ? 'goal' : e.type === 'yellow' ? 'yellow' : e.type === 'penaltyMiss' ? 'miss' : 'red';
    const lane = goal ? laneOf(e, home ? 'home' : 'away') : 0;
    return h('span', { class: `mb-mark mb-${kind} ${home ? 'mb-home' : 'mb-away'}`, style: `--at:${Math.min(100, (e.minute / total) * 100)}%;--lane:${lane}`, title: `${e.minute}′ · ${EVENT_TEXT[e.type]}` },
      goal ? h('span', { class: 'mb-ball' }, '⚽') : kind === 'miss' ? '✕' : null, goal ? h('small', null, e.minute + '′') : null);
  };
  const ticks = [45, ...(total > 90 ? [90, 105] : [])];
  const marks = events.map(mark);
  return h('div', { class: 'momentum', role: 'img', 'aria-label': 'Línea de tiempo del partido', style: `--up:${Math.max(0, used.home - 1)};--down:${Math.max(0, used.away - 1)}` },
    h('div', { class: 'mb-track' },
      ticks.map((m) => h('span', { class: 'mb-tick', style: `--at:${(m / total) * 100}%` }, h('small', null, m + '′'))),
      marks),
    h('div', { class: 'mb-ends' }, h('small', null, '0′'), h('small', null, total + '′')));
}

export function eventFeed(report, homeId) {
  const names = new Map(report.sides.flatMap((side) => side.players.map((p) => [p.id, p.name])));
  let home = 0, away = 0;
  const regular = report.events.filter((e) => !e.kick);
  const rows = regular.map((e) => {
    const goal = GOAL_TYPES.has(e.type);
    const isHome = e.teamId === homeId;
    if (goal) { if (isHome) home++; else away++; }
    const icon = goal ? '⚽' : e.type === 'yellow' ? h('span', { class: 'mk mk-yellow' }) : e.type === 'penaltyMiss' ? '✕' : h('span', { class: 'mk mk-red' });
    const body = h('div', { class: 'feed-body' },
      h('span', { class: 'feed-icon' }, icon),
      h('div', null,
        h('strong', null, names.get(e.playerId) ?? '—'),
        h('small', null, goal ? (e.assistId ? `Asistencia de ${names.get(e.assistId)}` : EVENT_TEXT[e.type]) : e.type === 'penaltyMiss' ? (e.saved ? 'Penal atajado' : 'Penal afuera') : EVENT_TEXT[e.type])));
    return h('li', { class: `feed-row ${isHome ? 'feed-home' : 'feed-away'}${goal ? ' is-goal' : ''}` },
      h('div', { class: 'feed-side feed-l' }, isHome ? body : null),
      h('div', { class: 'feed-min' }, h('b', null, e.minute + '′'), goal ? h('small', null, `${home}-${away}`) : null),
      h('div', { class: 'feed-side feed-r' }, isHome ? null : body));
  });
  const half = regular.findIndex((e) => e.minute > 45);
  if (regular.length) rows.splice(half === -1 ? rows.length : half, 0, h('li', { class: 'feed-break' }, h('span', null, 'Entretiempo')));
  return h('ol', { class: 'feed' }, rows.length ? rows : h('li', { class: 'feed-empty muted' }, 'Sin goles, penales ni tarjetas.'));
}

export function shootoutBoard(state, report, homeId) {
  const kicks = report.events.filter((e) => e.kick);
  if (!kicks.length) return null;
  const names = new Map(report.sides.flatMap((side) => side.players.map((p) => [p.id, p.name])));
  const row = (side) => h('div', { class: 'so-row' },
    crest(state, state.teams.get(side.teamId), 'sm'), h('strong', null, side.name),
    h('ol', { class: 'so-kicks' }, kicks.filter((k) => k.teamId === side.teamId).map((k) =>
      h('li', { class: k.type === 'shootoutGoal' ? 'so-in' : 'so-out', title: `${names.get(k.playerId)} · ${EVENT_TEXT[k.type]}` }, k.type === 'shootoutGoal' ? '✓' : '✕'))));
  return h('div', { class: 'shootout-board' }, h('h3', null, 'Tanda de penales'), report.sides.map(row));
}

// ---------- Figura ----------
export function heroPlayerCard(state, report) {
  const all = report.sides.flatMap((side) => side.players.map((p) => ({ p, side })));
  const rated = all.filter(({ p }) => Number.isFinite(p.rating));
  if (!rated.length) return null;
  const { p, side } = rated.reduce((a, b) => (b.p.rating > a.p.rating ? b : a));
  const facts = [
    p.goals ? [p.goals, p.goals === 1 ? 'Gol' : 'Goles'] : null, p.assists ? [p.assists, p.assists === 1 ? 'Asistencia' : 'Asistencias'] : null,
    p.saves ? [p.saves, 'Atajadas'] : null, p.tackles ? [p.tackles, 'Entradas'] : null, p.shots ? [p.shots, 'Tiros'] : null,
    [p.minutes, 'Minutos'],
  ].filter(Boolean).slice(0, 4);
  const href = personHref(state, p.id);
  return h(href ? 'a' : 'div', { class: `panel mvp-card ${posClass(p.role)}`, href },
    h('span', { class: 'mvp-ribbon' }, '★ Figura del partido'),
    h('div', { class: 'mvp-main' },
      personFace(state, p, 'xl'),
      h('div', { class: 'mvp-text' },
        h('strong', { class: 'mvp-name' }, p.name),
        h('small', null, state.teams.get(side.teamId)?.soloPlayerId === p.id ? 'Jugador único' : `${ROLE_SHORT[p.role] ?? ''} · ${side.name}`),
        h('div', { class: 'mvp-facts' }, facts.map(([n, l]) => h('span', null, h('b', null, n), h('small', null, l))))),
      ratingBubble(p.rating, { size: 'xl' })));
}

// ---------- Estadísticas ----------
const METRICS = [
  ['Posesión', 'possession', '%'], ['Goles esperados (xG)', 'xg'], ['Tiros', 'shots'], ['Tiros al arco', 'onTarget'],
  ['Córners', 'corners'], ['Atajadas', 'saves'], ['Faltas', 'fouls', '', true], ['Distancia recorrida', 'distanceKm', ' km'],
];
export function statBars(home, away, keys = null) {
  const rows = METRICS.filter(([, key]) => !keys || keys.includes(key)).filter(([, key]) => Number.isFinite(home.stats[key]) || Number.isFinite(away.stats[key]));
  return h('div', { class: 'stat-bars' }, rows.map(([label, key, suffix = '', lowerBetter]) => {
    const a = home.stats[key] ?? 0, b = away.stats[key] ?? 0;
    const total = a + b || 1;
    const lead = a === b ? 0 : (a > b) !== Boolean(lowerBetter) ? 1 : -1;
    return h('div', { class: 'sb-row' + (key === 'possession' ? ' sb-poss' : '') },
      h('div', { class: 'sb-head' },
        h('b', { class: lead > 0 ? 'is-lead' : '' }, statNumber(a) + suffix), h('span', null, label), h('b', { class: lead < 0 ? 'is-lead' : '' }, statNumber(b) + suffix)),
      h('div', { class: 'sb-track' },
        h('span', { class: 'sb-home' + (lead > 0 ? ' is-lead' : ''), style: `--w:${(a / total) * 100}%` }),
        h('span', { class: 'sb-away' + (lead < 0 ? ' is-lead' : ''), style: `--w:${(b / total) * 100}%` })));
  }));
}

export function eloSwing(home, away) {
  const one = (side) => {
    const delta = Math.round(shownTeamEloDelta(side.eloAfter - side.eloBefore) * 10) / 10;
    return h('div', { class: 'elo-swing' },
      h('small', null, side.name),
      h('strong', null, decimal.format(Math.round(shownTeamElo(side.eloAfter)))),
      h('span', { class: delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : 'is-even' }, (delta > 0 ? '▲ +' : delta < 0 ? '▼ ' : '= ') + decimal.format(delta)));
  };
  if (!Number.isFinite(home.eloAfter)) return null;
  return h('div', { class: 'elo-swings' }, one(home), h('span', { class: 'elo-label' }, 'ELO'), one(away));
}

// ---------- Cancha ----------
function teamBar(state, side, where) {
  const team = state.teams.get(side.teamId);
  const avg = averageRating(side.players);
  return h('div', { class: `mpitch-head mpitch-head-${where}` },
    team ? crest(state, team, 'sm') : null,
    h('div', { class: 'mpitch-head-name' }, h('strong', null, side.name),
      side.coach ? h('small', null, 'DT ', side.coach.name, side.style ? ` · ${STYLES[side.style].emoji} ${STYLES[side.style].label}` : '') : null),
    h('span', { class: 'mpitch-formation', title: 'Formación' }, formationOf(side.players).label || '—'),
    avg !== null ? ratingBubble(avg, { size: 'md' }) : null);
}

export function pitchView(state, report, homeId) {
  const [home, away] = report.sides;
  const injured = new Set((report.injuries ?? []).map((i) => i.playerId));
  const rated = report.sides.flatMap((s) => s.players).filter((p) => Number.isFinite(p.rating));
  const best = rated.length ? Math.max(...rated.map((p) => p.rating)) : null;
  const node = ({ player: p, x, y }, sideIndex) => {
    const href = personHref(state, p.id);
    return h(href ? 'a' : 'div', {
      class: `mpitch-player ${posClass(p.role)}${p.red ? ' is-off' : ''}${p.rating === best ? ' is-mvp' : ''}`,
      href, style: `--x:${x.toFixed(2)};--y:${y.toFixed(2)};--d:${sideIndex * 60}ms`,
      title: `${p.name} · ${ROLE_SHORT[p.role] ?? ''}${Number.isFinite(p.rating) ? ' · nota ' + ratingText(p.rating) : ''}`,
    },
    h('span', { class: 'pp-avatar' }, personFace(state, p, 'pitch'), ratingBubble(p.rating, { star: p.rating === best }), playerMarks(p, injured.has(p.id))),
    h('span', { class: 'pp-name' }, p.red ? h('span', { class: 'mk mk-red mk-inline' }) : null, short(p.name)));
  };
  const spots = [...pitchSpots(home.players).map((s) => node(s, 0)), ...pitchSpots(away.players, true).map((s) => node(s, 1))];
  const noRatings = !rated.length;
  return h('div', { class: 'mpitch-wrap' },
    teamBar(state, home, 'home'),
    h('div', { class: 'mpitch' },
      h('div', { class: 'mpitch-lines', 'aria-hidden': 'true' },
        h('span', { class: 'pl-mid' }), h('span', { class: 'pl-circle' }), h('span', { class: 'pl-spot' }),
        h('span', { class: 'pl-box pl-box-home' }), h('span', { class: 'pl-box pl-box-away' }),
        h('span', { class: 'pl-small pl-small-home' }), h('span', { class: 'pl-small pl-small-away' })),
      spots),
    teamBar(state, away, 'away'),
    noRatings ? h('p', { class: 'muted small mpitch-note' }, 'Este partido se jugó antes de que se guardaran las notas de cada jugador.') : null,
    h('ul', { class: 'mpitch-legend' },
      h('li', null, ratingBubble(9), ' Crack'), h('li', null, ratingBubble(7.5), ' Bien'), h('li', null, ratingBubble(6.5), ' Cumplió'), h('li', null, ratingBubble(5.2), ' Flojo'),
      h('li', null, h('span', { class: 'mk mk-goal' }, '⚽'), ' Gol'), h('li', null, h('span', { class: 'mk mk-assist' }, 'A'), ' Asistencia'),
      h('li', null, h('span', { class: 'mk mk-yellow' }), ' Amarilla'), h('li', null, h('span', { class: 'mk mk-red' }), ' Roja'), h('li', null, h('span', { class: 'mk mk-injury' }, '✚'), ' Lesión')));
}

// ---------- Planillas ----------
const ROLE_RANK = { arquero: 0, defensor: 1, mediocampista: 2, delantero: 3 };
export function playerSheet(state, side) {
  const players = [...side.players].sort((a, b) => (ROLE_RANK[a.role] ?? 4) - (ROLE_RANK[b.role] ?? 4) || (b.rating ?? 0) - (a.rating ?? 0));
  const columns = ['Jugador', 'Nota', 'Min', 'G', 'A', 'xG', 'Tiros', 'Al arco', 'Ataj.', 'Entr.', 'Faltas', 'TA', 'TR', 'Media'];
  return h('section', { class: 'panel sheet' },
    h('div', { class: 'sheet-head' }, crest(state, state.teams.get(side.teamId), 'sm'), h('h2', null, side.name),
      averageRating(side.players) !== null ? h('span', { class: 'sheet-avg' }, 'Promedio ', ratingBubble(averageRating(side.players), { size: 'md' })) : null),
    side.coach ? h('p', { class: 'muted small' }, 'DT · ', link(`#/u/${state.meta.id}/person/${side.coach.id}`, side.coach.name),
      side.style ? ` · ${STYLES[side.style].emoji} ${STYLES[side.style].label}` : '', side.philo ? ` (${PHILOSOPHIES[side.philo].emoji} ${PHILOSOPHIES[side.philo].label})` : '') : null,
    h('div', { class: 'table-wrap' }, h('table', { class: 'match-stats player-match-stats sheet-table' },
      h('thead', null, h('tr', null, columns.map((label) => h('th', { scope: 'col' }, label)))),
      h('tbody', null, players.map((p) => h('tr', { class: p.role === GOALKEEPER ? 'is-gk' : null },
        h('th', { scope: 'row' }, h('span', { class: 'sheet-player' }, personFace(state, p, 'sm'),
          h('span', null, personHref(state, p.id) ? link(personHref(state, p.id), p.name) : p.name, h('small', { class: `sheet-pos ${posClass(p.role)}` }, ROLE_SHORT[p.role] ?? '')))),
        h('td', null, ratingBubble(p.rating) ?? '—'),
        [p.minutes, p.goals, p.assists, statNumber(p.xg), p.shots, statNumber(p.onTarget), p.saves, p.tackles,
          p.fouls, p.yellows, Number(!!p.red), p.mediaAfter ? mediaBadge(p.mediaAfter) : '—'].map((value) => h('td', null, value ?? '—'))))))));
}
