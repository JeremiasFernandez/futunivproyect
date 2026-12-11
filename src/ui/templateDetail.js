import { h, openModal } from './dom.js';
import { formatBytes } from '../templateCatalog.js';
import { icon } from './icons.js';

const plural = (n, one, many) => `${n.toLocaleString('es-AR')} ${n === 1 ? one : many}`;
const KIND = { league: 'Liga', knockout: 'Copa', recopa: 'Recopa' };
const dateText = (value) => {
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
};
const emblemOf = (src, name) => (src
  ? h('img', { class: 'tpl-emblem', src, alt: '', loading: 'lazy', onerror: (e) => { e.currentTarget.replaceWith(initials(name)); } })
  : initials(name));
const initials = (name) => h('span', { class: 'tpl-emblem tpl-emblem-text', 'aria-hidden': 'true' },
  String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase());

// Ficha con todos los datos de una plantilla y sus acciones.
// actions: { use, favorite, removeSaved?, edit?, removeMine? } (cada una recibe el botón que la disparó).
export function openTemplateDetail(item, actions) {
  const facts = [
    ['Clubes', item.teams], ['Competiciones', item.competitions], ['Jugadores', item.players], ['Directores técnicos', item.coaches],
  ].filter(([, v]) => Number.isFinite(v)).map(([k, v]) => h('div', { class: 'tpl-fact' }, h('strong', null, v.toLocaleString('es-AR')), h('small', null, k)));
  const size = item.mine ? item.bytes : item.bytes;
  const meta = [
    size ? `Pesa ${formatBytes(size)}` : null,
    item.mine ? (dateText(item.createdAt) ? `Guardada el ${dateText(item.createdAt)}` : null) : (dateText(item.publishedAt) ? `Publicada el ${dateText(item.publishedAt)}` : null),
    item.updatedAt && item.updatedAt !== item.publishedAt && !item.mine && dateText(item.updatedAt) ? `Actualizada el ${dateText(item.updatedAt)}` : null,
    item.mine && item.sourceName ? `Desde la partida «${item.sourceName}»` : null,
  ].filter(Boolean);

  const lists = h('div', { class: 'tpl-lists' }, h('p', { class: 'muted' }, 'Cargando competiciones y clubes…'));
  const fill = (details) => {
    if (!details) { lists.replaceChildren(h('p', { class: 'muted' }, 'La lista de competiciones y clubes se ve con conexión a internet.')); return; }
    lists.replaceChildren(...[
      details.competitionList?.length ? h('section', null, h('h3', null, 'Competiciones'),
        h('ul', { class: 'tpl-comp-list' }, details.competitionList.map((c) => h('li', null, emblemOf(c.emblem, c.name),
          h('div', null, h('strong', null, c.name), h('small', null, [KIND[c.kind] ?? 'Competición', c.teams ? plural(c.teams, 'equipo', 'equipos') : null, c.importance ? '★'.repeat(c.importance) : null].filter(Boolean).join(' · '))))))) : null,
      details.clubList?.length ? h('section', null, h('h3', null, `Clubes (${details.clubList.length})`),
        h('ul', { class: 'tpl-club-list' }, details.clubList.map((c) => h('li', null, emblemOf(c.emblem, c.name), h('span', null, c.name))))) : null].filter(Boolean));
  };
  Promise.resolve(item.loadDetails?.()).then(fill, () => fill(null));

  const useBtn = h('button', { type: 'button', class: 'btn btn-primary btn-xl' }, icon('play', 18), item.saved || item.mine ? 'Jugar con esta plantilla' : 'Descargar y jugar');
  useBtn.addEventListener('click', () => actions.use(item, useBtn, modal));
  const favBtn = h('button', { type: 'button', class: `btn tpl-fav-btn${item.favorite ? ' is-on' : ''}`, 'aria-pressed': String(!!item.favorite) });
  const drawFav = () => { favBtn.replaceChildren(item.favorite ? '★ En favoritas' : '☆ Agregar a favoritas'); favBtn.classList.toggle('is-on', !!item.favorite); favBtn.setAttribute('aria-pressed', String(!!item.favorite)); };
  drawFav();
  favBtn.addEventListener('click', () => { actions.favorite(item); drawFav(); });
  const extra = [
    item.saved && !item.mine && actions.removeSaved ? h('button', { type: 'button', class: 'btn', onclick: (e) => actions.removeSaved(item, e.currentTarget, modal) }, icon('trash', 16), 'Borrar del dispositivo') : null,
    item.mine && actions.edit ? h('button', { type: 'button', class: 'btn', onclick: () => actions.edit(item, modal) }, '✏️ Editar') : null,
    item.mine && actions.removeMine ? h('button', { type: 'button', class: 'btn btn-danger', onclick: () => actions.removeMine(item, modal) }, icon('trash', 16), 'Borrar plantilla') : null,
  ];

  const content = h('div', { class: 'tpl-detail' },
    h('div', { class: 'tpl-detail-cover' },
      item.image ? h('img', { src: item.image, alt: '', onerror: (e) => { e.currentTarget.hidden = true; } }) : h('span', { class: 'tpl-cover-empty', 'aria-hidden': 'true' }, '🏟️'),
      h('div', { class: 'tpl-badges' }, item.isNew ? h('span', { class: 'template-new' }, 'Nueva') : null,
        item.mine ? h('span', { class: 'tpl-chip-mine' }, 'Mía') : item.saved ? h('span', { class: 'tpl-chip-saved' }, '✓ Guardada') : null)),
    h('div', { class: 'tpl-detail-body stack' },
      item.author ? h('small', { class: 'template-author' }, `por ${item.author}`) : null,
      item.tags?.length ? h('div', { class: 'tpl-tags' }, item.tags.map((t) => h('span', { class: 'tpl-tag' }, `#${t}`))) : null,
      item.description ? h('p', { class: 'tpl-detail-text' }, item.description) : null,
      facts.length ? h('div', { class: 'tpl-facts' }, facts) : null,
      meta.length ? h('p', { class: 'tpl-meta' }, meta.join(' · ')) : null,
      item.outdated ? h('p', { class: 'template-status is-update' }, 'Hay una versión nueva: se actualiza al jugarla.') : null,
      h('div', { class: 'actions actions-wrap tpl-detail-actions' }, useBtn, favBtn, ...extra),
      lists));
  const modal = openModal({ title: item.title, content, wide: true });
  return modal;
}
