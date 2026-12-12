// Introducción de un universo nuevo: pantalla completa entre el menú principal y el juego.
// No se puede saltear: el universo queda en esta pantalla hasta que se elige una de las 4 opciones.
import { h, replace, toast } from './dom.js';
import { app } from './app-context.js';
import { icon } from './icons.js';
import { celebrate } from './fx.js';
import { offerTour } from './tour.js';
import { guard } from './actions.js';
import { loadTemplates } from '../templateCatalog.js';
import { templateCard, withDownloading } from './templateCards.js';
import { START_FORMATS, MIN_FRIENDS, createFriendClubs, ensureDefaultCompetitions, markIntroDone, needsIntro, readFriendNames } from '../core/universeStart.js';

// Pista que se muestra en "Equipos" después de elegir "Clubes": señala el botón de crear club.
export const newClubHint = { on: false };

export const shouldShowIntro = (state) => needsIntro(state);

const OPTIONS = [
  { id: 'friends', emoji: '🧑‍🤝‍🧑', title: 'Entre amigos', lead: 'Cada persona es un equipo.', text: 'Escribís los nombres y en un minuto está todo listo para jugar.', example: 'Carlos vs. tu tío Juan vs. Mariana', badge: 'Lo más rápido', tone: 'grass' },
  { id: 'clubs', emoji: '🛡️', title: 'Clubes con planteles', lead: 'Equipos con jugadores, DT y escudo.', text: 'Armás cada club a tu gusto y después competís con ellos.', example: 'Los del laburo vs. los del barrio', tone: 'sky' },
  { id: 'templates', emoji: '📚', title: 'Usar una plantilla', lead: 'Un universo ya armado.', text: 'Ligas, clubes y jugadores cargados. Elegís uno y jugás al toque.', example: 'Ideal para probar el juego', badge: 'Listo para jugar', tone: 'yellow' },
  { id: 'custom', emoji: '🛠️', title: 'Desde cero', lead: 'Un universo vacío.', text: 'Creás clubes, competiciones y reglas vos mismo, sin ayuda.', example: 'Para quien ya conoce Futuniv', tone: 'violet' },
];
const FORMAT_INFO = {
  both: { emoji: '🏆', text: 'Un torneo largo y uno de eliminación directa.' },
  league: { emoji: '📊', text: 'Todos contra todos. Gana el que suma más puntos.' },
  cup: { emoji: '⚔️', text: 'Eliminación directa. El que pierde, afuera.' },
};

// Festejo de universo nuevo: recién cuando quedó armado (antes salía al crearlo, con todo por elegir).
// Con «tour», al cerrarse el festejo se ofrece el recorrido (amigos y plantillas; en clubes, empezando por las misiones).
// tour: true, o { clubs: true } para empezar por las misiones de armar los clubes.
function ready(name, subtitle = 'Tu universo está listo', tour = false) {
  celebrate({ kicker: 'Nueva partida', title: name, subtitle, visual: h('div', { class: 'big-ball' }, icon('ball', 76)), sound: 'newgame', onClosed: tour ? () => offerTour(tour === true ? {} : tour) : undefined });
}

