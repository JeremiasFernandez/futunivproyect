import { templateSources } from './src/templateCatalog.js';
// Junta todos los módulos ES de src/ en un único index.html en la raíz del proyecto (sin dependencias).
// Uso: node build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, 'src');
const entry = 'app.js';

const modules = new Map(); // id -> código transformado
const order = [];

const IMPORT_RE = /^import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];?[ \t]*$/gm;
const SIDE_IMPORT_RE = /^import\s+['"]([^'"]+)['"];?[ \t]*$/gm;

function resolveId(from, spec) {
  if (!spec.startsWith('.')) throw new Error(`Import no relativo no soportado: ${spec} (en ${from})`);
  return relative(src, resolve(src, dirname(from), spec)).split('\\').join('/');
}

function transform(id) {
  if (modules.has(id)) return;
  let code = readFileSync(join(src, id), 'utf8');
  if (id === 'templateCatalog.js') {
    const catalog = templateSources.map(({title,description,image,file})=>{
      const mime = {'.png':'png','.jpg':'jpeg','.jpeg':'jpeg','.webp':'webp','.svg':'svg+xml','.avif':'avif'}[extname(image).toLowerCase()];
      if (!mime || !title?.trim() || !description?.trim()) throw new Error('Ficha de plantilla incompleta: '+file);
      const cover = readFileSync(join(src,'templates',image)).toString('base64');
      const universe = JSON.parse(readFileSync(join(src,'templates',file),'utf8').replace(/^\uFEFF/,''));
      if(universe.format!=='TuLigaza'||universe.version!==1||!universe.data?.meta) throw new Error('Exportación inválida: '+file);
      return {title,description,image:'data:image/'+mime+';base64,'+cover,universe};
    });
    code='export async function loadTemplates() { return '+JSON.stringify(catalog)+'; }';
  }
  modules.set(id, null); // marca de "en proceso" (evita ciclos infinitos)

  code = code.replace(IMPORT_RE, (_, clause, spec) => {
    const dep = resolveId(id, spec);
    transform(dep);
    clause = clause.trim();
    if (clause.startsWith('* as ')) return `const ${clause.slice(5).trim()} = __req(${JSON.stringify(dep)});`;
    if (clause.startsWith('{')) return `const ${clause.replace(/(\w+)\s+as\s+(\w+)/g, '$1: $2')} = __req(${JSON.stringify(dep)});`;
    throw new Error(`Import por defecto no soportado en ${id}: ${clause}`);
  });
  code = code.replace(SIDE_IMPORT_RE, (_, spec) => {
    const dep = resolveId(id, spec);
    transform(dep);
    return `__req(${JSON.stringify(dep)});`;
  });

  const exported = [];
  code = code.replace(/^export\s+(async\s+function|function|class|const|let)\s+(\w+)/gm, (_, kind, name) => {
    exported.push(name);
    return `${kind} ${name}`;
  });
  code = code.replace(/^export\s*\{([^}]*)\};?[ \t]*$/gm, (_, list) => {
    for (const part of list.split(',')) {
      const [local, alias] = part.trim().split(/\s+as\s+/);
      if (local) exported.push(alias ? `${alias}: ${local}` : local);
    }
    return '';
  });
  if (/^export\s/m.test(code)) throw new Error(`Export no soportado en ${id}`);

  const ret = exported.map((e) => (e.includes(':') ? e : `${e}: ${e}`)).join(', ');
  modules.set(id, `__defs[${JSON.stringify(id)}] = function () {\n${code}\nreturn { ${ret} };\n};`);
  order.push(id);
}

// El empaquetador no soporta imports circulares (al arrancar se cuelga con "Maximum call stack size exceeded"):
// si hay uno, el build falla y dice dónde está.
function checkCycles() {
  const graph = new Map(), seen = new Map(), stack = [];
  const deps = (id) => {
    if (!graph.has(id)) {
      const code = readFileSync(join(src, id), 'utf8');
      graph.set(id, [...code.matchAll(IMPORT_RE)].map((m) => m[2]).concat([...code.matchAll(SIDE_IMPORT_RE)].map((m) => m[1])).map((spec) => resolveId(id, spec)));
    }
    return graph.get(id);
  };
  const visit = (id) => {
    seen.set(id, 1); stack.push(id);
    for (const dep of deps(id)) {
      if (seen.get(dep) === 1) throw new Error('Import circular: ' + stack.slice(stack.indexOf(dep)).concat(dep).join(' → '));
      if (!seen.has(dep)) visit(dep);
    }
    stack.pop(); seen.set(id, 2);
  };
  visit(entry);
}
checkCycles();
transform(entry);

const bundle = [
  '(function () {',
  '"use strict";',
  'const __defs = {}; const __cache = {};',
  'function __req(id) { if (!(id in __cache)) __cache[id] = __defs[id](); return __cache[id]; }',
  ...order.map((id) => modules.get(id)),
  `__req(${JSON.stringify(entry)});`,
  '})();',
].join('\n').replace(/<\/script/gi, '<\\/script');

const css = readFileSync(join(src, 'styles.css'), 'utf8');
let html = readFileSync(join(src, 'index.html'), 'utf8');
html = html.replace('<html lang="es" data-mode="dev">', '<html lang="es" data-mode="bundle">');
html = html.replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${css}\n</style>`);
html = html.replace('<script type="module" src="app.js"></script>', () => `<script>\n${bundle}\n</script>`);
if (html.includes('styles.css') || html.includes('src="app.js"')) throw new Error('No se pudieron incrustar los recursos');

writeFileSync(join(root, 'index.html'), html);
console.log(`index.html generado: ${order.length} módulos, ${(html.length / 1024).toFixed(1)} KB`);
