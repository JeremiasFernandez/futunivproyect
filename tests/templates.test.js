import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadTemplates, downloadTemplate, isNewTemplate, formatBytes, TEMPLATE_BASE } from '../src/templateCatalog.js';
import { buildEntry, readUniverse, slugify } from '../scripts/publicar-plantilla.mjs';
import { gameFileBlob } from '../src/storage/compact.js';

const DAY = 86400000;
const catalog = { version: 1, templates: [
  { id: 'nueva', title: 'Nueva', file: 'nueva.json', image: 'portadas/nueva.webp', teams: 10, competitions: 2, bytes: 2048, version: 'abc', publishedAt: new Date(Date.now() - 3 * DAY).toISOString() },
  { id: 'vieja', title: 'Vieja', file: 'vieja.json', version: 'def', publishedAt: new Date(Date.now() - 40 * DAY).toISOString() },
  { id: 'mala', title: 'Mala', file: '../../afuera.json' },
] };
const universe = { format: 'Futuniv', version: 1, data: { meta: { name: 'X' }, teams: [{}, {}], competitions: [{}] } };

function withFetch(handler, fn) {
  const old = globalThis.fetch;
  const store = new Map();
  const oldStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  globalThis.fetch = async (url) => handler(String(url));
  return Promise.resolve(fn()).finally(() => { globalThis.fetch = old; globalThis.localStorage = oldStorage; });
}
const json = (value) => new Response(JSON.stringify(value), { status: 200 });

test('el catálogo se baja, descarta rutas raras y marca las nuevas', async () => {
  await withFetch((url) => (url === TEMPLATE_BASE + 'catalogo.json' ? json(catalog) : new Response('', { status: 404 })), async () => {
    const { items, offline } = await loadTemplates();
    assert.equal(offline, false);
    assert.deepEqual(items.map((t) => t.id), ['nueva', 'vieja']);
    assert.equal(items[0].isNew, true);
    assert.equal(items[1].isNew, false);
    assert.equal(items[0].image, TEMPLATE_BASE + 'portadas/nueva.webp');
    assert.equal(items[0].saved, false);
  });
});

test('sin conexión usa el último catálogo y, sin nada guardado, no ofrece descargas', async () => {
  let online = true;
  await withFetch((url) => { if (!online) throw new TypeError('sin red'); return json(catalog); }, async () => {
    await loadTemplates();
    online = false;
    const { items, offline } = await loadTemplates();
    assert.equal(offline, true);
    assert.equal(items.length, 0); // en Node no hay almacenamiento de descargas: nada quedó guardado
    await assert.rejects(downloadTemplate(catalog.templates[0], { offline: true }), /conexión/);
  });
});

test('descargar una plantilla devuelve el universo', async () => {
  await withFetch((url) => (url.startsWith(TEMPLATE_BASE + 'nueva.json?v=abc') ? json(universe) : new Response('', { status: 404 })), async () => {
    assert.deepEqual(await downloadTemplate(catalog.templates[0]), universe);
    await assert.rejects(downloadTemplate(catalog.templates[1]), /conexión/);
  });
});

test('"Nueva" dura 14 días y el peso se muestra legible', () => {
  const now = Date.parse('2026-12-20T00:00:00Z');
  assert.equal(isNewTemplate({ publishedAt: '2026-12-07T00:00:00Z' }, now), true);
  assert.equal(isNewTemplate({ publishedAt: '2026-12-05T00:00:00Z' }, now), false);
  assert.equal(isNewTemplate({}, now), false);
  assert.equal(formatBytes(1.2 * 1024 * 1024), '1,2 MB');
  assert.equal(formatBytes(850 * 1024), '850 KB');
});

