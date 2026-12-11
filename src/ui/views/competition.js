import { yearOf } from '../../core/years.js';
import { TITLE_MODES, seasonTitles } from '../../core/titles.js';
import { prestigeOf } from '../../core/prestige.js';
import { IMPORTANCE, importanceOf, setImportance, importanceText } from '../../core/importance.js';
import { formModal, field } from '../dom.js';
import { h, confirmDialog } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell, FEDERATION_TIP } from '../shell.js';
import { infoTip } from '../infoTip.js';
import { emptyState, crest, link } from '../components.js';
import { compEmblem } from '../compParts.js';
import { openCompetitionForm } from '../compForms.js';
import { guard } from '../actions.js';
import { icon } from '../icons.js';
import { COMP_KINDS, KNOCKOUT_FORMATS, TIE_RULES } from '../../core/constants.js';
import { createSeason } from '../../core/seasons.js';
import { removeCompetition } from '../../core/competitions.js';
import { seasonsOf, openSeasonOf } from '../../core/compQueries.js';
import { roundFormat, legsLabel } from '../../core/fixtures.js';
import { statisticsPanel } from './statistics.js';

const STATUS = { setup: 'En preparación', active: 'En curso', finished: 'Finalizada' };
const STATUS_CHIP = { setup: 'chip-transfer', active: 'chip-signing', finished: '' };

export function rulesSummary(kind, c) {
  if (kind === 'league') {
    const out = [c.splitSeason ? 'Apertura y Clausura' : legsLabel(c.legs), `${c.pointsWin}-${c.pointsDraw}-${c.pointsLoss} pts`];
    if (c.splitSeason) out.push(TITLE_MODES[c.titleMode || 'annual']);
    if (c.secondaryEnabled) out.push(c.secondaryCount + ' por clasificación secundaria');
    if (c.qualifyCount) out.push(`${c.qualifyCount} clasifican`);
    if (c.relegateCount) out.push(`${c.relegateCount} descienden`);
    return out;
  }
  const out = [c.groups ? `${c.groups} grupos` : 'Sin grupos', `Cruces · ${KNOCKOUT_FORMATS[roundFormat(c)]}`, `Final · ${roundFormat(c, true).startsWith('single') ? KNOCKOUT_FORMATS.single_neutral : KNOCKOUT_FORMATS[roundFormat(c, true)]}`];
  if (c.groups && c.groupLegs > 1) out.push(`Grupos · ${legsLabel(c.groupLegs).toLowerCase()}`);
  if (c.groups) out.push(c.groupAdvanceByGroup ? 'Cupos distintos por grupo' : `${c.groupAdvance} clasifican por grupo`);
  out.push(`Empate: ${TIE_RULES[c.tieRule].split(' (')[0].toLowerCase()}`);
  if (c.finalTieRule !== c.tieRule) out.push(`Empate en la final: ${TIE_RULES[c.finalTieRule].split(' (')[0].toLowerCase()}`);
  if (c.cupTargetId) out.push(c.cupSlotRule === 'league' ? 'El campeón clasifica (si ya estaba, el cupo va a la liga)' : 'El campeón clasifica (si ya estaba, va el subcampeón)');
  if (c.thirdPlace) out.push(`Tercer puesto · ${c.thirdPlaceLevel ? '★'.repeat(c.thirdPlaceLevel) : 'sin título'}${c.thirdPlaceTargetId ? ' · clasifica' : ''}`);
  return out;
}

export function competitionView(compId, tab) {
  const state = app.session.state;
  const uid = state.meta.id;
  const comp = state.competitions.get(compId);
  if (!comp) {
    return universeShell({ active: 'comps', content: emptyState('Esa competición no existe', 'Puede que la hayas eliminado.', h('a', { class: 'btn btn-primary', href: `#/u/${uid}/comps` }, 'Volver a competiciones'), 'trophy') });
  }
  const seasons = seasonsOf(state, comp.id).reverse();
  const open = openSeasonOf(state, comp.id);

  const banner = h(
    'section',
    { class: `banner hero-comp kind-${comp.kind}` },
    h('div', { class: 'banner-main' }, compEmblem(state, comp, 'xl'), h('div', { class: 'banner-text' }, h('p', { class: 'crumb' }, link(`#/u/${uid}/comps`, '‹ Competiciones')), h('h1', { class: 'banner-title' }, comp.name), h('span', { class: 'kind-tag' }, comp.recopa ? 'Recopa' : COMP_KINDS[comp.kind]))),
    h('div', { class: 'rules-chips' }, rulesSummary(comp.kind, comp.config).map((t) => h('span', { class: 'chip' }, t))),
    importancePicker(state, comp),
    comp.archived ? h('p', { class: 'muted' }, 'Competición archivada') : h('div', { class: 'banner-actions' }, h('button', { class: 'btn btn-small btn-on-dark', type: 'button', onclick: () => openCompetitionForm({ competition: comp }).then((r) => r && app.refresh()) }, icon('edit', 16), 'Editar reglas'), h('button', { class: 'btn btn-small btn-on-dark', type: 'button', onclick: () => deleteComp(comp) }, icon('trash', 16), 'Eliminar')),
  );

  const newSeasonBtn = h('button', { class: 'btn btn-primary', type: 'button', disabled: !!open, title: open ? 'Terminá o descartá la temporada actual' : '', onclick: () => startNewSeason(comp) }, icon('plus', 18), 'Nueva temporada');
  const stats = tab === 'stats';
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, [['', 'Temporadas'], ['/stats', 'Estadísticas']].map(([suffix, label]) => {
    const selected = stats === !!suffix;
    return h('a', { class: `tab${selected ? ' is-active' : ''}`, role: 'tab', 'aria-selected': String(selected),
      href: `#/u/${uid}/comp/${comp.id}${suffix}` }, label);
  }));
  return universeShell({
    active: 'comps',
    content: [
      banner,
      tabs,
      stats ? statisticsPanel(state, comp) : [
        h('div', { class: 'page-head page-head-tight' }, h('h2', null, `Temporadas (${seasons.length})`), !comp.archived ? newSeasonBtn : null),
        seasons.length
        ? h('div', { class: 'grid grid-seasons' }, seasons.map((s, i) => seasonCard(state, uid, s, i)))
        : emptyState('Todavía no hay temporadas', 'Una temporada es una edición de la competición: elegís los equipos, se sortea o se arma el fixture y empieza.', h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => startNewSeason(comp) }, icon('plus', 20), 'Crear la primera temporada'), 'pitch'),
      ],
    ],
  });
}

