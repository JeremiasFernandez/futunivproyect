import { QUALIFICATION_SCOPES } from '../core/qualification.js';
import { IMPORTANCE, NO_TITLE, importanceOf, setImportance, stars, levelInfo, importanceText } from '../core/importance.js';
import { TITLE_MODES } from '../core/titles.js';
import { h, field, formModal, toast } from './dom.js';
import { app } from './app-context.js';
import { imagePicker } from './forms.js';
import { compEmblem } from './compParts.js';
import { icon } from './icons.js';
import { imageOf } from '../core/selectors.js';
import { GROUP_OPTIONS, GROUP_ADVANCE_OPTIONS, KNOCKOUT_FORMATS, TIE_RULES, DEFAULT_LEAGUE_CONFIG, DEFAULT_KNOCKOUT_CONFIG } from '../core/constants.js';
import { roundFormat, MAX_LEAGUE_LEGS, legsLabel } from '../core/fixtures.js';
import { createCompetition, updateCompetition, CUP_SLOT_RULES } from '../core/competitions.js';
import { activeCompetitions } from '../core/compQueries.js';
import { updateSeasonConfig, renameSeason, knockoutDraw } from '../core/seasons.js';
import { RECOPA_FORMATS, createRecopa, updateRecopa, recopaEntrants, recopaCandidates } from '../core/recopa.js';

const numInput = (value, attrs = {}) => h('input', { type: 'number', value, step: 1, ...attrs });
const option = (value, label, selected) => h('option', { value, selected }, label);
const select = (options, current, label) => h('select', { 'aria-label': label }, options.map(([v, l]) => option(v, l, String(v) === String(current))));

// ---------- Piezas visuales del formulario ----------
// Dibujitos propios de este formulario (mismo trazo que icons.js).
const GLYPHS = {
  table: ['M4 5h16v14H4z', 'M4 9.5h16M4 14h16', 'M9 5v14'],
  split: ['M3 5h8v14H3z', 'M13 5h8v14h-8z', 'M3 9.5h8M13 9.5h8M3 14h8M13 14h8'],
  oneway: ['M4 12h15', 'M14 7l5 5-5 5'],
  twoway: ['M4 8.5h15', 'M15 4.5l4 4-4 4', 'M20 15.5H5', 'M9 11.5l-4 4 4 4'],
  bracket: ['M3 4h5v6H3', 'M3 14h5v6H3', 'M8 7h3v10H8', 'M11 12h3', 'M14 9h7v6h-7z'],
  groups: ['M3 3h8v8H3z', 'M13 3h8v8h-8z', 'M3 13h8v8H3z', 'M13 13h8v8h-8z'],
  up: ['M12 20V5', 'M6 11l6-6 6 6'],
  down: ['M12 4v15', 'M6 13l6 6 6-6'],
  sliders: ['M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0', 'M14 4v4M8 10v4M16 16v4'],
};
const NS = 'http://www.w3.org/2000/svg';
function glyph(name, size = 26) {
  if (!GLYPHS[name]) return icon(name, size);
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, String(v));
  for (const d of GLYPHS[name]) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.append(p); }
  return svg;
}

// Tarjetas para elegir una opción (radios nativos: se usan con teclado). el.value devuelve la elegida.
let choiceSeq = 0;
function choice(label, opts, current, { compact = false } = {}) {
  const name = `choice-${++choiceSeq}`;
  const el = h('div', { class: `choice-grid${compact ? ' is-compact' : ''}`, role: 'radiogroup', 'aria-label': label },
    opts.map((o) => h('label', { class: 'choice-card' },
      h('input', { type: 'radio', name, value: String(o.value), checked: String(o.value) === String(current) }),
      o.icon ? h('span', { class: 'choice-icon' }, glyph(o.icon)) : null,
      h('span', { class: 'choice-text' }, h('strong', null, o.title), o.text ? h('small', null, o.text) : null))));
  const radios = [...el.querySelectorAll('input')];
  if (!radios.some((r) => r.checked)) radios[0].checked = true;
  Object.defineProperty(el, 'value', {
    get: () => radios.find((r) => r.checked).value,
    set: (v) => { const r = radios.find((x) => x.value === String(v)); if (r) r.checked = true; },
  });
  return el;
}

