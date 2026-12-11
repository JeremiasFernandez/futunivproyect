import { h } from './dom.js';

// Un "?" chiquito al lado de un término raro: al pasar el mouse o tocarlo explica qué significa.
let openTip = null;
document.addEventListener('pointerdown', (e) => { if (openTip && !openTip.contains(e.target)) { openTip.classList.remove('is-open'); openTip = null; } });

export function infoTip(text, label = 'Qué es esto') {
  const tip = h('span', { class: 'info-tip' },
    h('button', { type: 'button', class: 'info-tip-btn', 'aria-label': label, onclick: (e) => {
      e.preventDefault(); e.stopPropagation();
      const open = !tip.classList.contains('is-open');
      openTip?.classList.remove('is-open');
      tip.classList.toggle('is-open', open);
      openTip = open ? tip : null;
    } }, '?'),
    h('span', { class: 'info-tip-text', role: 'tooltip' }, text));
  return tip;
}
