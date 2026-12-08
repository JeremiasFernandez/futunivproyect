import { backupsDialog, downloadGame, importSeedDialog, shareDialog } from '../sharing.js';
import { readGameFile } from '../../storage/compact.js';
import { h, field, formModal, toast, openModal } from '../dom.js';
import { app } from '../app-context.js';
import { logo, settingsButton } from '../shell.js';
import { emptyState } from '../components.js';
import { guard } from '../actions.js';
import { celebrate } from '../fx.js';
import { icon } from '../icons.js';
import { clearFixtureDates } from '../fixtureDate.js';

const dateFmt = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

// Pantalla de título: estadio de noche, menú principal y partidas guardadas.
export async function homeView() {
  const entries = await app.library.list();

  const nameInput = h('input', { type: 'text', maxlength: 60, placeholder: 'Nombre del nuevo universo', 'aria-label': 'Nombre del nuevo universo' });
  const createForm = h(
    'form',
    {
      class: 'newgame',
      onsubmit: async (e) => {
        e.preventDefault();
        await guard(async () => {
          const entry = await app.library.create(nameInput.value);
          celebrate({ kicker: 'Nueva partida', title: entry.name, subtitle: 'Tu universo está listo', visual: h('div', { class: 'big-ball' }, icon('ball', 76)), sound: 'newgame' });
          app.go(`#/u/${entry.id}/start`);
        });
      },
    },
    h('label', { class: 'newgame-label', htmlFor: 'newgame-name' }, 'Nueva partida'),
    h('div', { class: 'newgame-row' }, h('div', { class: 'newgame-input' }, nameInput), h('button', { class: 'btn btn-primary', type: 'submit' }, icon('plus', 18), 'Crear universo')),
  );
  nameInput.id = 'newgame-name';

  const last = entries[0];
  const slots = entries.map((e, i) => universeSlot(e, i));

  return h(
    'div',
    { class: 'app app-home' },
    h('div', { class: 'stadium', 'aria-hidden': 'true' }, h('div', { class: 'beam beam-l' }), h('div', { class: 'beam beam-r' }), h('div', { class: 'pitch3d' }), h('div', { class: 'ball-hero' }, icon('ball', 70))),
    h('div', { class: 'title-top' }, settingsButton()),
    h(
      'section',
      { class: 'title-main' },
      logo(),
      h('h1', { class: 'title-headline' }, 'Armá tu universo de fútbol'),
      h('p', { class: 'title-text' }, 'Creá clubes, fichá jugadores y mové el mercado de pases. Cada universo es una partida distinta.'),
      h('div', { class: 'title-menu' }, last ? h('a', { class: 'btn btn-primary btn-xl', href: `#/u/${last.id}/teams` }, icon('play', 22), h('span', null, 'Continuar', h('small', null, last.name))) : null, createForm, h('button', { class: 'btn btn-xl title-more', type: 'button', onclick: moreDialog }, icon('menu', 22), h('span', null, 'Plantillas y más', h('small', null, 'Importar, seed y backups')))),
    ),
    h(
      'main',
      { class: 'main saves' },
      h('h2', { class: 'section-title' }, 'Partidas guardadas'),
      slots.length ? h('div', { class: 'grid grid-universes' }, slots) : emptyState('Todavía no hay partidas', 'Escribí un nombre arriba y creá tu primer universo.', null, 'ball'),
    ),
  );
}

// Todo lo que no es jugar va en un solo lugar: plantillas, backups e importar.
function moreDialog() {
  const file = h('input', { type: 'file', class: 'sr-only', accept: '.tuligaza,.json,.gz,application/json,application/gzip,application/octet-stream', onchange: (e) => guard(async () => {
    const chosen = e.target.files[0];
    e.target.value = '';
    if (!chosen) return;
    const imported = await app.library.importGame(await readGameFile(chosen));
    modal.close();
    app.go('#/u/' + imported.id + '/teams');
  }) });
  const tile = (emoji, title, text, attrs, tag = 'button') => h(tag, { class: 'more-tile', ...(tag === 'button' ? { type: 'button' } : {}), ...attrs },
    h('span', { class: 'more-tile-art', 'aria-hidden': 'true' }, emoji), h('strong', null, title), h('small', null, text));
  const modal = openModal({
    title: 'Plantillas y más',
    wide: true,
    content: h('div', { class: 'more-grid' },
      tile('📚', 'Plantillas', 'Arrancá un universo armado: ligas, clubes y jugadores listos para jugar.', { href: '#/plantillas', onclick: () => modal.close() }, 'a'),
      tile('📂', 'Importar universo', 'Abrí un archivo .tuligaza (o .json) que exportaste antes o que te pasaron.', { onclick: () => file.click() }),
      tile('🌱', 'Importar seed', 'Pegá un código para crear un universo compartido.', { onclick: () => { modal.close(); importSeedDialog(); } }),
      tile('🛟', 'Backups', 'Recuperá copias de seguridad de tus universos.', { onclick: () => { modal.close(); guard(backupsDialog); } }),
      file),
  });
}

