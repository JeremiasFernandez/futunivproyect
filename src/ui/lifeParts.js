import { h } from './dom.js';
import { tierClass, tierTitle, tierTag } from './traitTier.js';
import { app } from './app-context.js';
import { icon } from './icons.js';
import { crest, teamLink, personLink } from './components.js';
import { TRAITS, BOND_LEVELS, bondIndex, bondLevel, bondProgress, moodLevel, isFavorite, toggleFavorite, isEternal, relationsOf } from '../core/lives.js';
import { answerRequest } from '../core/decisions.js';
import { valueText } from './economyParts.js';
import { toast } from './dom.js';

// Piezas visuales de los "jugadores vivos": ánimo, vínculo con los clubes, rasgos, hitos y favoritos.

export function favoriteButton(state, person, { label = true, onDark = false } = {}) {
  const on = isFavorite(state, person.id);
  return h('button', {
    type: 'button', class: `btn btn-small fav-btn${on ? ' is-on' : ''}${onDark ? ' btn-on-dark' : ''}`,
    'aria-pressed': String(on), title: on ? 'Dejar de seguir' : 'Seguir a este jugador',
    onclick: async (event) => {
      event.preventDefault();
      event.stopPropagation();
      await app.session.run((s) => toggleFavorite(s, person.id));
      app.refresh();
    },
  }, icon('star', 16), label ? (on ? 'Siguiendo' : 'Seguir') : h('span', { class: 'sr-only' }, on ? 'Dejar de seguir' : 'Seguir'));
}

export function moodChip(life) {
  const level = moodLevel(life.mood);
  return h('span', { class: `life-chip mood-${level.id}`, title: `Ánimo ${Math.round(life.mood)}/100` }, h('b', null, level.emoji), level.label);
}

export function bondChip(score, { short = false } = {}) {
  const level = bondLevel(score);
  return h('span', { class: `life-chip bond-${level.id}`, title: `Vínculo ${Math.round(score)}` }, h('b', null, level.emoji), short ? null : level.label);
}

// Los rasgos regalados (gifted) llevan borde dorado y la marca ✨ para distinguirlos de los de nacimiento.
export function traitChips(traits, gifted = []) {
  return h('ul', { class: 'trait-chips' }, traits.map((key) => {
    const g = gifted.includes(key);
    return h('li', { class: `trait-chip${g ? ' is-gifted' : ''}${tierClass(TRAITS[key])}`, title: tierTitle(TRAITS[key], g ? `${TRAITS[key].text} (regalado)` : TRAITS[key].text) }, h('b', null, TRAITS[key].emoji), TRAITS[key].label, g ? h('span', { class: 'gift-mark', 'aria-label': 'regalado' }, '✨') : null);
  }));
}