function seasonCard(state, uid, s, i) {
  const titles = seasonTitles(s);
  return h(
    'a',
    { class: 'card season-card', href: `#/u/${uid}/season/${s.id}`, style: `--i:${Math.min(i, 14)}` },
    h('div', { class: 'season-head' }, h('h3', null, s.label), h('span', { class: `chip ${STATUS_CHIP[s.status]}` }, STATUS[s.status])),
    h('p', { class: 'muted small' }, `Año ${yearOf(s)} · ${s.participantIds.length} equipos`),
    titles.map(title => {
      const team=state.teams.get(title.championId);
      return h('div',{class:'comp-champ'},icon('crown',16),crest(state,team,'sm'),h('span',null,(title.tournament ? title.tournament+' · ' : '')+team.name));
    }),
  );
}

async function startNewSeason(comp) {
  let season = null;
  if (await guard(async () => { season = await app.session.run((s) => createSeason(s, comp.id)); })) {
    app.go(`#/u/${app.session.id}/season/${season.id}`);
  }
}

async function deleteComp(comp) {
  const ok = await confirmDialog({
    title: `Eliminar ${comp.name}`,
    message: ['Si ya tuvo temporadas jugadas, se archiva y se conserva su historial. Si no, se borra del todo.'],
    confirmLabel: 'Eliminar competición',
    danger: true,
  });
  if (!ok) return;
  if (await guard(() => app.session.run((s) => removeCompetition(s, comp.id)), 'Competición eliminada.')) app.go(`#/u/${app.session.id}/comps`);
}

// Importancia de la competición: cinco estrellas que se tocan para cambiarla.
function importancePicker(state, comp) {
  const imp = importanceOf(state, comp);
  const set = (level) => guard(async () => { await app.session.run((s) => setImportance(s, comp.id, level)); app.refresh(); });
  return h('section', { class: `imp-picker imp-${imp.level}` },
    h('div', { class: 'imp-picker-head' }, h('small', null, 'Importancia'), h('strong', null, imp.label),
      h('div', { class: 'imp-stars-row', role: 'radiogroup', 'aria-label': 'Importancia de la competición' }, IMPORTANCE.map((l) =>
        h('button', { type: 'button', role: 'radio', class: `imp-star${l.level <= imp.level ? ' is-on' : ''}`, 'aria-checked': String(l.level === imp.level),
          title: `${l.label}: ${importanceText(l.level, comp.kind)}`, disabled: !!comp.archived, onclick: () => set(l.level) }, '★')))),
    h('p', null, importanceText(imp.level, comp.kind)),
    h('dl', { class: 'imp-effects' },
      h('div', null, h('dt', null, 'Festejo del título', infoTip('Cuánto se alegra la hinchada del campeón: le sube el humor esa cantidad. «Éxtasis» es el festejo máximo, solo para la copa más grande.')),
        h('dd', null, imp.ecstasy ? 'Éxtasis' : `+${imp.fans} de humor`)),
      h('div', null, h('dt', null, 'Premio', infoTip('La plata que cobra el campeón, comparada con la de una liga de primera (×1). ×0,6 es un poco más de la mitad; ×2, el doble.')),
        h('dd', null, `×${imp.prize.toLocaleString('es-AR')}`)),
      h('div', null, h('dt', null, 'Cada partido', infoTip('Cuánto pesa cada partido en el humor de la hinchada, comparado con uno de liga de primera. Una final internacional mueve más que una copita.')),
        h('dd', null, imp.match === 1 ? 'normal' : `×${imp.match.toLocaleString('es-AR')}`)),
      h('div', null, h('dt', null, 'Federación', infoTip(FEDERATION_TIP)), h('dd', null, prestigeOf(state).toLocaleString('es-AR') + ' %'))));
}
