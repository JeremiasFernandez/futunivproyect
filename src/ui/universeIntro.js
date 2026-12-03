import { h, field, formModal, openModal, toast } from './dom.js';
import { app } from './app-context.js';
import { icon } from './icons.js';
import { createFriendClubs, ensureDefaultCompetitions, markIntroDone } from '../core/universeStart.js';

// Pista que se muestra en "Equipos" después de elegir "Clubes": señala el botón de crear club.
export const newClubHint = { on: false };

const shownFor = new Set();

// Se muestra una sola vez por universo nuevo (sin equipos ni competencias y sin responder antes).
export function shouldShowIntro(state) {
  if (state.meta.introDone || shownFor.has(state.meta.id)) return false;
  return state.teams.size === 0 && state.competitions.size === 0;
}

export function openUniverseIntro() {
  shownFor.add(app.session.state.meta.id);
  let modal;
  const card = (iconName, title, text, onclick) => h('button', { class: 'intro-card', type: 'button', onclick: () => onclick() },
    h('span', { class: 'intro-card-art', 'aria-hidden': 'true' }, icon(iconName, 26)), h('strong', null, title), h('small', null, text));
  const finish = async (fn) => {
    modal.close();
    await app.session.run((s) => { fn(s); markIntroDone(s); });
    app.refresh();
  };
  modal = openModal({
    title: '¿Cómo preferís hacer tu campeonato?',
    wide: true,
    content: h('div', { class: 'intro-grid' },
      card('ball', 'Amigos, conocidos o personas', 'Competencia entre personas: tu amigo Carlos vs tu tío Juan.', () => { modal.close(); openFriendsForm(); }),
      card('trophy', 'Clubes o equipos', 'Competencia entre grupos: los del laburo vs los del barrio.', () => finish((s) => ensureDefaultCompetitions(s)).then(() => { newClubHint.on = true; app.refresh(); })),
      card('list', 'Plantillas', 'Arrancá con un universo ya armado para jugar al toque.', () => finish(() => {}).then(() => app.go('#/plantillas'))),
      card('edit', 'Personalizada', 'Empezá de cero y armá todo a tu manera.', () => finish(() => {}))),
  });
}

function openFriendsForm() {
  const area = h('textarea', { rows: 8, placeholder: 'Carlos\nJuan\nMariana' });
  return formModal({
    title: '¿Cuáles son tus amigos?',
    submitLabel: 'Crear competencia',
    body: [
      field('Un nombre por línea', area, 'Cada nombre se vuelve un club de un solo jugador. Lo podés cambiar después.'),
      h('p', { class: 'note' }, icon('gear', 14), ' Tus datos se guardan solo en este dispositivo.'),
    ],
    onSubmit: async () => {
      await app.session.run((s) => { createFriendClubs(s, area.value.split('\n')); markIntroDone(s); });
      toast('Competencia creada. Ya podés jugar.', 'ok');
      app.refresh();
    },
  });
}
