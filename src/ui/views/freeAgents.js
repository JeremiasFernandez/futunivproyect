import { h } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell, transferTabs } from '../shell.js';
import { emptyState, playerCard } from '../components.js';
import { moveWithChecks } from '../actions.js';
import { openPersonForm, openMoveDialog } from '../forms.js';
import { icon } from '../icons.js';
import { freeAgents } from '../../core/selectors.js';
import { isCoach, ROLES } from '../../core/constants.js';

// Filtro de la lista por grupo. Se recuerda mientras la app está abierta.
// Un DT cuenta como DT aunque tenga otro rol; el resto va según el tipo de su rol.
const FILTERS = [['all', 'Todos'], ['player', 'Jugadores'], ['coach', 'DT'], ['board', 'Dirigencia'], ['other', 'Cuerpo técnico y otros']];
let filter = 'all';
const groupOf = (p) => (isCoach(p) ? 'coach' : ROLES[p.role]?.kind === 'player' ? 'player' : ROLES[p.role]?.kind === 'board' ? 'board' : 'other');
const matches = (p, f) => f === 'all' || groupOf(p) === f;

export function freeAgentsView() {
  const state = app.session.state;
  const all = freeAgents(state);
  if (filter !== 'all' && !all.some((p) => matches(p, filter))) filter = 'all';
  const list = all.filter((p) => matches(p, filter));
  const count = (f) => all.filter((p) => matches(p, f)).length;
  const filterBar = all.length ? h('div', { class: 'segmented free-filter', role: 'group', 'aria-label': 'Filtrar agentes libres' },
    FILTERS.filter(([id]) => id === 'all' || count(id)).map(([id, label]) => h('button', { class: `seg${filter === id ? ' is-active' : ''}`, type: 'button', 'aria-pressed': filter === id,
      onclick: () => { filter = id; app.refresh(); } }, `${label} (${count(id)})`))) : null;
  const addBtn = () => h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openPersonForm().then((r) => r && app.refresh()) }, icon('plus', 18), 'Nuevo agente libre');
  return universeShell({
    active: 'free',
    content: [
      transferTabs(state.meta.id, 'free'),
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'kicker' }, 'Disponibles para fichar'), h('h1', null, `Agentes libres (${all.length})`)), addBtn()),
      filterBar,
      list.length
        ? h('div', { class: 'grid grid-pcards' }, list.map((p, i) => h('div', { class: 'free-slot', style: `--i:${Math.min(i, 14)}` }, h('span', { class: 'free-ribbon' }, 'Libre'), playerCard(state, p, { i }), h('button', { class: 'btn btn-small btn-block', type: 'button', onclick: () => openMoveDialog({ person: p, onChoose: (teamId) => moveWithChecks(p.id, teamId) }) }, icon('transfer', 16), 'Fichar'))))
        : emptyState('No hay agentes libres', 'Cuando liberes a alguien o elimines un equipo, aparece acá. También podés crear personas sin club.', null, 'free'),
    ],
  });
}