test('el comando de publicar lee .json y .tuligaza viejos y arma la entrada', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plantilla-'));
  const old = { ...universe, format: 'TuLigaza' };
  writeFileSync(join(dir, 'a.tuligaza'), gzipSync(JSON.stringify(old)));
  writeFileSync(join(dir, 'b.json'), JSON.stringify(universe));
  assert.equal(readUniverse(join(dir, 'a.tuligaza')).format, 'Futuniv');
  assert.deepEqual(readUniverse(join(dir, 'b.json')), universe);
  writeFileSync(join(dir, 'c.json'), '{"hola":1}');
  assert.throws(() => readUniverse(join(dir, 'c.json')), /no es un universo/);
  const now = new Date('2026-12-10T00:00:00Z');
  const { entry } = buildEntry(universe, { id: slugify('AFA Soñada!'), title: 'AFA soñada', now });
  assert.equal(entry.id, 'afa-sonada');
  assert.equal(entry.file, 'afa-sonada.json');
  assert.equal(entry.teams, 2);
  assert.equal(entry.competitions, 1);
  assert.equal(entry.author, 'Futuniv');
  const later = buildEntry(universe, { id: entry.id, previous: entry, now: new Date('2027-01-01T00:00:00Z') }).entry;
  assert.equal(later.publishedAt, entry.publishedAt); // actualizar no la vuelve "Nueva"
  assert.equal(later.title, 'AFA soñada');
});

test('el universo se exporta como .json común', async () => {
  const { blob, ext } = await gameFileBlob({ format: 'Futuniv', version: 1, data: {} });
  assert.equal(ext, '.json');
  assert.deepEqual(JSON.parse(await blob.text()), { format: 'Futuniv', version: 1, data: {} });
});

import { templateDetails, templateStats, cleanTags, sizeOf } from '../src/core/templateDetails.js';
import { memoryTemplateStore, saveMyTemplate, updateMyTemplate } from '../src/storage/myTemplates.js';
import { toggleFavorite, isFavorite } from '../src/templateCatalog.js';

const sample = { data: {
  meta: { name: 'Mi liga' },
  assets: [{ id: 'a1', dataUrl: 'data:image/png;base64,AAA' }],
  teams: [{ id: 't1', name: 'Zeta', imageId: 'a1' }, { id: 't2', name: 'Alfa' }, { id: 't3', name: 'Viejo', archived: true }],
  persons: [{ role: 'arquero' }, { role: 'delantero' }, { role: 'dt' }, { role: 'presidente' }, { role: 'defensor', archived: true }],
  competitions: [{ id: 'c1', name: 'Copa', kind: 'knockout', importance: 2 }, { id: 'c2', name: 'Liga', kind: 'league', importance: 4, imageId: 'a1' }],
  seasons: [{ competitionId: 'c2', number: 1, participantIds: ['t1', 't2'] }],
} };

test('la ficha cuenta lo que importa y ordena competiciones y clubes', () => {
  assert.deepEqual(templateStats(sample.data), { teams: 2, competitions: 2, players: 2, coaches: 1 });
  const d = templateDetails(sample.data);
  assert.deepEqual(d.competitionList.map((c) => [c.name, c.teams, !!c.emblem]), [['Liga', 2, true], ['Copa', 0, false]]);
  assert.deepEqual(d.clubList.map((c) => c.name), ['Alfa', 'Zeta']);
});

test('etiquetas libres y tamaños', () => {
  assert.deepEqual(cleanTags(' Humor , fantasía,humor,, Clubes   Inventados '), ['humor', 'fantasía', 'clubes inventados']);
  assert.equal(sizeOf(12), 'chico');
  assert.equal(sizeOf(20), 'mediano');
  assert.equal(sizeOf(40), 'grande');
});

test('las plantillas personales se guardan, se editan y se borran', async () => {
  const store = memoryTemplateStore();
  const saved = await saveMyTemplate(store, { file: { format: 'Futuniv', version: 1, ...sample }, title: '', sourceName: 'Mi liga', now: 5 });
  assert.equal(saved.title, 'Mi liga');
  assert.equal(saved.teams, 2);
  assert.equal((await store.file(saved.id)).data.meta.name, 'Mi liga');
  await updateMyTemplate(store, saved.id, { title: 'Otra', description: 'Hola' }, 9);
  const [again] = await store.list();
  assert.deepEqual([again.title, again.description, again.updatedAt], ['Otra', 'Hola', 9]);
  await store.remove(saved.id);
  assert.equal((await store.list()).length, 0);
  assert.equal(await store.file(saved.id), null);
});

test('favoritas', async () => {
  await withFetch(() => json({}), () => {
    assert.equal(isFavorite('x'), false);
    assert.equal(toggleFavorite('x'), true);
    assert.equal(isFavorite('x'), true);
    assert.equal(toggleFavorite('x'), false);
  });
});
