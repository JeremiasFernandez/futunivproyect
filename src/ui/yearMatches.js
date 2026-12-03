// "Partidos del año": los partidos jugados en el año actual del universo (solo ese año, nada de antes).
// Sirve para clubes, jugadores y técnicos.
import { h } from './dom.js';
import { crest } from './components.js';
import { historyIndex } from '../core/statistics.js';
import { currentYear, yearOf } from '../core/years.js';

const SHOWN = 8;
const resultOf = (gf, ga, pens) => (gf > ga ? 'W' : gf < ga ? 'L' : pens ? (pens.won ? 'W' : 'L') : 'D');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Filas cronológicas del año: { match, season, teamId, opponentId, gf, ga, location, extra }
function teamRows(state, teamId, year) {
  return (historyIndex(state).byTeam.get(teamId) ?? []).filter((r) => yearOf(r.season) === year);
}
function playerRows(state, personId, year) {
  return (historyIndex(state).byPlayer.get(personId) ?? []).filter((r) => yearOf(r.season) === year).map((r) => ({
    ...r, location: r.match.neutral ? 'neutral' : r.match.homeId === r.teamId ? 'home' : 'away',
    extra: [r.player.goals ? `⚽ ${r.player.goals}` : null, r.player.assists ? `🅰️ ${r.player.assists}` : null,
      Number.isFinite(r.player.rating) ? `Nota ${r.player.rating.toFixed(1)}` : null].filter(Boolean).join(' · '),
  }));
}
function coachRows(state, personId, year) {
  const rows = [];
  for (const entry of historyIndex(state).matches) {
    if (yearOf(entry.season) !== year) continue;
    const i = (entry.match.coaches ?? []).findIndex((c) => c?.id === personId);
    if (i < 0) continue;
    const teamId = i === 0 ? entry.match.homeId : entry.match.awayId;
    const row = entry.teams.find((t) => t.teamId === teamId);
    if (row) rows.push({ ...row, coachTeam: true });
  }
  return rows;
}

function pensOf(row) {
  const p = row.match.result?.pens;
  if (!p) return null;
  const home = row.match.homeId === row.teamId;
  const mine = home ? p.home : p.away, theirs = home ? p.away : p.home;
  return Number.isFinite(mine) && Number.isFinite(theirs) ? { mine, theirs, won: mine > theirs } : null;
}

function line(state, row, showOwnTeam) {
  const pens = pensOf(row);
  const res = resultOf(row.gf, row.ga, pens);
  const comp = state.competitions.get(row.season.competitionId);
  const opp = state.teams.get(row.opponentId);
  const where = row.location === 'home' ? 'L' : row.location === 'away' ? 'V' : 'N';
  return h('li', { class: 'ym-row' },
    h('a', { class: `cv-res cv-res-${res}`, href: `#/u/${state.meta.id}/match/${row.match.id}`, title: 'Ver el partido' },
      `${row.gf}–${row.ga}`, pens ? h('small', null, ` (${pens.mine}-${pens.theirs} p)`) : null),
    h('span', { class: 'ym-where', title: { L: 'Local', V: 'Visitante', N: 'Cancha neutral' }[where] }, where),
    showOwnTeam ? crest(state, state.teams.get(row.teamId), 'sm') : null,
    h('a', { class: 'ym-rival', href: `#/u/${state.meta.id}/team/${row.opponentId}` }, crest(state, opp, 'sm'), h('span', null, opp?.name ?? 'Rival')),
    h('small', { class: 'muted ym-comp' }, [comp?.name, row.extra].filter(Boolean).join(' · ')));
}

function panel(state, rows, { year, showOwnTeam = false, empty }) {
  const w = rows.filter((r) => resultOf(r.gf, r.ga, pensOf(r)) === 'W').length;
  const l = rows.filter((r) => resultOf(r.gf, r.ga, pensOf(r)) === 'L').length;
  const d = rows.length - w - l;
  const recent = rows.slice().reverse();
  const list = (items) => h('ol', { class: 'ym-list' }, items.map((r) => line(state, r, showOwnTeam)));
  return h('section', { class: 'panel year-matches' },
    h('div', { class: 'panel-head' }, h('h2', null, `Partidos del año ${year}`),
      rows.length ? h('span', { class: 'muted small' }, `${plural(rows.length, 'partido', 'partidos')} · ${w}G ${d}E ${l}P`) : null),
    rows.length ? list(recent.slice(0, SHOWN)) : h('p', { class: 'muted' }, empty),
    recent.length > SHOWN ? h('details', { class: 'ym-more' }, h('summary', null, `Ver los ${recent.length - SHOWN} anteriores del año`), list(recent.slice(SHOWN))) : null);
}

export function teamYearMatches(state, team) {
  const year = currentYear(state);
  return panel(state, teamRows(state, team.id, year), { year, empty: 'Todavía no jugó partidos este año.' });
}
export function playerYearMatches(state, person) {
  const year = currentYear(state);
  return panel(state, playerRows(state, person.id, year), { year, showOwnTeam: true, empty: 'Todavía no jugó partidos este año.' });
}
export function coachYearMatches(state, person) {
  const year = currentYear(state);
  return panel(state, coachRows(state, person.id, year), { year, showOwnTeam: true, empty: 'Todavía no dirigió partidos este año.' });
}