function universeSlot(entry, i) {
  const s = entry.summary || { teams: 0, players: 0 };
  return h(
    'article',
    { class: 'card universe-card slot', style: `--i:${Math.min(i, 12)}` },
    h('div', { class: 'slot-no' }, `Partida ${String(i + 1).padStart(2, '0')}`),
    h('h3', { class: 'universe-card-name' }, entry.name),
    h('p', { class: 'slot-stats' }, `${plural(s.teams, 'equipo', 'equipos')} · ${plural(s.players, 'jugador', 'jugadores')}`),
    h('p', { class: 'muted small' }, `Creado el ${dateFmt.format(entry.createdAt)}`),
    h(
      'div',
      { class: 'actions actions-wrap' },
      h('a', { class: 'btn btn-primary', href: `#/u/${entry.id}/teams` }, 'Entrar'),
      h('button', { class: 'btn btn-small', type: 'button', 'aria-haspopup': 'dialog', onclick: () => universeOptions(entry) }, 'Opciones'),
    ),
  );
}

// Todo lo que no es entrar: renombrar, duplicar, exportar, compartir y eliminar.
function universeOptions(entry) {
  const run = (fn) => () => { modal.close(); fn(); };
  const tile = (emoji, title, text, onclick, extra = '') => h('button', { class: `more-tile${extra}`, type: 'button', onclick },
    h('span', { class: 'more-tile-art', 'aria-hidden': 'true' }, emoji), h('strong', null, title), h('small', null, text));
  const modal = openModal({
    title: `Opciones · ${entry.name}`,
    wide: true,
    content: h('div', { class: 'more-grid' },
      tile('✏️', 'Renombrar', 'Cambiale el nombre a la partida.', run(() => renameUniverse(entry))),
      tile('📄', 'Duplicar', 'Hacé una copia para probar sin tocar la original.', run(() => duplicateUniverse(entry))),
      tile('💾', 'Exportar', 'Descargá la partida en un archivo para guardarla o pasarla.', run(() => guard(async () => {
        const data = await app.library.exportGame(entry.id);
        await downloadGame(data, entry.name);
      }))),
      tile('🔗', 'Compartir y backups', 'Generá un seed para compartir o guardá una copia de seguridad.', run(() => guard(() => shareDialog(entry)))),
      tile('🗑️', 'Eliminar', 'Borrá la partida de este dispositivo.', run(() => deleteUniverse(entry)), ' more-tile-danger')),
  });
}

async function renameUniverse(entry) {
  const input = h('input', { type: 'text', value: entry.name, maxlength: 60, required: true });
  const done = await formModal({
    title: 'Renombrar universo',
    submitLabel: 'Guardar',
    body: field('Nombre', input),
    onSubmit: async () => {
      await app.library.rename(entry.id, input.value);
      return true;
    },
  });
  if (done) {
    toast('Universo renombrado.', 'ok');
    app.refresh();
  }
}

async function duplicateUniverse(entry) {
  const input = h('input', { type: 'text', value: `${entry.name} (copia)`, maxlength: 60, required: true });
  const done = await formModal({
    title: 'Duplicar universo',
    submitLabel: 'Duplicar',
    body: [h('p', null, 'Se crea una copia exacta e independiente: lo que cambies en una no afecta a la otra.'), field('Nombre de la copia', input)],
    onSubmit: async () => {
      await app.library.duplicate(entry.id, input.value);
      return true;
    },
  });
  if (done) {
    toast('Universo duplicado.', 'ok');
    app.refresh();
  }
}

async function deleteUniverse(entry) {
  const s = entry.summary || { teams: 0, players: 0 };
  const code = String(100 + Math.floor(Math.random() * 900));
  const input = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', 'aria-label': 'Código de confirmación' });
  const status = h('p', { role: 'status', hidden: true });
  await formModal({
    title: `Eliminar "${entry.name}"`,
    danger: true,
    submitLabel: 'Eliminar universo',
    body: [
      h('p', null, `Se borran sus ${plural(s.teams, 'equipo', 'equipos')}, sus ${plural(s.players, 'jugador', 'jugadores')} y todo el historial. Esta acción es irreversible.`),
      h('p', null, 'Escribí este código para confirmar: ', h('strong', { class: 'universe-delete-code' }, code)),
      field('Código de confirmación', input),
      status,
    ],
    onSubmit: async () => {
      if (input.value !== code) throw new Error('El código no coincide. Escribí las tres cifras que aparecen arriba.');
      status.hidden = true;
      await app.library.remove(entry.id, () => {
        status.hidden = false;
        status.textContent = 'Esperando que se liberen los datos. Cerrá las otras pestañas de TuLigaza para completar la eliminación.';
      });
      clearFixtureDates(entry.id);
      toast('Universo eliminado.', 'ok');
      if (!location.hash || /^#\/?$/.test(location.hash)) app.refresh();
      return true;
    },
  });
}
