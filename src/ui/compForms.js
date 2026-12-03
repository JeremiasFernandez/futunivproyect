import { QUALIFICATION_SCOPES } from '../core/qualification.js';
import { IMPORTANCE, importanceOf, setImportance, stars } from '../core/importance.js';
import { TITLE_MODES } from '../core/titles.js';
import { h, field, formModal, toast } from './dom.js';
import { app } from './app-context.js';
import { imagePicker } from './forms.js';
import { compEmblem } from './compParts.js';
import { icon } from './icons.js';
import { imageOf } from '../core/selectors.js';
import { GROUP_OPTIONS, GROUP_ADVANCE_OPTIONS, KNOCKOUT_FORMATS, TIE_RULES, DEFAULT_LEAGUE_CONFIG, DEFAULT_KNOCKOUT_CONFIG } from '../core/constants.js';
import { roundFormat } from '../core/fixtures.js';
import { createCompetition, updateCompetition, CUP_SLOT_RULES } from '../core/competitions.js';
import { activeCompetitions } from '../core/compQueries.js';
import { updateSeasonConfig, renameSeason, knockoutDraw } from '../core/seasons.js';
import { RECOPA_FORMATS, createRecopa, updateRecopa, recopaEntrants, recopaCandidates } from '../core/recopa.js';

const numInput = (value, attrs = {}) => h('input', { type: 'number', value, step: 1, ...attrs });
const option = (value, label, selected) => h('option', { value, selected }, label);
const select = (options, current, label) => h('select', { 'aria-label': label }, options.map(([v, l]) => option(v, l, String(v) === String(current))));