// Como field(), pero sin <label> alrededor (para grupos de tarjetas).
const group = (label, control, hint = null) => h('div', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);
const subhead = (title, text = null) => h('div', { class: 'adv-sub' }, h('strong', null, title), text ? h('small', null, text) : null);

// Sección plegable con las opciones avanzadas. Avisa cuántas se cambiaron respecto de lo normal.
function advancedBox(nodes, customCount) {
  const badge = h('span', { class: 'adv-badge' });
  const box = h('details', { class: 'adv-box' },
    h('summary', null,
      h('span', { class: 'adv-icon' }, glyph('sliders', 22)),
      h('span', { class: 'adv-title' }, h('strong', null, 'Opciones avanzadas'), h('small', null, 'Ya vienen con valores normales. Tocalas solo si querés algo distinto.')),
      badge, h('span', { class: 'adv-chevron' }, icon('chevron', 18))),
    h('div', { class: 'adv-body stack' }, nodes));
  const refresh = () => {
    const n = customCount();
    badge.textContent = n ? `${n} ${n === 1 ? 'cambio' : 'cambios'}` : 'Por defecto';
    badge.classList.toggle('is-custom', n > 0);
  };
  return { box, refresh };
}

// Envuelve todo: el resumen en palabras y el aviso de avanzadas se actualizan con cada cambio.
function assemble(basic, adv, summaryText, sync = () => {}) {
  const summary = h('p', { class: 'rules-summary' }, icon('list', 18), h('span'));
  const refresh = () => { sync(); summary.lastChild.textContent = summaryText(); adv.refresh(); };
  const root = h('div', { class: 'stack comp-rules' }, basic, summary, adv.box);
  root.addEventListener('input', refresh);
  root.addEventListener('change', refresh);
  refresh();
  return root;
}

const nameOf = (menu) => (menu.value ? menu.selectedOptions[0].text : '');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const pointsCustom = (w, d, l) => Number(w.value) !== 3 || Number(d.value) !== 1 || Number(l.value) !== 0;