function meter(value, className) {
  return h('div', { class: `life-meter ${className}` }, h('span', { style: `--pct:${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }));
}

export function moodPanel(life) {
  const level = moodLevel(life.mood);
  return h('section', { class: `panel life-card mood-${level.id}` },
    h('p', { class: 'life-card-kicker' }, 'Ánimo'),
    h('div', { class: 'life-card-main' }, h('span', { class: 'life-emoji', 'aria-hidden': 'true' }, level.emoji),
      h('div', null, h('strong', null, level.label), h('small', null, `${Math.round(life.mood)} / 100`))),
    meter(life.mood / 100, 'meter-mood'),
    life.notes.length ? h('ul', { class: 'life-reasons' }, life.notes.slice(0, 4).map((n) =>
      h('li', { class: n.delta > 0 ? 'is-up' : n.delta < 0 ? 'is-down' : '' }, h('span', { 'aria-hidden': 'true' }, n.delta > 0 ? '▲' : n.delta < 0 ? '▼' : '•'), n.text)))
      : h('p', { class: 'muted small' }, 'Todavía no vivió partidos que lo marquen.'));
}

export function bondPanel(state, person, life, teamId) {
  const team = teamId && state.teams.get(teamId);
  if (!team) {
    return h('section', { class: 'panel life-card' }, h('p', { class: 'life-card-kicker' }, 'Con su club'),
      h('div', { class: 'life-card-main' }, h('span', { class: 'life-emoji', 'aria-hidden': 'true' }, person.retired ? '🧓' : '🧳'),
        h('div', null, h('strong', null, person.retired ? 'Retirado' : 'Sin club'), h('small', null, person.retired ? 'Ya colgó los botines' : 'Espera una oportunidad'))));
  }
  const score = life.bonds[teamId] ?? 0;
  const i = bondIndex(score);
  const level = BOND_LEVELS[i];
  const next = BOND_LEVELS[i + 1];
  return h('section', { class: `panel life-card bond-${level.id}` },
    h('p', { class: 'life-card-kicker' }, 'Con la hinchada de ', team.name),
    h('div', { class: 'life-card-main' }, h('span', { class: 'life-emoji', 'aria-hidden': 'true' }, level.emoji),
      h('div', null, h('strong', null, level.label), h('small', null, next ? `Camino a ${next.label}` : 'El escalón más alto'))),
    h('ol', { class: 'bond-ladder', 'aria-label': 'Escala de vínculo' }, BOND_LEVELS.map((l, k) =>
      h('li', { class: k < i ? 'is-past' : k === i ? 'is-now' : '', title: l.label }, h('span', { 'aria-hidden': 'true' }, l.emoji), h('small', null, l.label)))),
    meter(bondProgress(score), 'meter-bond'));
}

export function traitsPanel(state, person, life) {
  return h('section', { class: 'panel life-card' }, h('p', { class: 'life-card-kicker' }, 'Personalidad'),
    h('ul', { class: 'trait-list' }, life.traits.map((key) => { const g = (life.gifted ?? []).includes(key); return h('li', { class: `${g ? 'is-gifted' : ''}${tierClass(TRAITS[key])}`.trim() || null }, h('span', { class: 'life-emoji-sm', 'aria-hidden': 'true' }, TRAITS[key].emoji),
      h('div', null, h('strong', null, TRAITS[key].label, tierTag(TRAITS[key]), g ? h('span', { class: 'gift-tag' }, '✨ regalado') : null), h('small', null, TRAITS[key].text))); })),
    h('p', { class: 'muted small' }, isEternal(state, person) ? 'Jugador eterno: no envejece. Su suerte depende de cada partido.' : 'Los rasgos de nacimiento no cambian. Los marcados con ✨ se los regalaste vos desde Poderes.'));
}

export function ageText(state, person, life) {
  if (isEternal(state, person)) return 'Eterno';
  return `${life.age} años`;
}

export function milestoneList(state, items, { withPerson = false, empty = 'Todavía no hay hitos.' } = {}) {
  if (!items.length) return h('p', { class: 'muted' }, empty);
  return h('ol', { class: 'bio-list' }, items.map((item) => {
    const team = item.teamId && state.teams.get(item.teamId);
    return h('li', { class: `bio-item bio-${item.kind ?? item.type}` },
      team ? crest(state, team, 'sm') : h('span', { class: 'bio-dot', 'aria-hidden': 'true' }),
      h('div', null,
        withPerson ? h('p', { class: 'bio-who' }, personLink(state, item.personId)) : null,
        h('p', null, item.type === 'mood' ? `Ánimo: ${item.text}` : item.text),
        item.matchId && state.matches.get(item.matchId) ? h('a', { class: 'text-link small', href: `#/u/${state.meta.id}/match/${item.matchId}` }, 'Ver partido') : null));
  }));
}


export function relationsPanel(state, person) {
  const r = relationsOf(state, person.id);
  const rows = [];
  if (r.duo) rows.push(['🤝', 'Dupla', [personLink(state, r.duo.id), ` · ${r.duo.n} goles combinados`]]);
  if (r.victim) rows.push(['🎯', 'Víctima favorita', [teamLink(state, r.victim.id), ` · le hizo ${r.victim.n} goles`]]);
  if (r.nemesis) {
    const d = r.nemesis.duels;
    rows.push(['😈', r.nemesis.kind === 'principal' ? 'Némesis · clásico rival' : 'Némesis · clásico secundario', [personLink(state, r.nemesis.id), ' (', teamLink(state, r.nemesis.teamId), ')',
      d.played ? ` · ${d.played} ${d.played === 1 ? 'duelo' : 'duelos'}: ganó ${d.won}, empató ${d.played - d.won - d.lost}, perdió ${d.lost}` : ' · todavía no se enfrentaron']]);
  }
  if (r.feud) rows.push(['💢', 'Peleado con', [personLink(state, r.feud.coachId), ' (su DT)']]);
  for (const id of r.hatedAt) rows.push(['🚫', 'Lo odian en', [teamLink(state, id)]]);
  return h('section', { class: 'panel' }, h('h2', null, 'Relaciones'),
    rows.length ? h('ul', { class: 'relation-list' }, rows.map(([emoji, label, value]) =>
      h('li', null, h('span', { class: 'life-emoji-sm', 'aria-hidden': 'true' }, emoji), h('div', null, h('small', null, label), h('p', null, value)))))
      : h('p', { class: 'muted' }, 'Todavía no tiene duplas, víctimas ni némesis. Se forman jugando.'));
}

