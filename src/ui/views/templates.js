import { h, field, formModal, toast, confirmDialog } from '../dom.js';
import { app } from '../app-context.js';
import { loadTemplates, deleteSavedTemplate, toggleFavorite, isFavorite, formatBytes, TEMPLATE_REPO_URL } from '../../templateCatalog.js';
import { templateTile, withDownloading } from '../templateCards.js';
import { openTemplateDetail } from '../templateDetail.js';
import { offerTour } from '../tour.js';
import { imagePicker } from '../forms.js';
import { templateStore, saveMyTemplate, updateMyTemplate } from '../../storage/myTemplates.js';
import { SIZE_GROUPS, sizeOf } from '../../core/templateDetails.js';

const TABS = [
  { id: 'explore', label: 'Explorar' },
  { id: 'saved', label: 'Guardadas' },
  { id: 'favorites', label: '★ Favoritas' },
  { id: 'mine', label: 'Mis plantillas' },
];
const SORTS = [
  { id: 'new', label: 'Más nuevas' },
  { id: 'updated', label: 'Actualizadas hace poco' },
  { id: 'name', label: 'Nombre (A-Z)' },
];
const time = (v) => (typeof v === 'number' ? v : Date.parse(v ?? '') || 0);
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const GITHUB_PATH = 'M12 .5a11.5 11.5 0 00-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 015.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0012 .5z';
function githubIcon(size = 18) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size)); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', GITHUB_PATH); path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}

