import { h } from './dom.js';
import { FAN_LEVELS, fanLevelIndex, fansOf, fanMeter } from '../core/fans.js';
import { matchBalance } from '../core/simulation.js';

// Piezas visuales de la hinchada viva.

export function fanChip(team, { short = false } = {}) {
  const fans = fansOf(team);
  const level = FAN_LEVELS[fanLevelIndex(fans.mood)];
  return h('span', { class: `life-chip fans-${level.id}`, title: `Hinchada ${level.label} (${Math.round(fans.mood)})` }, h('b', null, level.emoji), short ? null : level.label);
}

const percent = (factor) => {
  const n = Math.round((factor - 1) * 100);
  return n === 0 ? 'normal' : `${n > 0 ? '+' : ''}${n} %`;
};

export function fansPanel(state, team) {
  const fans = fansOf(team);
  const index = fanLevelIndex(fans.mood);
  const level = FAN_LEVELS[index];
  const balance = matchBalance(state);
  const pushes = index === 3 || balance === 'poco' || balance === 'aleatorio' ? null : index > 3 ? 'empuja al equipo de local' : 'le pesa al equipo de local';
  const pressure = level.pressure >= 1.3 ? 'muy alta' : level.pressure > 1 ? 'alta' : level.pressure < 1 ? 'baja' : 'normal';
  return h('section', { class: `panel fans-card fans-${level.id}` },
    h('div', { class: 'fans-head' },
      h('div', { class: 'life-card-main' }, h('span', { class: 'life-emoji', 'aria-hidden': 'true' }, level.emoji),
        h('div', null, h('p', { class: 'life-card-kicker' }, 'La hinchada'), h('strong', null, level.label), h('small', null, `Humor ${Math.round(fans.mood)} de 100`))),
      h('ol', { class: 'fans-ladder', 'aria-label': 'Escala de humor de la hinchada' }, FAN_LEVELS.map((l, k) =>
        h('li', { class: k === index ? 'is-now' : '', title: l.label }, h('span', { 'aria-hidden': 'true' }, l.emoji), h('small', null, l.label))))),
    h('div', { class: 'life-meter meter-fans' }, h('span', { style: `--pct:${Math.round(fanMeter(fans.mood) * 100)}%` })),
    h('div', { class: 'fans-body' },
      fans.notes.length ? h('ul', { class: 'life-reasons' }, fans.notes.slice(0, 5).map((n) =>
        h('li', { class: n.delta > 0 ? 'is-up' : n.delta < 0 ? 'is-down' : '' }, h('span', { 'aria-hidden': 'true' }, n.delta > 0 ? '▲' : n.delta < 0 ? '▼' : '•'), n.text)))
        : h('p', { class: 'muted small' }, 'La tribuna espera el primer partido para opinar.'),
      h('dl', { class: 'fans-effects' },
        h('div', null, h('dt', null, 'Público en la cancha'), h('dd', null, percent(level.crowd))),
        h('div', null, h('dt', null, 'Crecimiento de hinchas'), h('dd', null, percent(level.growth))),
        h('div', null, h('dt', null, 'Presión sobre el DT'), h('dd', null, pressure)),
        h('div', null, h('dt', null, 'Cariño a los jugadores'), h('dd', null, percent(level.bond))),
        pushes ? h('div', null, h('dt', null, 'En la cancha'), h('dd', null, pushes)) : null)));
}