async function respond(person, accept) {
  try {
    const result = await app.session.run((s) => answerRequest(s, person.id, accept));
    const to = result.toTeamId && app.session.state.teams.get(result.toTeamId);
    toast(accept ? (to ? `${person.name} se fue a ${to.name}.` : `${person.name} quedó libre.`) : `${person.name} se queda, pero no está contento.`, 'ok');
  } catch (error) {
    toast(error.message, 'error');
  }
  app.refresh();
}

export function requestCard(state, person, { withPerson = false } = {}) {
  const req = person.life?.request;
  if (!req) return null;
  const from = state.teams.get(req.fromTeamId);
  const to = req.toTeamId && state.teams.get(req.toTeamId);
  return h('section', { class: 'panel request-card' },
    h('p', { class: 'life-card-kicker' }, 'Pedido de salida'),
    h('div', { class: 'request-route' },
      withPerson ? h('strong', { class: 'request-who' }, personLink(state, person.id), ' ', moodChip(person.life)) : null,
      from ? h('span', { class: 'request-club' }, crest(state, from, 'sm'), from.name) : null,
      h('span', { class: 'request-arrow', 'aria-hidden': 'true' }, '→'),
      to ? h('span', { class: 'request-club' }, crest(state, to, 'sm'), to.name) : h('span', { class: 'request-club muted' }, 'Quedar libre')),
    h('p', null, `"${req.reason}."`),
    to && from && valueText(state, person) ? h('p', { class: 'muted small' }, `Pase: ${valueText(state, person)} para ${from.name}`) : null,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-small', onclick: () => respond(person, true) }, 'Dejarlo ir'),
      h('button', { type: 'button', class: 'btn btn-small', onclick: () => respond(person, false) }, 'Que se quede')));
}

export function injuryChip(life) {
  if (life?.injury?.remaining > 0) return h('span', { class: `life-chip chip-injured sev-${life.injury.severity}`, title: life.injury.name },
    h('b', null, '🤕'), life.injury.remaining === 1 ? 'Vuelve en 1 partido' : `Afuera ${life.injury.remaining} partidos`);
  if (life?.rusty > 0) return h('span', { class: 'life-chip chip-rusty', title: 'Recién recuperado: le falta ritmo' }, h('b', null, '🩹'), 'Sin ritmo');
  return null;
}

export function injuryPanel(state, life) {
  const injury = life?.injury;
  if (!(injury?.remaining > 0)) return null;
  const done = injury.total - injury.remaining;
  return h('section', { class: `panel injury-card sev-${injury.severity}` },
    h('p', { class: 'life-card-kicker' }, 'Parte médico'),
    h('div', { class: 'life-card-main' }, h('span', { class: 'life-emoji', 'aria-hidden': 'true' }, '🤕'),
      h('div', null, h('strong', null, injury.name), h('small', null, `Lesión ${injury.severity} · ${injury.remaining === 1 ? 'vuelve en 1 partido' : `le faltan ${injury.remaining} de ${injury.total} partidos`}`))),
    h('div', { class: 'life-meter meter-injury' }, h('span', { style: `--pct:${Math.round(100 * done / injury.total)}%` })),
    injury.matchId && state.matches.get(injury.matchId) ? h('a', { class: 'text-link small', href: `#/u/${state.meta.id}/match/${injury.matchId}` }, 'Ver el partido donde se lesionó') : null);
}
