import { h, field, formModal, toast } from '../dom.js';
import { app } from '../app-context.js';
import { loadTemplates } from '../../templateCatalog.js';
import { templateCard, withDownloading } from '../templateCards.js';

export async function templatesView(catalog = null) {
  catalog ??= await loadTemplates().catch(() => ({ items: [], offline: true }));
  const { items, offline } = catalog;
  async function use(item, button) {
    let universe;
    try { universe = await withDownloading(button, () => item.loadUniverse()); }
    catch (err) { toast(err.message || 'No se pudo descargar la plantilla.', 'error'); return; }
    const name = h('input', { type: 'text', maxlength: 60, required: true, value: item.title });
    const entry = await formModal({ title: 'Usar plantilla', submitLabel: 'Crear partida',
      body: field('Nombre de la nueva partida', name), onSubmit: async () => app.library.useTemplate(universe, name.value) });
    if (entry) app.go('#/u/' + entry.id + '/teams');
  }
  return h('div', { class: 'app app-home' }, h('main', { class: 'main saves template-page' },
    h('a', { href: '#/', class: 'btn btn-small' }, '‹ Menú principal'),
    h('h1', { class: 'section-title' }, 'Plantillas de universos'),
    offline ? h('p', { class: 'template-offline' }, items.length ? 'Sin conexión: te mostramos las plantillas que ya tenés guardadas.' : 'Sin conexión. Conectate a internet para ver y descargar plantillas.') : null,
    items.length ? h('div', { class: 'grid grid-universes' }, items.map((item) => templateCard(item, use)))
      : offline ? null : h('p', { class: 'empty' }, 'Todavía no hay plantillas disponibles')));
}