// Campos de reglas según el tipo de competición. read() devuelve los valores tal como están en pantalla
// (la validación real la hace el dominio).
export function configFields(kind, cfg, { selfId = null, season = null } = {}) {
  const state = app.session.state;
  const labels = state.meta.config.clubLabels || [];
  const labelInputs = labels.map(l=>h('input',{type:'checkbox',value:l.id,checked:cfg?.qualifyingLabelIds?.includes(l.id)}));
  const labelSection = h('details',{class:'form-box',open:!!cfg?.qualifyingLabelIds?.length},
    h('summary',null,'Clasificación por etiqueta'),
    h('p',{class:'muted'},labels.length ? 'Los clubes con cualquiera de estas etiquetas tienen plaza en cada edición.' : 'Creá una etiqueta en Equipos para habilitar sus plazas.'),
    labels.map((l,i)=>h('label',{class:'switch-row'},labelInputs[i],l.name)));
  const labelIds = () => labelInputs.filter(input=>input.checked).map(input=>input.value);
  const others = activeCompetitions(state).filter((c) => c.id !== selfId);
  if (kind === 'league') {
    const c = { ...DEFAULT_LEAGUE_CONFIG, ...cfg };
    const win = numInput(c.pointsWin, { min: -100, max: 100 });
    const draw = numInput(c.pointsDraw, { min: -100, max: 100 });
    const loss = numInput(c.pointsLoss, { min: -100, max: 100 });
    const legs = select([[1, 'Solo ida'], [2, 'Ida y vuelta']], c.legs, 'Partidos entre cada par de equipos');
    const format = select([['regular', 'Liga tradicional'], ['split', 'Apertura y Clausura']], c.splitSeason ? 'split' : 'regular', 'Formato de liga');
    const carry = select([['reset', 'Empezar desde cero'], ['carry', 'Conservar los puntos del Apertura']], c.carryPoints ? 'carry' : 'reset', 'Puntos al comenzar el Clausura');
    const titles = select(Object.entries(TITLE_MODES), c.titleMode ?? (c.splitSeason ? 'annual' : 'both'), 'Sistema de títulos');
    const titlesField = field('Sistema de títulos', titles, 'Cada título de fase premia al primero de esa rueda. Los descensos se definen por la acumulada.');
    const legsField = field('Partidos entre cada par de equipos', legs);
    const phaseField = field('Puntos al comenzar el Clausura', carry, 'Una rueda por torneo. La tabla acumulada suma ambas ruedas.');
    const routeList = h('div',{class:'stack'});
    const editors = new Set();
    function addRoute(r={}) {
      const scope = select(Object.entries(QUALIFICATION_SCOPES),r.scope || 'opening','Tabla de origen');
      const first = numInput(r.first ?? 1,{min:1,max:64});
      const count = numInput(r.count ?? 1,{min:1,max:64});
      const dest = select([['','Elegí una competición'],...others.map(o=>[o.id,o.name])],r.targetId,'Competición de destino');
      const range = h('small',{class:'muted'});
      const preview=()=>{ range.textContent='Puestos '+first.value+'.º al '+(Number(first.value)+Number(count.value)-1)+'.º'; };
      first.addEventListener('input',preview); count.addEventListener('input',preview); preview();
      const read=()=>({scope:scope.value,first:first.value,count:count.value,targetId:dest.value});
      const row=h('div',{class:'stack form-box'},field('Tabla de origen',scope),h('div',{class:'field-row'},field('Desde el puesto',first),field('Cupos',count)),range,field('Clasifican a',dest),
        h('button',{type:'button',class:'btn btn-small',onclick:()=>{editors.delete(read);row.remove();}},'Quitar vía'));
      routeList.append(row); editors.add(read);
    }
    for (const route of c.phaseRoutes || []) addRoute(route);
    const routesPanel=h('details',{class:'panel',open:editors.size>0},h('summary',null,'Clasificaciones por fase'),
      h('p',{class:'muted'},'La principal y la secundaria usan la acumulada. Agregá vías para los puestos de cada torneo o para otros puestos de la acumulada.'),
      routeList,h('button',{type:'button',class:'btn btn-small',onclick:()=>addRoute()},'Agregar vía'));
    const showFormat = () => {
      legsField.hidden = format.value === 'split';
      routesPanel.hidden = titlesField.hidden = phaseField.hidden = !legsField.hidden;
    };
    format.addEventListener('change', showFormat);
    showFormat();
    const qCount = numInput(c.qualifyCount, { min: 0, max: 64 });
    const qTarget = select([['', 'Sin destino (solo marca la zona)'], ...others.map((o) => [o.id, o.name])], c.qualifyTargetId || '', 'Destino de los clasificados');
    const enabled = h('input', { type: 'checkbox', checked: c.secondaryEnabled });
    const secondary = numInput(c.secondaryCount || 1, { min: 1, max: 64 });
    const target = select([['', 'Sin destino (solo marca la zona)'], ...others.map(o => [o.id, o.name])], c.secondaryTargetId || '', 'Destino secundario');
    const primaryRange = h('small', { class: 'muted' });
    const secondaryRange = h('small', { class: 'muted' });
    function refreshRanges() {
      const first = Math.max(0, Number(qCount.value) || 0);
      const next = Math.max(0, Number(secondary.value) || 0);
      const range = (menu, start, count) => count ? (menu.value ? menu.selectedOptions[0].text + ' · ' : '') + 'Puestos ' + start + '.º al ' + (start + count - 1) + '.º' : 'Sin cupos';
      primaryRange.textContent = range(qTarget, 1, first);
      secondary.disabled = target.disabled = !enabled.checked;
      secondaryRange.textContent = enabled.checked ? range(target, first + 1, next) : '';
    }
    for (const control of [enabled, secondary, target, qCount, qTarget]) control.addEventListener('input', refreshRanges);
    refreshRanges();
    const rCount = numInput(c.relegateCount, { min: 0, max: 64 });
    const rTarget = select([['', 'Sin destino (solo marca la zona)'], ...others.filter((o) => o.kind === 'league').map((o) => [o.id, o.name])], c.relegateTargetId || '', 'Liga a la que descienden');
    return {
      nodes: [
        h('div', { class: 'field-row' }, field('Puntos por victoria', win), field('Por empate', draw), field('Por derrota', loss)),
        labelSection, field('Formato de liga', format), legsField, phaseField, titlesField,
        h('h3', { class: 'form-sub' }, icon('trophy', 18), 'Clasificación principal'),
        h('div', { class: 'field-row' }, field('Cuántos clasifican', qCount), field('Clasifican a', qTarget)), primaryRange,
        h('h3', { class: 'form-sub' }, 'Clasificación secundaria'),
        h('label', { class: 'switch-row' }, enabled, 'Activar clasificación secundaria'),
        h('div', { class: 'field-row' }, field('Cuántos clasifican', secondary), field('Clasifican a', target)), secondaryRange, routesPanel,
        h('h3', { class: 'form-sub' }, icon('back', 18), 'Descensos'),
        h('div', { class: 'field-row' }, field('Cuántos descienden', rCount), field('Liga de destino', rTarget)),
        h('p', { class: 'note' }, icon('star', 16), ' Con destino, la próxima temporada se arma sola: los que descienden bajan y la misma cantidad sube desde esa liga.'),
      ],
      read: () => ({ qualifyingLabelIds:labelIds(), pointsWin: win.value, pointsDraw: draw.value, pointsLoss: loss.value, splitSeason: format.value === 'split', phaseRoutes:format.value === 'split' ? [...editors].map(read=>read()) : [], titleMode: titles.value, carryPoints: carry.value === 'carry', legs: legs.value, qualifyCount: qCount.value, qualifyTargetId: qTarget.value || null, secondaryEnabled: enabled.checked, secondaryCount: secondary.value, secondaryTargetId: target.value || null, relegateCount: rCount.value, relegateTargetId: rTarget.value || null }),
    };
  }
  const c = { ...DEFAULT_KNOCKOUT_CONFIG, ...cfg };
  const groups = select(GROUP_OPTIONS.map((g) => [g, g === 0 ? 'Sin fase de grupos' : `${g} grupos`]), c.groups, 'Fase de grupos');
  const groupLegs = select([[1, 'Solo ida'], [2, 'Ida y vuelta']], c.groupLegs, 'Partidos en grupos');
  const advance = select([], c.groupAdvance, 'Clasificados por grupo');
  const gWin = numInput(c.groupPointsWin, { min: -100, max: 100 });
  const gDraw = numInput(c.groupPointsDraw, { min: -100, max: 100 });
  const gLoss = numInput(c.groupPointsLoss, { min: -100, max: 100 });
  const formats = Object.entries(KNOCKOUT_FORMATS).filter(([key]) => key !== 'two_legs_single_final');
  const format = select(formats, roundFormat(c), 'Formato de los cruces');
  const finalFormat = select(formats, roundFormat(c, true), 'Formato de la final');
  const tieRule = select(Object.entries(TIE_RULES), c.tieRule, 'Desempate');
  const finalRule = select(Object.entries(TIE_RULES), c.finalTieRule, 'Desempate de la final');
  const custom = h('input', { type: 'checkbox', checked: !!c.groupAdvanceByGroup, class: 'switch' });
  // El campeón clasifica a otra competición.
  const cupTarget = select([['', 'No clasifica a nada'], ...others.map((o) => [o.id, o.name])], c.cupTargetId || '', 'El campeón clasifica a');
  const cupSlot = select(Object.entries(CUP_SLOT_RULES), c.cupSlotRule || 'runnerUp', 'Si el campeón ya estaba clasificado');
  const cupSlotField = field('Si el campeón ya estaba clasificado', cupSlot, 'Subcampeón: entra el que perdió la final. Liga: entra el siguiente de la tabla de la liga que clasifica a ese torneo.');
  const syncCup = () => { cupSlotField.hidden = !cupTarget.value; };
  cupTarget.addEventListener('change', syncCup); syncCup();
  const qualifiers = h('div', { class: 'stack' });
  const uniform = field('Clasifican al cuadro por grupo', advance);
  const groupBox = h('div', { class: 'stack form-box' }, field('Partidos dentro de cada grupo', groupLegs),
    season ? h('label', { class: 'switch-row' }, custom, h('span', null, 'Elegir cupos distintos por grupo')) : null, uniform, qualifiers,
    h('div', { class: 'field-row' }, field('Puntos por victoria', gWin), field('Por empate', gDraw), field('Por derrota', gLoss)));
  let perGroup = [];
  const groupDraft = [...(c.groupAdvanceByGroup ?? [])];
  function fillAdvance(control, limit, preferred) {
    const allowed = GROUP_ADVANCE_OPTIONS.filter((n) => n <= limit);
    control.replaceChildren(...allowed.map((n) => option(n, String(n), n === preferred)));
    if (!allowed.length) control.append(option('', 'Elegí los equipos participantes', true));
    else control.value = allowed.includes(preferred) ? preferred : allowed.at(-1);
    control.disabled = !allowed.length;
  }
  const sync = () => {
    const g = Number(groups.value);
    const limit = season && g ? Math.floor(season.participantIds.length / g) : Infinity;
    fillAdvance(advance, limit, Number(advance.value) || c.groupAdvance);
    groupBox.hidden = g === 0;
    const individual = !!(season && g && custom.checked);
    uniform.hidden = individual;
    qualifiers.hidden = !individual;
    perGroup = [];
    qualifiers.replaceChildren();
    if (individual) {
      for (const [i, group] of knockoutDraw(state, season, g).groups.entries()) {
        const control = select([], null, `Clasificados del ${group.name}`);
        fillAdvance(control, group.teamIds.length, groupDraft[i] ?? (Number(advance.value) || c.groupAdvance));
        control.addEventListener('change', () => { groupDraft[i] = Number(control.value); });
        perGroup.push(control);
        qualifiers.append(field(`${group.name} · ${group.teamIds.length} equipos`, control));
      }
    }
  };
  groups.addEventListener('change', sync);
  custom.addEventListener('change', sync);
  sync();
  return {
    nodes: [
      labelSection, field('Fase de grupos', groups, 'Los equipos se sortean en bombos según su tier.'),
      groupBox,
      h('h3', { class: 'form-sub' }, icon('trophy', 18), 'Cuadro eliminatorio'),
      field('Formato de los cruces', format, 'El tercer partido se programa si el global queda empatado.'),
      field('Formato de la final', finalFormat, 'Se aplica únicamente a la final.'),
      field('Si un cruce termina empatado', tieRule, 'Sin prórroga ni penales: avanza el equipo con mejor sembrado (mejor tier / mejor puesto en grupos).'),
      field('Si la final termina empatada', finalRule, 'La final tiene su propia regla, independiente de las demás rondas.'),
      h('h3', { class: 'form-sub' }, icon('trophy', 18), 'Premio del campeón'),
      field('El campeón clasifica a', cupTarget, 'Por ejemplo: el campeón de la Copa Argentina juega la Libertadores.'),
      cupSlotField,
    ],
    read: () => ({
      qualifyingLabelIds:labelIds(), groups: groups.value, groupLegs: groupLegs.value, groupAdvance: advance.value || c.groupAdvance,
      groupAdvanceByGroup: perGroup.length ? perGroup.map((input, i) => input.value || groupDraft[i] || c.groupAdvance) : null,
      groupPointsWin: gWin.value, groupPointsDraw: gDraw.value, groupPointsLoss: gLoss.value, format: format.value, finalFormat: finalFormat.value, tieRule: tieRule.value, finalTieRule: finalRule.value,
      cupTargetId: cupTarget.value || null, cupSlotRule: cupSlot.value,
    }),
  };
}