// Campos de reglas según el tipo de competición. read() devuelve los valores tal como están en pantalla
// (la validación real la hace el dominio). Arriba va lo básico; lo demás queda plegado en "Opciones avanzadas".
export function configFields(kind, cfg, { selfId = null, season = null } = {}) {
  const state = app.session.state;
  const labels = state.meta.config.clubLabels || [];
  const labelInputs = labels.map(l=>h('input',{type:'checkbox',value:l.id,checked:cfg?.qualifyingLabelIds?.includes(l.id)}));
  const labelSection = h('div',{class:'stack'},
    subhead('Plazas por etiqueta', labels.length ? 'Los clubes con cualquiera de estas etiquetas entran en cada edición.' : 'Creá una etiqueta en Equipos para habilitar estas plazas.'),
    labels.map((l,i)=>h('label',{class:'switch-row'},labelInputs[i],l.name)));
  const labelIds = () => labelInputs.filter(input=>input.checked).map(input=>input.value);
  const others = activeCompetitions(state).filter((c) => c.id !== selfId);
  if (kind === 'league') {
    const c = { ...DEFAULT_LEAGUE_CONFIG, ...cfg };
    const format = choice('Formato de liga', [
      { value: 'regular', icon: 'table', title: 'Liga tradicional', text: 'Todos contra todos en una sola tabla.' },
      { value: 'split', icon: 'split', title: 'Apertura y Clausura', text: 'Dos torneos cortos por año y una tabla acumulada.' },
    ], c.splitSeason ? 'split' : 'regular');
    // De 1 a 5 vueltas con un toque; más que eso, "Personalizable" y se escribe la cantidad.
    const legCount = Number(c.legs) || 2;
    const legs = choice('Vueltas entre cada par de equipos', [
      { value: 1, title: '1', text: 'Solo ida' },
      { value: 2, title: '2', text: 'Ida y vuelta' },
      { value: 3, title: '3', text: 'vueltas' },
      { value: 4, title: '4', text: 'vueltas' },
      { value: 5, title: '5', text: 'vueltas' },
      { value: 'custom', title: '✎', text: 'Personalizable' },
    ], legCount > 5 ? 'custom' : legCount, { compact: true });
    const customLegs = numInput(legCount > 5 ? legCount : 6, { min: 6, max: MAX_LEAGUE_LEGS, 'aria-label': 'Cantidad de vueltas' });
    const customRow = h('div', { class: 'zone-line' }, h('span', null, 'Cantidad de vueltas'), customLegs, h('small', { class: 'muted' }, `de 6 a ${MAX_LEAGUE_LEGS}`));
    const legsValue = () => (legs.value === 'custom' ? Math.min(MAX_LEAGUE_LEGS, Math.max(1, Math.round(Number(customLegs.value) || 6))) : Number(legs.value));
    const legsHint = h('span', { class: 'field-hint' });
    const legsField = h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Vueltas entre cada par'), legs, customRow, legsHint);
    const qCount = numInput(c.qualifyCount, { min: 0, max: 64, 'aria-label': 'Cuántos clasifican' });
    const qTarget = select([['', 'Ninguna (solo pinta la zona)'], ...others.map((o) => [o.id, o.name])], c.qualifyTargetId || '', 'Destino de los clasificados');
    const rCount = numInput(c.relegateCount, { min: 0, max: 64, 'aria-label': 'Cuántos descienden' });
    const rTarget = select([['', 'Ninguna (solo pinta la zona)'], ...others.filter((o) => o.kind === 'league').map((o) => [o.id, o.name])], c.relegateTargetId || '', 'Liga a la que descienden');
    const zones = h('div', { class: 'zone-grid' },
      h('div', { class: 'zone-card is-up' },
        h('div', { class: 'zone-head' }, glyph('up', 20), h('strong', null, 'Arriba de la tabla')),
        h('div', { class: 'zone-line' }, h('span', null, 'Clasifican los primeros'), qCount),
        field('¿A qué competición?', qTarget)),
      h('div', { class: 'zone-card is-down' },
        h('div', { class: 'zone-head' }, glyph('down', 20), h('strong', null, 'Abajo de la tabla')),
        h('div', { class: 'zone-line' }, h('span', null, 'Descienden los últimos'), rCount),
        field('¿A qué liga?', rTarget)));

    // ---- Avanzadas ----
    const win = numInput(c.pointsWin, { min: -100, max: 100 });
    const draw = numInput(c.pointsDraw, { min: -100, max: 100 });
    const loss = numInput(c.pointsLoss, { min: -100, max: 100 });
    const carry = select([['reset', 'Empezar desde cero'], ['carry', 'Conservar los puntos del Apertura']], c.carryPoints ? 'carry' : 'reset', 'Puntos al comenzar el Clausura');
    const titles = select(Object.entries(TITLE_MODES), c.titleMode ?? (c.splitSeason ? 'annual' : 'both'), 'Sistema de títulos');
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
        h('button',{type:'button',class:'btn btn-small',onclick:(e)=>{const root=e.currentTarget.closest('.comp-rules');editors.delete(read);row.remove();root?.dispatchEvent(new Event('change'));}},'Quitar vía'));
      routeList.append(row); editors.add(read);
    }
    for (const route of c.phaseRoutes || []) addRoute(route);
    const splitBox = h('div', { class: 'stack' },
      subhead('Apertura y Clausura', 'Una rueda por torneo. La tabla acumulada suma las dos.'),
      h('div', { class: 'field-row' }, field('Al empezar el Clausura', carry), field('Títulos que se reparten', titles)),
      h('p', { class: 'field-hint' }, 'Cada título de fase premia al primero de esa rueda. Los descensos siempre salen de la acumulada.'),
      subhead('Clasificaciones por torneo', 'La zona de arriba usa la acumulada. Sumá vías para los puestos de cada torneo.'),
      routeList, h('button',{type:'button',class:'btn btn-small',onclick:(e)=>{addRoute();e.currentTarget.dispatchEvent(new Event('change',{bubbles:true}));}},'Agregar vía'));
    const enabled = h('input', { type: 'checkbox', checked: c.secondaryEnabled, class: 'switch' });
    const secondary = numInput(c.secondaryCount || 1, { min: 1, max: 64 });
    const target = select([['', 'Ninguna (solo pinta la zona)'], ...others.map(o => [o.id, o.name])], c.secondaryTargetId || '', 'Destino secundario');
    const secondaryRange = h('small', { class: 'muted' });
    const secondaryRow = h('div', { class: 'field-row' }, field('Cuántos', secondary), field('Clasifican a', target));
    const adv = advancedBox([
      subhead('Puntos por partido', 'Lo normal es 3 por ganar, 1 por empatar y 0 por perder.'),
      h('div', { class: 'field-row' }, field('Victoria', win), field('Empate', draw), field('Derrota', loss)),
      subhead('Segunda zona de clasificación', 'Los que quedan justo debajo de la zona de arriba van a otra competición (por ejemplo, una copa menor).'),
      h('label', { class: 'switch-row' }, enabled, 'Activar segunda zona'),
      secondaryRow, secondaryRange,
      splitBox,
      labelSection,
    ], () => [pointsCustom(win, draw, loss), enabled.checked, labelIds().length > 0,
      format.value === 'split' && carry.value === 'carry', format.value === 'split' && titles.value !== 'both', format.value === 'split' && editors.size > 0].filter(Boolean).length);
    const sync = () => {
      const split = format.value === 'split';
      legsField.hidden = split;
      customRow.hidden = legs.value !== 'custom';
      const n = legsValue();
      legsHint.textContent = n === 1 ? 'Cada par se enfrenta una vez.' : n === 2 ? 'Una vez de local y otra de visitante.'
        : `Cada par se enfrenta ${n} veces, alternando la localía${n % 2 ? ' (con vueltas impares, la localía de más se reparte entre todos)' : ''}.`;
      splitBox.hidden = !split;
      secondaryRow.hidden = !enabled.checked;
      const first = Math.max(0, Number(qCount.value) || 0);
      const next = Math.max(0, Number(secondary.value) || 0);
      secondaryRange.textContent = enabled.checked ? `${nameOf(target) ? nameOf(target) + ' · ' : ''}Puestos ${first + 1}.º al ${first + next}.º` : '';
      secondaryRange.hidden = !enabled.checked;
    };
    const summaryText = () => {
      const parts = [format.value === 'split' ? 'Apertura y Clausura, una rueda cada uno.' : `Todos contra todos, ${legsValue() <= 2 ? legsLabel(legsValue()).toLowerCase() : `a ${legsValue()} vueltas`}.`];
      const q = Number(qCount.value) || 0;
      const r = Number(rCount.value) || 0;
      if (q) parts.push(`${q === 1 ? 'El primero clasifica' : `Los ${q} primeros clasifican`}${nameOf(qTarget) ? ` a ${nameOf(qTarget)}` : ''}.`);
      if (enabled.checked && Number(secondary.value)) parts.push(`${plural(Number(secondary.value), 'equipo más va', 'equipos más van')}${nameOf(target) ? ` a ${nameOf(target)}` : ' a la segunda zona'}.`);
      if (r) parts.push(`${r === 1 ? 'El último desciende' : `Los ${r} últimos descienden`}${nameOf(rTarget) ? ` a ${nameOf(rTarget)}` : ''}.`);
      if (!q && !r) parts.push('Sin clasificados ni descensos.');
      if (pointsCustom(win, draw, loss)) parts.push(`Puntos: ${win.value}/${draw.value}/${loss.value}.`);
      return parts.join(' ');
    };
    const basic = h('div', { class: 'stack' },
      group('¿Cómo se juega?', format), legsField,
      group('¿Qué pasa al final?', zones, 'Con una liga de destino, la temporada siguiente se arma sola: los que bajan van a esa liga y la misma cantidad sube.'));
    return {
      nodes: [assemble(basic, adv, summaryText, sync)],
      read: () => ({ qualifyingLabelIds:labelIds(), pointsWin: win.value, pointsDraw: draw.value, pointsLoss: loss.value, splitSeason: format.value === 'split', phaseRoutes:format.value === 'split' ? [...editors].map(read=>read()) : [], titleMode: titles.value, carryPoints: carry.value === 'carry', legs: legsValue(), qualifyCount: qCount.value, qualifyTargetId: qTarget.value || null, secondaryEnabled: enabled.checked, secondaryCount: secondary.value, secondaryTargetId: target.value || null, relegateCount: rCount.value, relegateTargetId: rTarget.value || null }),
    };
  }

  // ---------- Copas ----------
  const c = { ...DEFAULT_KNOCKOUT_CONFIG, ...cfg };
  const structure = choice('Formato de la copa', [
    { value: 'direct', icon: 'bracket', title: 'Eliminación directa', text: 'Cruces desde la primera ronda: el que pierde, afuera.' },
    { value: 'groups', icon: 'groups', title: 'Grupos y después cruces', text: 'Como un Mundial: los mejores de cada grupo pasan al cuadro.' },
  ], c.groups ? 'groups' : 'direct');
  const groups = select(GROUP_OPTIONS.filter((g) => g).map((g) => [g, `${g} grupos`]), c.groups || 4, 'Fase de grupos');
  const advance = select([], c.groupAdvance, 'Clasificados por grupo');
  const custom = h('input', { type: 'checkbox', checked: !!c.groupAdvanceByGroup, class: 'switch' });
  const qualifiers = h('div', { class: 'stack' });
  const uniform = field('Pasan por grupo', advance);
  const groupBox = h('div', { class: 'stack form-box' },
    h('div', { class: 'field-row' }, field('Cantidad de grupos', groups, 'Se sortean en bombos según su tier.'), uniform),
    season ? h('label', { class: 'switch-row' }, custom, h('span', null, 'Elegir cupos distintos por grupo')) : null, qualifiers);
  const FAMILIES = { single: ['single', 'single_neutral'], two_legs: ['two_legs', 'two_legs_playoff', 'two_legs_neutral_second'] };
  const familyOf = (f) => (FAMILIES.single.includes(f) ? 'single' : 'two_legs');
  const startFormat = roundFormat(c);
  const family = choice('Partidos de cada cruce', [
    { value: 'single', icon: 'oneway', title: 'Partido único', text: 'Un solo partido. Si empatan, se desempata. La final siempre es en cancha neutral.' },
    { value: 'two_legs', icon: 'twoway', title: 'Ida y vuelta', text: 'Dos partidos: pasa el que gana en el global.' },
  ], familyOf(startFormat));
  const cupTarget = select([['', 'No clasifica a nada'], ...others.map((o) => [o.id, o.name])], c.cupTargetId || '', 'El campeón clasifica a');
  // ---- Tercer puesto (opcional, apagado de entrada) ----
  // Sus estrellas como título: como mucho, una menos que la copa (y 0 = sin título, solo el honor del podio).
  const selfComp = selfId ? state.competitions.get(selfId) : null;
  let cupLevel = selfComp ? importanceOf(state, selfComp).level : 2;
  const thirdOn = h('input', { type: 'checkbox', checked: !!c.thirdPlace, class: 'switch' });
  const thirdLevel = select([], null, 'Importancia del tercer puesto');
  const thirdTarget = select([['', 'No clasifica a nada'], ...others.map((o) => [o.id, o.name])], c.thirdPlaceTargetId || '', 'El tercero clasifica a');
  const fillThirdLevel = () => {
    const keep = Number(thirdLevel.value || (c.thirdPlace ? c.thirdPlaceLevel : cupLevel - 1));
    const top = Math.max(0, cupLevel - 1);
    thirdLevel.replaceChildren(...Array.from({ length: top + 1 }, (_, i) => top - i)
      .map((n) => option(n, n ? `${stars(n)} · ${levelInfo(n).label}` : 'Sin título (solo el honor del podio)', n === Math.min(keep, top))));
  };
  fillThirdLevel();
  const thirdBox = h('div', { class: 'stack form-box' },
    h('div', { class: 'field-row' },
      field('Cuánto vale como título', thirdLevel, 'Siempre al menos una estrella menos que la copa.'),
      field('El tercero clasifica a', thirdTarget, 'Si el tercero ya estaba clasificado, entra el cuarto.')));
  const thirdSection = h('div', { class: 'stack' },
    h('label', { class: 'switch-row' }, thirdOn, h('span', null, 'Partido por el tercer puesto', h('small', { class: 'muted' }, ' · lo juegan los que perdieron las semifinales, en cancha neutral, la fecha antes de la final'))),
    thirdBox);

  // ---- Avanzadas ----
  // Vueltas en grupos: 1 a 5 en el menú y "Personalizable" para escribir hasta el máximo.
  const gLegCount = Number(c.groupLegs) || 1;
  const groupLegsMenu = select([1, 2, 3, 4, 5].map((n) => [n, legsLabel(n)]).concat([['custom', 'Personalizable…']]), gLegCount > 5 ? 'custom' : gLegCount, 'Vueltas en grupos');
  const groupLegsCustom = numInput(gLegCount > 5 ? gLegCount : 6, { min: 6, max: MAX_LEAGUE_LEGS, 'aria-label': 'Cantidad de vueltas en grupos' });
  const groupLegsCustomField = field(`Cantidad de vueltas (6 a ${MAX_LEAGUE_LEGS})`, groupLegsCustom);
  const groupLegs = { get value() { return groupLegsMenu.value === 'custom' ? Math.min(MAX_LEAGUE_LEGS, Math.max(1, Math.round(Number(groupLegsCustom.value) || 6))) : Number(groupLegsMenu.value); } };
  const gWin = numInput(c.groupPointsWin, { min: -100, max: 100 });
  const gDraw = numInput(c.groupPointsDraw, { min: -100, max: 100 });
  const gLoss = numInput(c.groupPointsLoss, { min: -100, max: 100 });
  const advGroups = h('div', { class: 'stack' },
    subhead('Fase de grupos', 'Lo normal: solo ida y 3/1/0 puntos.'),
    h('div', { class: 'field-row' }, field('Vueltas dentro de cada grupo', groupLegsMenu), groupLegsCustomField),
    h('div', { class: 'field-row' }, field('Victoria', gWin), field('Empate', gDraw), field('Derrota', gLoss)));
  const variant = select([], startFormat, 'Formato de los cruces');
  const fillVariant = () => {
    const keep = variant.value || startFormat;
    const list = FAMILIES[family.value];
    variant.replaceChildren(...list.map((f) => option(f, KNOCKOUT_FORMATS[f], f === keep)));
    if (!list.includes(keep)) variant.value = list[0];
  };
  fillVariant();
  // La final a partido único es siempre neutral: una sola opción, sin la variante «de local».
  const formats = Object.entries(KNOCKOUT_FORMATS).filter(([key]) => key !== 'two_legs_single_final' && key !== 'single')
    .map(([key, label]) => [key, key === 'single_neutral' ? 'Partido único (cancha neutral)' : label]);
  const savedFinal = roundFormat(c, true) === 'single' ? 'single_neutral' : roundFormat(c, true);
  const startFinal = c.finalFormat === undefined || roundFormat(c, true) === startFormat ? 'same' : savedFinal;
  const finalFormat = select([['same', 'Igual que los demás cruces'], ...formats], startFinal, 'Formato de la final');
  const tieRule = select(Object.entries(TIE_RULES), c.tieRule, 'Desempate');
  const finalRule = select(Object.entries(TIE_RULES), c.finalTieRule, 'Desempate de la final');
  const cupSlot = select(Object.entries(CUP_SLOT_RULES), c.cupSlotRule || 'runnerUp', 'Si el campeón ya estaba clasificado');
  const cupSlotBox = h('div', { class: 'stack' },
    subhead('Cupo del campeón', 'Qué pasa si el campeón ya tenía lugar en esa competición.'),
    field('Si ya estaba clasificado', cupSlot, 'Subcampeón: entra el que perdió la final. Liga: entra el siguiente de la tabla de la liga que clasifica a ese torneo.'));
  const lastYear = h('input', { type: 'checkbox', checked: c.lastYearOnly === true, class: 'switch' });
  const lastYearBox = h('div', { class: 'stack' },
    subhead('Clasificación del último año', 'Para copas que se juegan cada varios años.'),
    h('label', { class: 'switch-row' }, lastYear, h('span', null, 'Contar solo la clasificación del último año')),
    h('p', { class: 'field-hint' }, 'Si la copa es cada 4 años, entran los que clasificaron en la última temporada de cada liga, no todos los de esos 4 años.'));
  const adv = advancedBox([
    advGroups,
    lastYearBox,
    subhead('Cruces y final', 'Variantes de cancha y una regla propia para la final.'),
    h('div', { class: 'field-row' }, field('Variante de los cruces', variant), field('Formato de la final', finalFormat)),
    h('div', { class: 'field-row' }, field('Si un cruce termina empatado', tieRule), field('Si la final termina empatada', finalRule)),
    h('p', { class: 'field-hint' }, 'Sin prórroga ni penales: avanza el mejor sembrado (mejor tier o mejor puesto en grupos).'),
    cupSlotBox,
    labelSection,
  ], () => {
    const g = structure.value === 'groups';
    return [g && Number(groupLegs.value) !== 1, g && pointsCustom(gWin, gDraw, gLoss), variant.value !== FAMILIES[family.value][0],
      finalFormat.value !== 'same', tieRule.value !== 'extra_pens', finalRule.value !== 'extra_pens', !!cupTarget.value && cupSlot.value !== 'runnerUp', labelIds().length > 0, lastYear.checked].filter(Boolean).length;
  });

  let perGroup = [];
  const groupDraft = [...(c.groupAdvanceByGroup ?? [])];
  let drawn = null;
  function fillAdvance(control, limit, preferred) {
    const allowed = GROUP_ADVANCE_OPTIONS.filter((n) => n <= limit);
    control.replaceChildren(...allowed.map((n) => option(n, n === 1 ? '1 (el primero)' : `${n} (los ${n} primeros)`, n === preferred)));
    if (!allowed.length) control.append(option('', 'Elegí los equipos participantes', true));
    else control.value = allowed.includes(preferred) ? preferred : allowed.at(-1);
    control.disabled = !allowed.length;
  }
  const groupCount = () => (structure.value === 'groups' ? Number(groups.value) : 0);
  const syncGroups = () => {
    const g = groupCount();
    const limit = season && g ? Math.floor(season.participantIds.length / g) : Infinity;
    fillAdvance(advance, limit, Number(advance.value) || c.groupAdvance);
    groupBox.hidden = advGroups.hidden = g === 0;
    const individual = !!(season && g && custom.checked);
    uniform.hidden = individual;
    qualifiers.hidden = !individual;
    const key = `${g}:${individual}`;
    if (drawn === key) return; // no rehacer los selectores mientras se eligen
    drawn = key;
    perGroup = [];
    qualifiers.replaceChildren();
    if (individual) {
      for (const [i, grp] of knockoutDraw(state, season, g).groups.entries()) {
        const control = select([], null, `Clasificados del ${grp.name}`);
        fillAdvance(control, grp.teamIds.length, groupDraft[i] ?? (Number(advance.value) || c.groupAdvance));
        control.addEventListener('change', () => { groupDraft[i] = Number(control.value); });
        perGroup.push(control);
        qualifiers.append(field(`${grp.name} · ${grp.teamIds.length} equipos`, control));
      }
    }
  };
  const sync = () => {
    syncGroups();
    if (!FAMILIES[family.value].includes(variant.value)) fillVariant();
    cupSlotBox.hidden = !cupTarget.value;
    thirdBox.hidden = !thirdOn.checked;
    groupLegsCustomField.hidden = groupLegsMenu.value !== 'custom';
  };
  const summaryText = () => {
    const g = groupCount();
    const parts = [g ? `${g} grupos${groupLegs.value > 1 ? ` a ${groupLegs.value === 2 ? 'ida y vuelta' : `${groupLegs.value} vueltas`}` : ''} (pasan ${advance.value || c.groupAdvance} por grupo) y después cruces` : 'Eliminación directa'];
    parts[0] += family.value === 'single' ? ' a partido único.' : ' a ida y vuelta.';
    const fin = finalFormat.value === 'same' ? variant.value : finalFormat.value;
    if (familyOf(fin) !== family.value) parts.push(`La final se juega a ${fin.startsWith('single') ? 'partido único' : 'ida y vuelta'}.`);
    const tie = { none: 'avanza el mejor sembrado', extra_pens: 'hay prórroga y penales', pens: 'se va directo a penales' }[tieRule.value];
    parts.push(`Si empatan, ${tie}.`);
    parts.push(nameOf(cupTarget) ? `El campeón juega ${nameOf(cupTarget)}.` : 'El campeón no clasifica a otra competición.');
    if (thirdOn.checked) parts.push(`Hay partido por el tercer puesto${Number(thirdLevel.value) ? ` (vale ${stars(Number(thirdLevel.value))})` : ' (sin título)'}${nameOf(thirdTarget) ? ` y el tercero juega ${nameOf(thirdTarget)}` : ''}.`);
    return parts.join(' ');
  };
  const basic = h('div', { class: 'stack' },
    group('¿Cómo se juega?', structure), groupBox,
    group('Partidos de cada cruce', family),
    field('El campeón clasifica a', cupTarget, 'Por ejemplo: el campeón de la copa nacional juega la copa continental.'),
    thirdSection);
  return {
    // La importancia se elige afuera (en el formulario de la competición): al cambiarla se ajustan las estrellas del tercer puesto.
    setCupLevel: (level) => { cupLevel = level; fillThirdLevel(); },
    nodes: [assemble(basic, adv, summaryText, sync)],
    read: () => ({
      qualifyingLabelIds:labelIds(), groups: groupCount(), groupLegs: groupLegs.value, groupAdvance: advance.value || c.groupAdvance,
      groupAdvanceByGroup: groupCount() && perGroup.length ? perGroup.map((input, i) => input.value || groupDraft[i] || c.groupAdvance) : null,
      groupPointsWin: gWin.value, groupPointsDraw: gDraw.value, groupPointsLoss: gLoss.value, format: variant.value,
      finalFormat: finalFormat.value === 'same' ? variant.value : finalFormat.value, tieRule: tieRule.value, finalTieRule: finalRule.value,
      cupTargetId: cupTarget.value || null, cupSlotRule: cupSlot.value, lastYearOnly: lastYear.checked,
      thirdPlace: thirdOn.checked, thirdPlaceLevel: Number(thirdLevel.value) || 0, thirdPlaceTargetId: thirdOn.checked ? thirdTarget.value || null : null,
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
  // Las copas también pueden ser de 0 estrellas: se juegan, pero no dan un título de verdad.
  const levels = k === 'league' ? IMPORTANCE : [NO_TITLE, ...IMPORTANCE];
  const importance = choice('Importancia', levels.map((l) => ({ value: l.level, title: l.level ? stars(l.level) : '☆ 0', text: l.label })), current, { compact: true });
  const importanceHint = h('span', { class: 'field-hint' });
  const syncImportance = () => {
    const l = levelInfo(Number(importance.value));
    importanceHint.textContent = l.level ? `${importanceText(l.level, k)} Define cuánto se festeja un título, el premio y el peso de cada partido.` : `${l.text} El campeón queda en la historia de la copa, pero no suma a su vitrina.`;
    cf.setCupLevel?.(l.level);
  };
  importance.addEventListener('change', syncImportance); syncImportance();
  return formModal({
    wide: true,
    title: competition ? (editingRecopa ? 'Editar recopa' : 'Editar reglas') : k === 'league' ? 'Nueva liga' : 'Nueva copa',
    submitLabel: competition ? 'Guardar cambios' : 'Crear competición',
    body: [
      competition ? h('p', { class: 'note' }, icon('star', 16), ' Los cambios valen para las próximas temporadas. Las plazas por etiqueta también se actualizan en la edición en preparación.') : null,
      typeSwitch ? field('Tipo', typeSwitch, 'Recopa: una copa entre campeones de otras competiciones (final, triangular, mini liga o eliminatoria).') : null,
      field('Logo', picker.el),
      field('Nombre', nameInput),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Importancia'), importance, importanceHint),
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