export function startView() {
  const state = app.session.state, uid = state.meta.id;
  const body = h('div', { class: 'start-body' });
  const pick = { format: 'both' };

  const header = (step, title, text, back) => h('header', { class: 'start-head' },
    h('div', { class: 'start-top' },
      back ? h('button', { class: 'btn btn-small', type: 'button', onclick: back }, icon('back', 16), 'Cambiar opción')
        : h('a', { class: 'btn btn-small', href: '#/' }, icon('back', 16), 'Menú principal'),
      h('span', { class: 'start-steps', 'aria-label': `Paso ${step} de 2` }, h('i', { class: step >= 1 ? 'on' : '' }), h('i', { class: step >= 2 ? 'on' : '' }), `Paso ${step} de 2`)),
    h('p', { class: 'start-kicker' }, 'Nuevo universo · ', h('b', null, state.meta.name)),
    h('h1', { class: 'start-title' }, title),
    h('p', { class: 'start-text' }, text));

  function chooser() {
    replace(body,
      header(1, '¿Cómo querés armar tu universo?', 'Elegí una opción para empezar. Después podés cambiar o sumar lo que quieras.'),
      h('div', { class: 'start-grid', role: 'list' }, OPTIONS.map((o, i) => h('button', {
        class: `start-card tone-${o.tone}`, type: 'button', role: 'listitem', style: `--i:${i}`,
        onclick: () => ({ friends, clubs, templates, custom })[o.id](),
      },
      o.badge ? h('span', { class: 'start-badge' }, o.badge) : null,
      h('span', { class: 'start-emoji', 'aria-hidden': 'true' }, o.emoji),
      h('strong', { class: 'start-card-title' }, o.title),
      h('span', { class: 'start-lead' }, o.lead),
      h('span', { class: 'start-card-text' }, o.text),
      h('span', { class: 'start-example' }, o.example),
      h('span', { class: 'start-go' }, 'Elegir', icon('arrow', 18))))),
      h('p', { class: 'start-note' }, icon('gear', 14), ' Tus universos se guardan solo en este dispositivo.'));
    body.querySelector('.start-card')?.focus();
  }

  function formatPicker() {
    const box = h('div', { class: 'start-formats', role: 'radiogroup', 'aria-label': '¿Qué querés jugar?' });
    const draw = () => replace(box, Object.entries(START_FORMATS).map(([id, f]) => h('button', {
      class: 'start-format' + (pick.format === id ? ' is-on' : ''), type: 'button', role: 'radio', 'aria-checked': pick.format === id ? 'true' : 'false',
      onclick: () => { pick.format = id; draw(); },
    }, h('span', { class: 'start-format-emoji', 'aria-hidden': 'true' }, FORMAT_INFO[id].emoji), h('strong', null, f.label), h('small', null, FORMAT_INFO[id].text),
    id === 'both' ? h('em', null, 'Recomendado') : null)));
    draw();
    return h('section', { class: 'start-panel' }, h('h2', { class: 'start-panel-title' }, '¿Qué querés jugar?'), box);
  }

  function friends() {
    const area = h('textarea', { class: 'start-names', rows: 7, placeholder: 'Carlos\nJuan\nMariana', 'aria-label': 'Nombres, uno por línea' });
    const chips = h('div', { class: 'start-chips', 'aria-live': 'polite' });
    const status = h('p', { class: 'start-status' });
    const go = h('button', { class: 'btn btn-primary btn-xl start-cta', type: 'button', onclick: submit }, icon('play', 22), 'Crear y jugar');
    const check = () => {
      const read = readFriendNames(area.value.split('\n'));
      replace(chips, read.names.map((n, i) => h('span', { class: 'start-chip' + (read.repeated.includes(n) ? ' is-bad' : ''), style: `--i:${i}` }, '⚽ ', n)));
      status.className = 'start-status' + (read.error && area.value.trim() ? ' is-bad' : read.error ? '' : ' is-ok');
      status.textContent = read.error && area.value.trim() ? read.error : read.error ? `Escribí al menos ${MIN_FRIENDS} nombres, uno por línea.` : `✔ ${read.names.length} equipos listos para competir.`;
      go.disabled = !!read.error;
      return read;
    };
    area.addEventListener('input', check);
    async function submit() {
      if (check().error) return;
      let result;
      const ok = await guard(async () => {
        result = await app.session.run((s) => { const r = createFriendClubs(s, area.value.split('\n'), pick.format); markIntroDone(s); return r; });
      });
      if (!ok) return;
      ready(state.meta.name, `${result.count} equipos · ${START_FORMATS[pick.format].label}`, true);
      toast(`¡Listo! ${result.count} equipos y ${START_FORMATS[pick.format].label} armadas. Tocá «Iniciar temporada» para jugar.`, 'ok');
      app.go(`#/u/${uid}/season/${result.seasonIds[0]}`);
    }
    replace(body,
      header(2, '¿Quiénes juegan?', 'Escribí un nombre por línea. Cada persona va a ser un equipo de un solo jugador.', chooser),
      h('div', { class: 'start-columns' },
        h('section', { class: 'start-panel' }, h('h2', { class: 'start-panel-title' }, 'Participantes'), area, chips, status),
        h('div', { class: 'stack' }, formatPicker(), go)));
    check();
    area.focus();
  }

  function clubs() {
    replace(body,
      header(2, 'Vas a armar tus clubes', 'Te dejamos las competiciones listas. Después creás cada club con sus jugadores y su DT.', chooser),
      h('div', { class: 'start-columns' },
        formatPicker(),
        h('section', { class: 'start-panel start-steps-list' }, h('h2', { class: 'start-panel-title' }, 'Cómo sigue'),
          h('ol', null, h('li', null, '🛡️ Creá cada club con el botón ', h('b', null, 'Crear club'), '.'), h('li', null, '👟 Sumale al menos un arquero y un jugador de campo.'), h('li', null, '🏁 Entrá a la competición y tocá ', h('b', null, 'Iniciar temporada'), '.')),
          h('button', { class: 'btn btn-primary btn-xl start-cta', type: 'button', onclick: () => guard(async () => {
            await app.session.run((s) => { ensureDefaultCompetitions(s, pick.format); markIntroDone(s); });
            newClubHint.on = true;
            ready(state.meta.name, undefined, { clubs: true });
            app.go(`#/u/${uid}/teams`);
          }) }, icon('plus', 22), 'Empezar a crear clubes'))));
  }

  async function templates() {
    replace(body, header(2, 'Elegí una plantilla', 'Cada plantilla trae ligas, clubes y jugadores cargados.', chooser), h('p', { class: 'start-status' }, 'Cargando plantillas…'));
    const { items: list, offline } = await loadTemplates().catch(() => ({ items: [], offline: true }));
    const use = (item, btn) => guard(async () => {
      const universe = await withDownloading(btn, () => item.loadUniverse());
      btn.disabled = true;
      try {
        const entry = await app.library.useTemplate(universe, state.meta.name);
        // El universo vacío de la introducción se reemplaza por el de la plantilla.
        await app.closeSession();
        await app.library.remove(uid).catch(() => {});
        ready(entry.name, item.title, true);
        app.go(`#/u/${entry.id}/teams`);
      } finally { btn.disabled = false; }
    });
    replace(body,
      header(2, 'Elegí una plantilla', 'Cada plantilla trae ligas, clubes y jugadores cargados. Tu universo va a usar el nombre que elegiste.', chooser),
      offline && list.length ? h('p', { class: 'template-offline' }, 'Sin conexión: te mostramos las plantillas que ya tenés guardadas.') : null,
      list.length ? h('div', { class: 'start-templates' }, list.map((item) => templateCard(item, use, { className: 'start-template' })))
        : h('section', { class: 'start-panel' }, h('p', null, offline ? 'Sin conexión. Conectate a internet para descargar una plantilla, o elegí otra opción para empezar.' : 'Todavía no hay plantillas disponibles. Elegí otra opción para empezar.')));
  }

  function custom() {
    replace(body,
      header(2, 'Empezás de cero', 'Tu universo arranca vacío. Vos decidís todo: clubes, competiciones y reglas.', chooser),
      h('section', { class: 'start-panel start-steps-list' },
        h('ol', null, h('li', null, '🛡️ En ', h('b', null, 'Equipos'), ' creás los clubes.'), h('li', null, '🏆 En ', h('b', null, 'Torneos'), ' armás ligas y copas con tus reglas.'), h('li', null, '🏁 Elegís los participantes y empezás a jugar.')),
        h('button', { class: 'btn btn-primary btn-xl start-cta', type: 'button', onclick: () => guard(async () => {
          await app.session.run((s) => markIntroDone(s));
          ready(state.meta.name);
          app.go(`#/u/${uid}/teams`);
        }) }, icon('arrow', 22), 'Entrar al universo')));
  }

  chooser();
  return h('div', { class: 'app app-home app-start' },
    h('div', { class: 'stadium', 'aria-hidden': 'true' }, h('div', { class: 'beam beam-l' }), h('div', { class: 'beam beam-r' }), h('div', { class: 'pitch3d' })),
    h('main', { class: 'start-main' }, body));
}