export async function templatesView() {
  const store = templateStore();
  const ui = { tab: 'explore', query: '', sort: 'new', tags: new Set(), size: null };
  let catalog = { items: [], offline: false };
  let mine = [];

  const toMine = (m) => ({
    ...m, mine: true, key: 'mine:' + m.id, saved: true, isNew: false, tags: [], favorite: isFavorite('mine:' + m.id),
    image: m.image ?? m.details?.competitionList?.find((c) => c.emblem)?.emblem ?? null,
    publishedAt: m.createdAt,
    loadUniverse: async () => { const f = await store.file(m.id); if (!f) throw new Error('No se encontró el archivo de la plantilla.'); return f; },
    loadDetails: async () => m.details,
  });
  async function refresh() {
    [catalog, mine] = await Promise.all([
      loadTemplates().catch(() => ({ items: [], offline: true })),
      store.list().then((list) => list.map(toMine)).catch(() => []),
    ]);
    for (const t of catalog.items) t.key = t.id;
    draw();
  }

  const listFor = (tab) => (tab === 'explore' ? catalog.items
    : tab === 'saved' ? catalog.items.filter((t) => t.saved)
      : tab === 'favorites' ? [...catalog.items, ...mine].filter((t) => t.favorite)
        : mine);

  function filtered() {
    const q = norm(ui.query.trim());
    let list = listFor(ui.tab).filter((t) => (!q || norm(`${t.title} ${t.description ?? ''} ${(t.tags ?? []).join(' ')}`).includes(q))
      && [...ui.tags].every((tag) => t.tags?.includes(tag))
      && (!ui.size || sizeOf(t.teams) === ui.size));
    const by = { new: (a, b) => time(b.publishedAt) - time(a.publishedAt), updated: (a, b) => time(b.updatedAt) - time(a.updatedAt), name: (a, b) => a.title.localeCompare(b.title, 'es') };
    return list.sort(by[ui.sort]);
  }

  // ---------- Acciones ----------
  async function use(item, button, detailModal = null) {
    let universe;
    try { universe = await withDownloading(button, () => item.loadUniverse()); }
    catch (err) { toast(err.message || 'No se pudo descargar la plantilla.', 'error'); return; }
    detailModal?.close();
    const name = h('input', { type: 'text', maxlength: 60, required: true, value: item.title });
    const entry = await formModal({ title: 'Nueva partida', submitLabel: 'Crear partida',
      body: field('Nombre de la nueva partida', name), onSubmit: async () => app.library.useTemplate(universe, name.value) });
    if (entry) { app.go('#/u/' + entry.id + '/teams'); setTimeout(offerTour, 700); }
    else if (!item.mine && !item.saved) refresh(); // quedó guardada aunque no se haya creado la partida
  }
  function favorite(item) {
    item.favorite = toggleFavorite(item.key);
    draw();
  }
  async function removeSaved(item, _btn, modal) {
    const ok = await confirmDialog({ title: 'Borrar del dispositivo', message: `«${item.title}» se borra de este dispositivo. La podés volver a descargar cuando quieras. Las partidas que ya creaste con ella no se tocan.`, confirmLabel: 'Borrar', danger: true });
    if (!ok) return;
    await deleteSavedTemplate(item);
    modal?.close();
    toast('Plantilla borrada del dispositivo.', 'ok');
    refresh();
  }
  async function removeMine(item, modal) {
    const ok = await confirmDialog({ title: 'Borrar plantilla', message: `«${item.title}» se borra para siempre de este dispositivo. Las partidas que ya creaste con ella no se tocan.`, confirmLabel: 'Borrar', danger: true });
    if (!ok) return;
    await store.remove(item.id);
    if (item.favorite) toggleFavorite(item.key);
    modal?.close();
    toast('Plantilla borrada.', 'ok');
    refresh();
  }
  async function editMine(item, modal) {
    const title = h('input', { type: 'text', maxlength: 60, required: true, value: item.title });
    const description = h('textarea', { rows: 3, maxlength: 400 }, item.description ?? '');
    const picker = imagePicker({ current: item.image, previewFor: () => h('span', { class: 'tpl-cover-empty' }, '🏟️') });
    const saved = await formModal({ title: 'Editar plantilla', submitLabel: 'Guardar',
      body: [field('Nombre', title), field('Descripción', description), field('Portada', picker.el)],
      onSubmit: async () => updateMyTemplate(store, item.id, { title: title.value, description: description.value, image: picker.getValue() }) });
    if (saved) { modal?.close(); toast('Plantilla actualizada.', 'ok'); refresh(); }
  }
  async function createMine() {
    const games = await app.library.list();
    if (!games.length) { toast('Primero creá una partida: las plantillas personales salen de tus partidas.'); return; }
    const source = h('select', { 'aria-label': 'Partida' }, games.map((g) => h('option', { value: g.id }, g.name)));
    const title = h('input', { type: 'text', maxlength: 60, placeholder: 'Si lo dejás vacío, usa el nombre de la partida' });
    const description = h('textarea', { rows: 3, maxlength: 400, placeholder: 'De qué se trata (opcional)' });
    const picker = imagePicker({ current: null, previewFor: () => h('span', { class: 'tpl-cover-empty' }, '🏟️') });
    const saved = await formModal({ title: 'Nueva plantilla personal', submitLabel: 'Guardar plantilla',
      body: [
        h('p', { class: 'muted' }, 'Se guarda la partida tal como empezó, sin nada jugado. Queda solo en este dispositivo.'),
        field('Partida', source), field('Nombre', title), field('Descripción', description),
        field('Portada (opcional)', picker.el, 'Si no elegís una, se usa el escudo de la competición más importante.'),
      ],
      onSubmit: async () => {
        const game = games.find((g) => g.id === source.value);
        const file = await app.library.templateFile(game.id);
        return saveMyTemplate(store, { file, title: title.value, description: description.value, image: picker.getValue() ?? null, sourceName: game.name });
      } });
    if (saved) { toast('Plantilla guardada en Mis plantillas.', 'ok'); ui.tab = 'mine'; refresh(); }
  }
  const open = (item) => openTemplateDetail(item, { use, favorite, removeSaved, edit: editMine, removeMine });

  // ---------- Pantalla ----------
  const tabsEl = h('div', { class: 'tpl-tabs', role: 'tablist', 'aria-label': 'Secciones de plantillas' });
  const search = h('input', { type: 'search', placeholder: 'Buscar por nombre…', 'aria-label': 'Buscar plantillas', value: ui.query });
  search.addEventListener('input', () => { ui.query = search.value; drawResults(); });
  const sort = h('select', { 'aria-label': 'Ordenar' }, SORTS.map((s) => h('option', { value: s.id }, s.label)));
  sort.addEventListener('change', () => { ui.sort = sort.value; drawResults(); });
  const chips = h('div', { class: 'tpl-filters' });
  const notice = h('div');
  const head = h('div', { class: 'tpl-tabhead' });
  const count = h('p', { class: 'tpl-count', 'aria-live': 'polite' });
  const grid = h('div', { class: 'tpl-grid' });

  function chip(label, on, toggle, title = null) {
    return h('button', { type: 'button', class: `tpl-chip${on ? ' is-on' : ''}`, 'aria-pressed': String(on), title, onclick: () => { toggle(); drawResults(); } }, label);
  }
  function drawTabs() {
    tabsEl.replaceChildren(...TABS.map((t) => {
      const n = listFor(t.id).length;
      return h('button', { type: 'button', role: 'tab', class: `tpl-tab${ui.tab === t.id ? ' is-on' : ''}`, 'aria-selected': String(ui.tab === t.id),
        onclick: () => { ui.tab = t.id; ui.tags.clear(); draw(); } }, t.label, n ? h('span', { class: 'tpl-tab-n' }, String(n)) : null);
    }));
  }
  function drawResults() {
    const base = listFor(ui.tab);
    const tags = [...new Set(base.flatMap((t) => t.tags ?? []))].sort((a, b) => a.localeCompare(b, 'es'));
    for (const t of [...ui.tags]) if (!tags.includes(t)) ui.tags.delete(t);
    const active = ui.query || ui.tags.size || ui.size;
    chips.replaceChildren(...[
      tags.length ? h('div', { class: 'tpl-chip-row' }, h('span', { class: 'tpl-chip-label' }, 'Etiquetas'),
        tags.map((t) => chip(`#${t}`, ui.tags.has(t), () => (ui.tags.has(t) ? ui.tags.delete(t) : ui.tags.add(t))))) : null,
      h('div', { class: 'tpl-chip-row' }, h('span', { class: 'tpl-chip-label' }, 'Tamaño'),
        SIZE_GROUPS.map((g) => chip(g.label, ui.size === g.id, () => { ui.size = ui.size === g.id ? null : g.id; }, g.hint)),
        active ? h('button', { type: 'button', class: 'btn btn-small tpl-clear', onclick: () => { ui.query = ''; search.value = ''; ui.tags.clear(); ui.size = null; drawResults(); } }, 'Limpiar filtros') : null)].filter(Boolean));
    const list = filtered();
    count.textContent = base.length ? (list.length === base.length ? `${list.length} ${list.length === 1 ? 'plantilla' : 'plantillas'}` : `${list.length} de ${base.length} plantillas`) : '';
    grid.replaceChildren(...(list.length ? list.map((item) => templateTile(item, { onOpen: open, onUse: use, onFavorite: favorite }))
      : [emptyFor(base.length > 0)]));
  }
  function emptyFor(filteredOut) {
    if (filteredOut) return h('p', { class: 'tpl-empty' }, 'Ninguna plantilla coincide con la búsqueda o los filtros.');
    const text = {
      explore: catalog.offline ? 'Sin conexión. Conectate a internet para ver y descargar plantillas.' : 'Todavía no hay plantillas disponibles.',
      saved: 'Todavía no descargaste ninguna plantilla. Las que bajes quedan acá para usarlas sin internet.',
      favorites: 'Tocá la ☆ de una plantilla para tenerla a mano acá.',
      mine: 'Guardá una de tus partidas como plantilla para empezar otras desde ese mismo punto.',
    }[ui.tab];
    return h('p', { class: 'tpl-empty' }, text);
  }
  function draw() {
    drawTabs();
    notice.replaceChildren(catalog.offline && (ui.tab === 'explore' || ui.tab === 'saved')
      ? h('p', { class: 'template-offline' }, 'Sin conexión: te mostramos las plantillas que ya tenés guardadas.') : '');
    const used = ui.tab === 'saved' ? catalog.items.filter((t) => t.saved).reduce((a, t) => a + (t.savedBytes || t.bytes || 0), 0) : 0;
    head.replaceChildren(
      ui.tab === 'saved' && used ? h('p', { class: 'tpl-meta' }, `Ocupan ${formatBytes(used)} en este dispositivo. Abrí una para borrarla.`) : '',
      ui.tab === 'mine' ? h('button', { type: 'button', class: 'btn btn-primary', onclick: createMine }, '＋ Crear desde una partida') : '');
    drawResults();
  }

  const root = h('div', { class: 'app app-home' }, h('main', { class: 'main saves template-page tpl-page' },
    h('div', { class: 'tpl-top' },
      h('a', { href: '#/', class: 'btn btn-small' }, '‹ Menú principal'),
      h('a', { href: TEMPLATE_REPO_URL, target: '_blank', rel: 'noopener noreferrer', class: 'btn btn-small tpl-github', title: '¿Querés sumar una plantilla? Repositorio en GitHub', 'aria-label': '¿Querés sumar una plantilla? Repositorio en GitHub' },
        githubIcon(20))),
    h('h1', { class: 'section-title' }, 'Plantillas de universos'),
    tabsEl,
    h('div', { class: 'tpl-toolbar' }, search, h('label', { class: 'tpl-sort' }, h('span', null, 'Ordenar'), sort)),
    chips, notice, head, count, grid));
  draw();
  refresh();
  return root;
}
