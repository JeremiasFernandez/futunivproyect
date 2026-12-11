import { h } from './dom.js';
import { formatBytes } from '../templateCatalog.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Tarjeta de una plantilla descargable. onUse(item, button) hace la descarga y crea el universo.
export function templateCard(item, onUse, { className = 'card template-card' } = {}) {
  const facts = [
    Number.isFinite(item.teams) ? plural(item.teams, 'club', 'clubes') : null,
    Number.isFinite(item.competitions) ? plural(item.competitions, 'competición', 'competiciones') : null,
    item.bytes ? formatBytes(item.bytes) : null,
  ].filter(Boolean);
  const status = item.outdated ? 'Hay una versión nueva: se actualiza al usarla.' : item.saved ? '✓ Guardada en tu dispositivo' : null;
  const button = h('button', { type: 'button', class: 'btn btn-primary' }, item.saved ? 'Usar plantilla' : 'Descargar y jugar');
  button.addEventListener('click', () => onUse(item, button));
  return h('article', { class: className },
    h('div', { class: 'template-cover' },
      item.image ? h('img', { src: item.image, alt: '', loading: 'lazy', onerror: (e) => { e.currentTarget.hidden = true; } }) : null,
      item.isNew ? h('span', { class: 'template-new' }, 'Nueva') : null),
    h('div', { class: 'stack' },
      h('h2', null, item.title),
      item.author ? h('small', { class: 'template-author' }, `por ${item.author}`) : null,
      item.description ? h('p', null, item.description) : null,
      facts.length ? h('p', { class: 'template-facts' }, facts.join(' · ')) : null,
      status ? h('small', { class: `template-status${item.outdated ? ' is-update' : ''}` }, status) : null,
      button));
}

// Texto del botón mientras baja.
export async function withDownloading(button, task) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Descargando…';
  try { return await task(); } finally { button.disabled = false; button.textContent = label; }
}