// Campos de una recopa: competiciones de origen, formato y partidos. Muestra quiénes entrarían hoy.
function recopaFields(recopa, selfId, kind = null) {
  const state = app.session.state;
  const r = recopa ?? { sourceIds: [], format: 'final', legs: 1 };
  const comps = recopaCandidates(state, selfId).sort((a, b) => importanceOf(state, b).level - importanceOf(state, a).level || a.name.localeCompare(b.name, 'es'));
  const checks = comps.map((c) => h('input', { type: 'checkbox', value: c.id, checked: r.sourceIds.includes(c.id) ? true : null }));
  const formats = Object.entries(RECOPA_FORMATS).filter(([, f]) => !kind || f.kind === kind);
  const format = select(formats.map(([k, f]) => [k, f.label]), r.format, 'Formato de la recopa');
  const legs = h('select', { 'aria-label': 'Partidos' });
  const hint = h('p', { class: 'muted small' });
  const preview = h('div', { class: 'recopa-preview' });
  const chosen = () => checks.filter((c) => c.checked).map((c) => c.value);
  const sync = () => {
    const f = RECOPA_FORMATS[format.value];
    const league = f.kind === 'league';
    const keep = legs.value || String(r.legs);
    legs.replaceChildren(option(1, league ? 'Solo ida' : 'Partido único', keep === '1'), option(2, 'Ida y vuelta', keep === '2'));
    const n = chosen().length;
    hint.textContent = `${f.hint} Elegidas: ${n}${n < f.min ? ` (faltan ${f.min - n})` : n > f.max ? ` (sobran ${n - f.max})` : ''}.`;
    hint.classList.toggle('is-warn', n < f.min || n > f.max);
    const fake = { id: selfId ?? '__nueva__', recopa: { sourceIds: chosen(), format: format.value, legs: Number(legs.value) } };
    const out = n ? recopaEntrants(state, fake) : { ids: [], notes: [] };
    preview.replaceChildren(
      h('small', null, 'Si se jugara hoy'),
      out.ids.length ? h('div', { class: 'recopa-teams' }, out.ids.map((id) => h('span', { class: 'chip' }, state.teams.get(id)?.name ?? ''))) : h('p', { class: 'muted small' }, n ? 'Todavía no hay campeones en esas competiciones.' : 'Elegí las competiciones de origen.'),
      ...out.notes.slice(1).map((t) => h('p', { class: 'muted small' }, t)));
  };
  checks.forEach((c) => c.addEventListener('change', sync));
  format.addEventListener('change', sync);
  legs.addEventListener('change', sync);
  sync();
  return {
    nodes: [
      h('div', { class: 'form-box stack' },
        h('p', { class: 'muted small' }, 'Juegan los campeones de la última edición terminada de cada competición. Si un club ganó varias, juega una vez y su lugar lo ocupa el subcampeón del torneo más importante que ganó.'),
        comps.length ? h('div', { class: 'recopa-sources' }, comps.map((c, i) => h('label', { class: 'switch-row' }, checks[i], h('span', null, c.name, h('small', { class: 'imp-stars' }, ' ' + stars(importanceOf(state, c).level))))))
          : h('p', { class: 'muted' }, 'Primero creá las competiciones cuyos campeones van a jugar la recopa.')),
      field('Formato', format), field('Partidos', legs), hint, preview,
    ],
    read: () => ({ sourceIds: chosen(), format: format.value, legs: Number(legs.value) }),
  };
}

