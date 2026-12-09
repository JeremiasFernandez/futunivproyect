import { h, confirmDialog } from './dom.js';
import { app } from './app-context.js';
import { guard } from './actions.js';
import { avatar, emptyState } from './components.js';
import { duelDetail, signed, tone } from './derbies.js';
import { isCoach } from '../core/constants.js';
import { coachDuels, coachHeadToHead, coachSecondaries, setCoachRival } from '../core/coachRivals.js';

// ---------- Pestaña Clásicos del DT ----------
// Igual que la de los clubes, pero DT contra DT.

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

function h2hTable(state, person) {
  const rows = coachHeadToHead(state, person.id);
  const uid = state.meta.id;
  const secondary = coachSecondaries(state, person.id);
  const kind = (id) => (id === person.coachRivalId ? 'principal' : secondary.includes(id) ? 'secundario' : null);
  const up = rows.filter((r) => r.diff > 0).length, down = rows.filter((r) => r.diff < 0).length;
  return h('section', { class: 'h2h' },
    h('div', { class: 'h2h-head' }, h('h2', null, 'Historial contra cada DT'),
      rows.length ? h('p', { class: 'h2h-sum' }, h('span', { class: 'is-up' }, `${up} a favor`), ' · ', h('span', { class: 'is-even' }, plural(rows.length - up - down, 'parejo', 'parejos')), ' · ', h('span', { class: 'is-down' }, `${down} en contra`)) : null),
    rows.length ? h('ol', { class: 'h2h-list' }, rows.map((r) => {
      const rival = state.persons.get(r.id), type = kind(r.id);
      return h('li', null, h('a', { class: 'h2h-row', href: `#/u/${uid}/person/${r.id}/derbies`, title: `${r.wins} G · ${r.draws} E · ${r.losses} P` },
        avatar(state, rival, 'sm'),
        h('span', { class: 'h2h-names' }, h('b', null, `${person.name} – ${rival.name}`), h('small', null, plural(r.played, 'partido', 'partidos'), type ? h('em', { class: 'h2h-tag ' + type }, type === 'principal' ? 'Clásico' : 'Secundario') : null)),
        h('span', { class: 'h2h-diff ' + tone(r.diff) }, signed(r.diff))));
    })) : h('p', { class: 'muted' }, 'Todavía no dirigió contra otro DT.'));
}

export function coachDerbies(state, person) {
  const id = person.id;
  const duels = coachDuels(state).get(id);
  const options = [...state.persons.values()].filter((p) => p.id !== id && !p.archived && (isCoach(p) || p.coachLife)).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const name = (k) => state.persons.get(k)?.name;
  const select = h('select', { 'aria-label': 'Clásico principal' }, h('option', { value: '' }, 'Sin clásico principal'),
    options.map((p) => h('option', { value: p.id, selected: p.id === person.coachRivalId }, p.name)));
  const save = h('button', { class: 'btn btn-primary', type: 'button', onclick: () => guard(async () => {
    const target = select.value || null;
    if (target === (person.coachRivalId ?? null)) return;
    const replaced = [person, state.persons.get(target)].filter((p) => p?.coachRivalId).map((p) => p.name + ' — ' + name(p.coachRivalId));
    if (replaced.length && !await confirmDialog({ title: 'Cambiar clásico principal', message: 'Se desarman estas parejas: ' + replaced.join(' y ') + '. ' + (target ? 'La nueva pareja será ' + person.name + ' — ' + name(target) + '.' : 'El DT quedará sin clásico principal.'), confirmLabel: 'Confirmar cambio' })) return;
    await app.session.run((s) => setCoachRival(s, id, target)); await app.refresh();
  }) }, 'Guardar clásico');
  const secondary = coachSecondaries(state, id);

  function panel(other, type, open) {
    const rival = state.persons.get(other), p = duels?.get(other);
    const cls = type === 'Principal' ? 'principal' : 'secundario';
    const record = p ? h('span', { class: 'duel-record' }, h('b', { class: 'home' }, p.wins), h('b', { class: 'draw' }, p.draws), h('b', { class: 'away' }, p.losses)) : h('span', { class: 'duel-record is-empty' }, 'Sin partidos');
    const summary = h('summary', null, h('span', { class: 'derby-badge ' + cls }, type),
      h('span', { class: 'duel-club' }, avatar(state, person, 'sm'), person.name),
      h('span', { class: 'duel-mid' }, h('b', null, 'VS'), record, p ? h('small', null, 'G · E · P') : null),
      h('span', { class: 'duel-club' }, avatar(state, rival, 'sm'), rival.name),
      h('span', { class: 'duel-cta' }, 'Ver estadísticas'));
    const node = h('details', { class: 'duel ' + cls }, summary);
    const fill = () => {
      if (!node.open || node.children.length > 1) return;
      node.append(p ? duelDetail(state, person, rival, p) : emptyState('El clásico espera su primer partido', 'El historial comenzará cuando se enfrenten.'));
    };
    node.addEventListener('toggle', fill);
    if (open && p) { node.open = true; fill(); }
    return node;
  }

  return h('section', { class: 'panel derby-hub' }, h('h2', null, 'Clásico principal'), h('div', { class: 'actions' }, select, save),
    person.coachRivalId && state.persons.get(person.coachRivalId) ? panel(person.coachRivalId, 'Principal', true) : h('p', { class: 'muted' }, 'Elegí el DT que define la carrera de este técnico.'),
    h('h2', null, 'Clásicos secundarios'), secondary.length ? h('div', { class: 'duel-grid' }, secondary.map((k) => panel(k, 'Secundario'))) : h('p', { class: 'muted' }, 'Son los dos DT que más enfrentó, desde los tres cruces.'),
    h2hTable(state, person));
}
