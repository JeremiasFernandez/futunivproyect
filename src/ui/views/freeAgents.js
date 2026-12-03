import { h } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { emptyState, playerCard } from '../components.js';
import { moveWithChecks } from '../actions.js';
import { openPersonForm, openMoveDialog } from '../forms.js';
import { icon } from '../icons.js';
import { freeAgents } from '../../core/selectors.js';

export function freeAgentsView() {
  const state = app.session.state;
  const list = freeAgents(state);
  const addBtn = () => h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openPersonForm().then((r) => r && app.refresh()) }, icon('plus', 18), 'Nuevo agente libre');
  return universeShell({
    active: 'free',
    content: [
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'kicker' }, 'Disponibles para fichar'), h('h1', null, `Agentes libres (${list.length})`)), addBtn()),
      list.length
        ? h('div', { class: 'grid grid-pcards' }, list.map((p, i) => h('div', { class: 'free-slot', style: `--i:${Math.min(i, 14)}` }, h('span', { class: 'free-ribbon' }, 'Libre'), playerCard(state, p, { i }), h('button', { class: 'btn btn-small btn-block', type: 'button', onclick: () => openMoveDialog({ person: p, onChoose: (teamId) => moveWithChecks(p.id, teamId) }) }, icon('transfer', 16), 'Fichar'))))
        : emptyState('No hay agentes libres', 'Cuando liberes a alguien o elimines un equipo, aparece acá. También podés crear personas sin club.', null, 'free'),
    ],
  });
}