// Crear (kind) o editar (competition) una competición.
export async function openCompetitionForm({ competition = null, kind = null } = {}) {
  const state = app.session.state;
  const k = competition ? competition.kind : kind;
  const picker = imagePicker({ current: competition ? imageOf(state, competition) : null, previewFor: () => compEmblem(state, { kind: k, imageId: null }, 'lg') });
  const nameInput = h('input', { type: 'text', value: competition ? competition.name : '', maxlength: 60, required: true, placeholder: k === 'league' ? 'Ej.: Liga Profesional' : 'Ej.: Copa de la Liga' });
  const cf = configFields(k, competition ? competition.config : {}, { selfId: competition ? competition.id : null });
  // Las recopas se crean desde "Nueva copa" eligiendo el tipo; una recopa existente se edita con sus propios campos.
  const editingRecopa = !!competition?.recopa;
  const canBeRecopa = !competition && k === 'knockout';
  const rf = editingRecopa || canBeRecopa ? recopaFields(competition?.recopa, competition?.id ?? null, editingRecopa ? competition.kind : null) : null;
  let mode = editingRecopa ? 'recopa' : 'copa';
  const cupBox = h('div', { class: 'stack' }, cf.nodes);
  const recopaBox = rf ? h('div', { class: 'stack' }, rf.nodes) : null;
  const typeSwitch = canBeRecopa ? h('div', { class: 'cv-switch type-switch', role: 'group', 'aria-label': 'Tipo de copa' },
    [['copa', 'Copa'], ['recopa', 'Recopa']].map(([key, label]) => h('button', { type: 'button', 'aria-pressed': String(key === mode), onclick: (e) => {
      mode = key;
      for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      cupBox.hidden = mode !== 'copa'; recopaBox.hidden = mode !== 'recopa';
      nameInput.placeholder = mode === 'recopa' ? 'Ej.: Recopa Sudamericana' : 'Ej.: Copa de la Liga';
    } }, label))) : null;
  if (recopaBox) { cupBox.hidden = mode !== 'copa'; recopaBox.hidden = mode !== 'recopa'; }
  const current = competition ? importanceOf(state, competition).level : (k === 'league' ? 3 : 2);
  const importance = h('select', { 'aria-label': 'Importancia' }, IMPORTANCE.map((l) => h('option', { value: l.level, selected: l.level === current }, `${stars(l.level)} ${l.label}`)));
  return formModal({
    wide: true,
    title: competition ? (editingRecopa ? 'Editar recopa' : 'Editar reglas') : k === 'league' ? 'Nueva liga' : 'Nueva copa',
    submitLabel: competition ? 'Guardar cambios' : 'Crear competición',
    body: [
      competition ? h('p', { class: 'note' }, icon('star', 16), ' Los cambios valen para las próximas temporadas. Las plazas por etiqueta también se actualizan en la edición en preparación.') : null,
      typeSwitch ? field('Tipo', typeSwitch, 'Recopa: una copa entre campeones de otras competiciones (final, triangular, mini liga o eliminatoria).') : null,
      field('Logo', picker.el),
      field('Nombre', nameInput),
      field('Importancia', importance, 'Cuánto festeja la hinchada un título, cuánto paga de premio y cuánto pesa cada partido. Máxima lleva al Éxtasis.'),
      editingRecopa ? recopaBox : recopaBox ? [cupBox, recopaBox] : cf.nodes,
    ],
    onSubmit: async () => {
      const data = { name: nameInput.value, image: picker.getValue(), config: cf.read() };
      const result = await app.session.run((s) => {
        const comp = mode === 'recopa'
          ? (competition ? updateRecopa(s, competition.id, { name: data.name, image: data.image, ...rf.read() }) : createRecopa(s, { name: data.name, image: data.image, ...rf.read() }))
          : competition ? updateCompetition(s, competition.id, data) : createCompetition(s, { ...data, kind: k });
        setImportance(s, comp.id, Number(importance.value));
        return comp;
      });
      if (competition) toast('Reglas guardadas.', 'ok');
      return result;
    },
  });
}

// Reglas de una temporada que todavía no empezó.
export async function openSeasonRulesForm(season) {
  const state = app.session.state;
  const comp = state.competitions.get(season.competitionId);
  const cf = configFields(comp.kind, season.config, { selfId: comp.id, season });
  const label = h('input', { type: 'text', value: season.label, maxlength: 40, required: true });
  return formModal({
    wide: true,
    title: `Reglas de ${season.label}`,
    submitLabel: 'Guardar reglas',
    body: [field('Nombre de la temporada', label), cf.nodes],
    onSubmit: async () => {
      await app.session.run((s) => {
        updateSeasonConfig(s, season.id, cf.read());
        if (label.value.trim() !== season.label) renameSeason(s, season.id, label.value);
      });
      toast('Reglas de la temporada guardadas.', 'ok');
      return true;
    },
  });
}
