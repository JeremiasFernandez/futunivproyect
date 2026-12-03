import { h } from './dom.js';
import { personLink, teamLink, crest } from './components.js';
import {
  economyEnabled, economyOf, economyLevelIndex, ECONOMY_LEVELS, squadValue, wageBill, mostValuable,
  playerValue, marketRankings, money, CATEGORIES, INCOME, EXPENSES,
} from '../core/economy.js';

// Piezas visuales de la economía de los clubes.

export function moneyChip(state, team, squad = squadValue(state, team.id)) {
  const eco = economyOf(state, team, squad);
  const level = ECONOMY_LEVELS[economyLevelIndex(eco.money, squad)];
  return h('span', { class: `life-chip eco-${level.id}`, title: level.text }, h('b', null, level.emoji), level.label);
}

export function valueText(state, person) {
  if (!economyEnabled(state)) return null;
  const v = playerValue(state, person);
  return v ? money(v) : null;
}

function flowRows(totals, keys, sign) {
  const max = Math.max(1, ...keys.map((k) => Math.abs(totals[k] ?? 0)));
  return keys.filter((k) => totals[k]).map((k) => h('li', { class: sign > 0 ? 'is-up' : 'is-down' },
    h('span', null, CATEGORIES[k]),
    h('span', { class: 'eco-bar', style: `--pct:${Math.round(Math.abs(totals[k]) / max * 100)}%` }),
    h('strong', null, money(Math.abs(totals[k])))));
}

export function economyPanel(state, team) {
  if (!economyEnabled(state) || team.soloPlayerId) return null;
  const squad = squadValue(state, team.id);
  const eco = economyOf(state, team, squad);
  const index = economyLevelIndex(eco.money, squad);
  const level = ECONOMY_LEVELS[index];
  const season = eco.season ?? {};
  const hasSeason = (season.wages ?? 0) > 0 || !eco.last; // la temporada arranca con su primer partido
  const totals = hasSeason ? season : eco.last?.totals ?? {};
  const income = INCOME.reduce((s, k) => s + (totals[k] ?? 0), 0);
  const spent = EXPENSES.reduce((s, k) => s + (totals[k] ?? 0), 0);
  const top = mostValuable(state, team.id, 5);
  return h('section', { class: `panel eco-card eco-${level.id}` },
    h('div', { class: 'eco-head' },
      h('div', { class: 'life-card-main' }, h('span', { class: 'life-emoji', 'aria-hidden': 'true' }, level.emoji),
        h('div', null, h('p', { class: 'life-card-kicker' }, 'La caja del club'), h('strong', { class: 'eco-money' }, money(eco.money)), h('small', null, `${level.label} · ${level.text}`))),
      h('ol', { class: 'fans-ladder eco-ladder', 'aria-label': 'Estado económico' }, ECONOMY_LEVELS.map((l, k) =>
        h('li', { class: k === index ? 'is-now' : '', title: l.text }, h('span', { 'aria-hidden': 'true' }, l.emoji), h('small', null, l.label))))),
    h('dl', { class: 'fans-effects eco-facts' },
      h('div', null, h('dt', null, 'Valor del plantel'), h('dd', null, money(squad))),
      h('div', null, h('dt', null, 'Sueldos por temporada'), h('dd', null, money(wageBill(squad)))),
      h('div', null, h('dt', null, hasSeason ? 'Balance de la temporada' : 'Balance de la temporada pasada'),
        h('dd', { class: income - spent >= 0 ? 'is-up' : 'is-down' }, `${income - spent >= 0 ? '+' : ''}${money(income - spent)}`))),
    h('div', { class: 'eco-body' },
      h('div', null,
        h('h3', { class: 'eco-sub' }, hasSeason ? 'Esta temporada' : eco.last ? 'La temporada pasada' : 'Esta temporada'),
        income || spent ? h('ul', { class: 'eco-flow' }, flowRows(totals, INCOME, 1), flowRows(totals, EXPENSES, -1))
          : h('p', { class: 'muted small' }, 'Todavía no se movió la plata.')),
      h('div', null,
        h('h3', { class: 'eco-sub' }, 'Los que más valen'),
        top.length ? h('ol', { class: 'eco-top' }, top.map(({ person, value }) => h('li', null, personLink(state, person.id), h('strong', null, money(value)))))
          : h('p', { class: 'muted small' }, 'Sin jugadores.'),
        eco.notes?.length ? [h('h3', { class: 'eco-sub' }, 'Movimientos'), h('ul', { class: 'life-reasons' }, eco.notes.slice(0, 5).map((n) =>
          h('li', { class: n.amount > 0 ? 'is-up' : n.amount < 0 ? 'is-down' : '' }, h('span', { 'aria-hidden': 'true' }, n.amount > 0 ? '▲' : n.amount < 0 ? '▼' : '•'),
            n.text, n.amount ? h('b', null, ` ${money(Math.abs(n.amount))}`) : null)))] : null)));
}

function rankList(title, rows, empty = 'Sin datos todavía.') {
  return h('article', { class: 'panel eco-rank' }, h('h3', null, title),
    rows.length ? h('ol', null, rows) : h('p', { class: 'muted small' }, empty));
}

export function marketPanel(state) {
  if (!economyEnabled(state)) return null;
  const r = marketRankings(state, 8);
  const club = (t) => h('span', { class: 'stat-team' }, crest(state, t, 'sm'), teamLink(state, t.id));
  return h('section', { class: 'market-panel' },
    h('h2', null, '💰 Mercado'),
    h('div', { class: 'eco-ranks' },
      rankList('Clubes más ricos', r.richest.map((x) => h('li', null, club(x.team), h('strong', null, money(x.money))))),
      rankList('Planteles más caros', r.squads.map((x) => h('li', null, club(x.team), h('strong', null, money(x.squad))))),
      rankList('Jugadores más valiosos', r.players.map((x) => h('li', null, personLink(state, x.person.id), h('small', { class: 'muted' }, ` ${x.team.name}`), h('strong', null, money(x.value))))),
      rankList('Ventas récord', r.sales.map((x) => h('li', null, personLink(state, x.personId),
        h('small', { class: 'muted' }, ` ${state.teams.get(x.fromTeamId)?.name ?? '?'} → ${state.teams.get(x.toTeamId)?.name ?? '?'}`), h('strong', null, money(x.fee))))),
      rankList('Clubes más endeudados', r.poorest.filter((x) => x.money < 0).map((x) => h('li', null, club(x.team), h('strong', { class: 'is-down' }, money(x.money)))), 'Ningún club debe plata. Por ahora.')));
}
