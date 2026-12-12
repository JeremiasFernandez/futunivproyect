// Premios individuales del año: la sección «Premios» de Estadísticas y los renglones de la vitrina.
import { h } from './dom.js';
import { app } from './app-context.js';
import { avatar } from './components.js';
import { icon } from './icons.js';
import { awardsOf, awardLabel, AWARD_KINDS, winnerOf, awardsOfPerson } from '../core/awards.js';
import { openWrapped } from './wrapped.js';

const KINDS = ['ballon', 'boot', 'glove', 'coach', 'rookie'];

function who(state, a) {
  if (!a) return h('span', { class: 'muted' }, '—');
  const person = state.persons.get(a.id);
  const name = person ? h('a', { href: `#/u/${state.meta.id}/person/${a.id}` }, person.name) : h('span', null, a.name);
  return h('div', { class: 'award-cell' }, avatar(state, person ?? { id: a.id, name: a.name }, 'sm'), h('div', null, name, h('small', null, a.teamName)));
}

export function wrappedButton(session, year, label = '🎬 Ver el resumen del año') {
  if (!awardsOf(session.state)[year]) return null;
  return h('button', { class: 'btn btn-small', type: 'button', onclick: () => openWrapped(session, year) }, label);
}

export function awardsPanel(state) {
  const years = Object.values(awardsOf(state)).sort((a, b) => b.year - a.year);
  const counts = new Map();
  for (const rec of years) { const w = winnerOf(rec, 'ballon'); if (w) counts.set(w.id, { a: w, n: (counts.get(w.id)?.n ?? 0) + 1 }); }
  const leaders = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 5);
  return h('section', { class: 'panel awards-panel' },
    h('div', { class: 'panel-head' }, h('h2', null, icon('trophy', 24), ' Premios'), h('small', { class: 'muted' }, 'Se entregan al terminar cada año.')),
    years.length ? [
      leaders.length ? h('div', null, h('h3', null, `Más ${awardLabel(state, 'ballon')}`),
        h('div', { class: 'awards-leaders' }, leaders.map((l) => h('div', { class: 'award-cell' }, who(state, l.a), h('b', null, `× ${l.n}`))))) : null,
      h('div', { class: 'awards-wrap' }, h('table', { class: 'awards-table' },
        h('thead', null, h('tr', null, h('th', null, 'Año'), KINDS.map((k) => h('th', null, `${AWARD_KINDS[k].emoji} ${AWARD_KINDS[k].label}`)), h('th', null, ''))),
        h('tbody', null, years.map((rec) => h('tr', null, h('td', null, h('b', null, rec.year)),
          KINDS.map((k) => h('td', null, who(state, winnerOf(rec, k)))),
          h('td', null, wrappedButton(app.session, rec.year, '🎬 Resumen'))))))),
    ] : h('p', { class: 'muted' }, 'Todavía no se entregó ningún premio. Al terminar el año llegan el Balón de Oro, la Bota, el Guante, el DT del año y la Revelación.'));
}

// Para la vitrina de un jugador o DT: [{ season-like, emoji, label, detail }].
export function personAwards(state, personId) {
  return awardsOfPerson(state, personId).map(({ year, kind }) => ({ year, emoji: AWARD_KINDS[kind].emoji, label: awardLabel(state, kind) }));
}
