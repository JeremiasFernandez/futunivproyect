import { h } from './dom.js';
import { stars } from '../core/importance.js';

// ---------- Trofeos según la importancia ----------
// Cada nivel tiene su copa: bronce (Menor), plata (Común), oro (Importante), oro con brillo (Grande)
// y la copa de leyenda (Máxima), más grande, con rayos y destellos.

const METAL = { 1: 'Bronce', 2: 'Plata', 3: 'Oro', 4: 'Oro', 5: 'Leyenda' };

export function trophyCup(level, { count = 1, size = 'md' } = {}) {
  return h('span', { class: `tr-cup tr-${level} tr-${size}`, 'aria-hidden': 'true' },
    level === 5 ? h('i', { class: 'tr-rays' }) : null,
    h('b', null, '🏆'),
    level === 5 ? h('i', { class: 'tr-spark' }, '✨') : null,
    count > 1 ? h('em', { class: 'tr-count' }, `×${count}`) : null);
}

export const tierClass = (level) => `tier-${level}`;
export const metalName = (level) => METAL[level];

// Fila resumen: "🏆 2 Máxima · 3 Importante · 1 Común".
export function levelSummary(groups) {
  return h('div', { class: 'tr-summary' }, groups.map(({ imp, count }) =>
    h('span', { class: `tr-pill tier-${imp.level}`, title: `${count} ${count === 1 ? 'título' : 'títulos'} de importancia ${imp.label}` },
      h('b', null, count), h('span', null, imp.label), h('small', null, stars(imp.level)))));
}
