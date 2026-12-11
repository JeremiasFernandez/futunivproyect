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

// Tarjeta de la grilla de Plantillas: se toca para ver la ficha; la estrella marca favorita y el botón juega directo.
export function templateTile(item, { onOpen, onUse, onFavorite }) {
  const facts = [
    Number.isFinite(item.teams) ? plural(item.teams, 'club', 'clubes') : null,
    Number.isFinite(item.competitions) ? plural(item.competitions, 'competición', 'competiciones') : null,
    item.bytes ? formatBytes(item.bytes) : null,
  ].filter(Boolean);
  const fav = h('button', { type: 'button', class: `tpl-star${item.favorite ? ' is-on' : ''}`, 'aria-pressed': String(!!item.favorite),
    'aria-label': item.favorite ? `Quitar ${item.title} de favoritas` : `Agregar ${item.title} a favoritas`, title: 'Favorita' }, item.favorite ? '★' : '☆');
  fav.addEventListener('click', (e) => { e.stopPropagation(); onFavorite(item, fav); });
  const play = h('button', { type: 'button', class: 'btn btn-primary btn-small' }, item.saved || item.mine ? 'Jugar' : 'Descargar y jugar');
  play.addEventListener('click', (e) => { e.stopPropagation(); onUse(item, play); });
  const more = h('button', { type: 'button', class: 'btn btn-small' }, 'Ver detalles');
  more.addEventListener('click', (e) => { e.stopPropagation(); onOpen(item); });
  const card = h('article', { class: 'tpl-card', tabindex: '0', 'aria-label': `${item.title}: ver detalles` },
    h('div', { class: 'tpl-cover' },
      item.image ? h('img', { src: item.image, alt: '', loading: 'lazy', onerror: (e) => { e.currentTarget.hidden = true; } }) : h('span', { class: 'tpl-cover-empty', 'aria-hidden': 'true' }, '🏟️'),
      h('div', { class: 'tpl-badges' }, item.isNew ? h('span', { class: 'template-new' }, 'Nueva') : null,
        item.mine ? h('span', { class: 'tpl-chip-mine' }, 'Mía') : item.saved ? h('span', { class: 'tpl-chip-saved' }, '✓ Guardada') : null),
      fav),
    h('div', { class: 'tpl-body' },
      h('h2', null, item.title),
      item.author ? h('small', { class: 'template-author' }, `por ${item.author}`) : null,
      item.tags?.length ? h('div', { class: 'tpl-tags' }, item.tags.slice(0, 4).map((t) => h('span', { class: 'tpl-tag' }, `#${t}`))) : null,
      item.description ? h('p', { class: 'tpl-desc' }, item.description) : null,
      facts.length ? h('p', { class: 'template-facts' }, facts.join(' · ')) : null,
      h('div', { class: 'tpl-actions' }, play, more)));
  card.addEventListener('click', () => onOpen(item));
  card.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); onOpen(item); } });
  return card;
}
