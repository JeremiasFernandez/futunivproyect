// Créditos del juego: quién lo hizo y qué se usó. Se abre desde Configuración.
import { h, openModal } from './dom.js';
import { APP_NAME, APP_VERSION } from '../core/constants.js';
import { LOGO_SRC } from './brand.js';
import { icon } from './icons.js';

const LINES = [
  ['Diseño y desarrollo', 'Jeremias Fernandez'],
  ['Logo e ícono', 'Jeremias Fernandez'],
  ['Íconos', 'Claude'],
  ['Asistencia de desarrollo', 'Claude'],
  ['Tipografías', 'Barlow y Barlow Condensed (Google Fonts, SIL Open Font License)'],
];

export function openCredits() {
  const modal = openModal({
    title: 'Créditos',
    content: h('div', { class: 'credits' },
      h('img', { class: 'credits-logo', src: LOGO_SRC, alt: APP_NAME, draggable: 'false' }),
      h('p', { class: 'credits-studio' }, 'Hincha Games'),
      h('dl', { class: 'credits-list' }, LINES.map(([label, value]) => h('div', null, h('dt', null, label), h('dd', null, value)))),
      h('p', { class: 'credits-version' }, icon('ball', 14), ` ${APP_NAME} ${APP_VERSION}`),
      h('p', { class: 'credits-legal' }, 'Juego independiente, no afiliado a ninguna liga, asociación ni club real.'),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => modal.close() }, 'Cerrar'))),
  });
  return modal;
}
