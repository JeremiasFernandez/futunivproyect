// Publica (o actualiza) una plantilla en el repositorio de plantillas.
//
//   npm run plantilla -- universo.json --titulo "Mi liga" --descripcion "De qué se trata" --imagen portada.webp
//
// Opciones:
//   --id slug          identificador fijo (por defecto sale del título). Con un id que ya existe, actualiza esa plantilla.
//   --autor nombre     por defecto "Futuniv".
//   --etiquetas a,b    etiquetas libres separadas por coma (al actualizar, si no se pasan, quedan las de antes).
//   --repo carpeta     carpeta del repositorio de plantillas (por defecto ../futuniv-plantillas, al lado de la app).
//   --sin-subir        deja los cambios listos pero no hace commit ni push.
// Acepta el .json exportado desde la app o un .tuligaza viejo (comprimido).
import { readFileSync, writeFileSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { basename, extname, join, resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { templateStats, templateDetails, cleanTags } from '../src/core/templateDetails.js';

const IMAGE_TYPES = ['.webp', '.png', '.jpg', '.jpeg', '.avif'];

export const slugify = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'plantilla';

// Lee un universo exportado (JSON o gzip) y lo valida por arriba.
export function readUniverse(path) {
  let bytes = readFileSync(path);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  const file = JSON.parse(bytes.toString('utf8').replace(/^﻿/, ''));
  if (!['Futuniv', 'TuLigaza'].includes(file?.format) || file.version !== 1 || !file.data?.meta) throw new Error(`${path} no es un universo exportado desde la app.`);
  return { format: 'Futuniv', version: 1, data: file.data };
}

// Arma la entrada del catálogo y el texto del archivo. No toca el disco.
export function buildEntry(universe, { id, title, description, author = 'Futuniv', image = null, tags = null, previous = null, now = new Date() }) {
  const text = JSON.stringify(universe);
  const stats = templateStats(universe.data);
  const entry = {
    id,
    title: title ?? previous?.title,
    description: description ?? previous?.description ?? '',
    author: author ?? previous?.author ?? 'Futuniv',
    file: `${id}.json`,
    image: image ?? previous?.image ?? null,
    tags: tags ? cleanTags(tags) : previous?.tags ?? [],
    ...stats,
    details: `fichas/${id}.json`,
    bytes: Buffer.byteLength(text),
    version: createHash('sha256').update(text).digest('hex').slice(0, 12),
    publishedAt: previous?.publishedAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
  };
  // Si el universo no cambió (solo los datos de la ficha), no cuenta como actualización.
  if (previous?.version === entry.version && previous.updatedAt) entry.updatedAt = previous.updatedAt;
  if (!entry.title) throw new Error('Falta el título (--titulo).');
  return { entry, text, details: JSON.stringify(templateDetails(universe.data)) };
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--sin-subir') out.sinSubir = true;
    else if (a.startsWith('--')) out[a.slice(2)] = argv[++i];
    else out._.push(a);
  }
  return out;
}

export function publish(args, { log = console.log } = {}) {
  const source = args._[0];
  if (!source) throw new Error('Uso: npm run plantilla -- universo.json --titulo "..." --descripcion "..." --imagen portada.webp');
  const here = dirname(fileURLToPath(import.meta.url));
  const repo = resolve(args.repo ?? join(here, '..', '..', 'futuniv-plantillas'));
  if (!existsSync(repo)) throw new Error(`No encuentro la carpeta de plantillas: ${repo}`);
  const catalogPath = join(repo, 'catalogo.json');
  const catalog = existsSync(catalogPath) ? JSON.parse(readFileSync(catalogPath, 'utf8')) : { version: 1, templates: [] };
  const universe = readUniverse(resolve(source));
  const id = slugify(args.id ?? args.titulo ?? universe.data.meta.name ?? basename(source, extname(source)));
  const previous = catalog.templates.find((t) => t.id === id) ?? null;
  let image = null;
  if (args.imagen) {
    const ext = extname(args.imagen).toLowerCase();
    if (!IMAGE_TYPES.includes(ext)) throw new Error(`La imagen tiene que ser ${IMAGE_TYPES.join(', ')}.`);
    image = `portadas/${id}${ext}`;
    mkdirSync(join(repo, 'portadas'), { recursive: true });
    copyFileSync(resolve(args.imagen), join(repo, image));
  } else if (!previous) log('Aviso: la plantilla no tiene portada (--imagen).');
  const { entry, text, details } = buildEntry(universe, { id, title: args.titulo, description: args.descripcion, author: args.autor, image, tags: args.etiquetas, previous });
  writeFileSync(join(repo, entry.file), text);
  mkdirSync(join(repo, 'fichas'), { recursive: true });
  writeFileSync(join(repo, entry.details), details);
  catalog.templates = previous ? catalog.templates.map((t) => (t.id === id ? entry : t)) : [entry, ...catalog.templates];
  writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
  log(`${previous ? 'Actualizada' : 'Agregada'}: ${entry.title} · ${entry.teams} clubes · ${entry.competitions} competiciones · ${(entry.bytes / 1048576).toFixed(1)} MB`);
  if (!args.sinSubir) {
    const git = (...a) => execFileSync('git', ['-C', repo, ...a], { stdio: 'inherit' });
    git('add', '-A');
    git('commit', '-m', `${previous ? 'Actualiza' : 'Agrega'} plantilla: ${entry.title}`);
    git('push');
    log('Subida. En unos minutos aparece en la sección de plantillas.');
  }
  return entry;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { publish(parseArgs(process.argv.slice(2))); }
  catch (err) { console.error(err.message); process.exit(1); }
}
