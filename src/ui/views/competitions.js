import { seasonTitles } from '../../core/titles.js';
import { importanceOf, stars } from '../../core/importance.js';
import { divisionsPanel } from '../divisionsPanel.js';
import { leagueActions } from '../leagueActions.js';
import { h } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { emptyState, crest } from '../components.js';
import { compEmblem } from '../compParts.js';
import { openCompetitionForm } from '../compForms.js';
import { celebrate } from '../fx.js';
import { icon } from '../icons.js';
import { COMP_KINDS } from '../../core/constants.js';
import { seasonsOf, openSeasonOf, latestFinishedSeason } from '../../core/compQueries.js';
import { COMP_SORTS, compSortOf, sortedCompetitions, setCompSort, moveCompetition } from '../../core/compOrder.js';
import { friendliesPanel } from '../friendliesPanel.js';

const STATUS = { setup: 'En preparación', active: 'En curso', finished: 'Finalizada' };

function afterCreate(comp) {
  if (!comp) return;
  const st = app.session.state;
  celebrate({ kicker: 'Nueva competición', title: comp.name, subtitle: comp.recopa ? 'Recopa' : COMP_KINDS[comp.kind], visual: compEmblem(st, comp, 'xl'), sound: 'create' });
  app.go(`#/u/${st.meta.id}/comp/${comp.id}`);
}

export function competitionsView() {
  const state = app.session.state;
  const uid = state.meta.id;
  const comps = sortedCompetitions(state);
  const sort = compSortOf(state);
  const sorter = h('label', { class: 'comp-sort' }, h('span', null, 'Ordenar'),
    h('select', { 'aria-label': 'Ordenar competiciones', onchange: async (e) => { await app.session.run((s) => setCompSort(s, e.target.value)); app.refresh(); } },
      Object.entries(COMP_SORTS).map(([k, v]) => h('option', { value: k, selected: k === sort ? true : null }, v))));
  const newButtons = () => [
    h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openCompetitionForm({ kind: 'league' }).then(afterCreate) }, icon('plus', 18), 'Nueva liga'),
    h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openCompetitionForm({ kind: 'knockout' }).then(afterCreate) }, icon('plus', 18), 'Nueva copa'),
  ];
  return universeShell({
    active: 'comps',
    content: [
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'kicker' }, 'Torneos de tu universo'), h('h1', null, `Competiciones (${comps.length})`)), comps.length ? h('div', { class: 'actions actions-wrap' }, newButtons()) : null),
      leagueActions(app.session),
      divisionsPanel(app.session),
      comps.length > 1 ? h('div', { class: 'comp-toolbar' }, sorter,
        h('small', { class: 'muted' }, sort === 'custom' ? 'Usá las flechas de cada competición para acomodarlas.' : 'Elegí "Mi orden" para acomodarlas a mano; las flechas también lo activan.')) : null,
      comps.length
        ? h('div', { class: 'grid grid-comps' }, comps.map((c, i) => compCard(state, uid, c, i, comps.length)))
        : emptyState('Todavía no hay competiciones', 'Armá una liga todos contra todos o una copa eliminatoria, con o sin fase de grupos. Después le sumás equipos y arranca la temporada.', h('div', { class: 'actions' }, newButtons()), 'trophy'),
      friendliesPanel(state),
    ],
  });
}

const move = (id, delta) => async (e) => {
  e.preventDefault(); e.stopPropagation();
  await app.session.run((s) => moveCompetition(s, id, delta));
  app.refresh();
};

function compCard(state, uid, c, i, n) {
  const open = openSeasonOf(state, c.id);
  const last = latestFinishedSeason(state, c.id);
  const total = seasonsOf(state, c.id).length;
  const titles = last ? seasonTitles(last) : [];
  return h(
    'a',
    { class: `card comp-card kind-${c.kind}`, href: `#/u/${uid}/comp/${c.id}`, style: `--i:${Math.min(i, 14)}` },
    n > 1 ? h('span', { class: 'comp-move' },
      h('button', { type: 'button', class: 'comp-move-btn', title: 'Subir', 'aria-label': `Subir ${c.name}`, disabled: i === 0 ? true : null, onclick: move(c.id, -1) }, '▲'),
      h('button', { type: 'button', class: 'comp-move-btn', title: 'Bajar', 'aria-label': `Bajar ${c.name}`, disabled: i === n - 1 ? true : null, onclick: move(c.id, 1) }, '▼')) : null,
    compEmblem(state, c, 'lg'),
    h('div', { class: 'comp-card-body' }, h('span', { class: 'kind-tag' }, c.recopa ? 'Recopa' : COMP_KINDS[c.kind]), h('h3', null, c.name), h('span', { class: 'imp-stars', title: 'Importancia: ' + importanceOf(state, c).label }, stars(importanceOf(state, c).level)), h('p', { class: 'muted small' }, total ? `${total} ${total === 1 ? 'temporada' : 'temporadas'}` : 'Sin temporadas todavía')),
    open ? h('span', { class: `chip ${open.status === 'active' ? 'chip-signing' : 'chip-transfer'}` }, `${open.label} · ${STATUS[open.status]}`) : null,
    titles.map(title => {
      const team=state.teams.get(title.championId);
      return h('div',{class:'comp-champ'},icon('crown',16),crest(state,team,'sm'),h('span',null,(title.tournament ? title.tournament+' · ' : '')+team.name));
    }),
  );
}
