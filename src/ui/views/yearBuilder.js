// "Armá tu año": un tablero donde cada competición es una tarjeta.
// Las columnas son las etapas del año (arranca el año → después → gran final). Arrastrar una tarjeta
// sobre otra la hace arrancar cuando esa termina; soltarla en "Arranca el año" la pone al principio;
// al banco, se juega a mano. La pirámide de divisiones (ascensos y descensos) vive en la primera columna.
// Todo se guarda al instante y se puede deshacer. Tocar una tarjeta abre las mismas opciones sin arrastrar.
import { h, toast, openModal } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { icon } from '../icons.js';
import { compEmblem } from '../compParts.js';
import { activeCompetitions, openSeasonOf, currentMatchday } from '../../core/compQueries.js';
import { importanceOf } from '../../core/importance.js';
import { calendarRule, calendarStages, ruleText, setCalendarRule, wouldLoop, yearStatus } from '../../core/calendar.js';
import { divisionLevels, saveDivisions } from '../../core/divisions.js';
import { syncPreparingSeasons } from '../../core/seasons.js';

const undoStacks = new Map(); // uid → [{calendars, divisions}]
let pop = null;               // tarjeta recién movida (animación)

const kindOf = (comp) => (comp.recopa ? 'recopa' : comp.kind);
const KIND_LABEL = { league: 'Liga', knockout: 'Copa', recopa: 'Recopa' };
const isSplit = (comp) => comp.kind === 'league' && (openSeasonOf(app.session.state, comp.id)?.config ?? comp.config)?.splitSeason;

// ---------- Cambios (con deshacer) ----------
function snapshot(state) {
  return {
    calendars: activeCompetitions(state).map((c) => [c.id, c.calendar ? structuredClone(c.calendar) : null]),
    divisions: structuredClone(state.meta.divisions ?? []),
  };
}

async function change(fn, message, popId = null) {
  const session = app.session, uid = session.state.meta.id;
  const before = snapshot(session.state);
  try {
    await session.run((s) => fn(s));
  } catch (error) {
    toast(error.message || 'No se pudo hacer ese cambio.', 'error');
    return false;
  }
  const stack = undoStacks.get(uid) ?? [];
  stack.push(before);
  undoStacks.set(uid, stack.slice(-25));
  pop = popId;
  if (message) toast(message, 'ok', { sound: null });
  await app.refresh();
  return true;
}

async function undo() {
  const session = app.session, uid = session.state.meta.id, stack = undoStacks.get(uid);
  const last = stack?.pop();
  if (!last) return;
  await session.run((s) => {
    for (const [id, cal] of last.calendars) {
      const comp = s.competitions.get(id);
      if (!comp) continue;
      if (cal) comp.calendar = cal; else delete comp.calendar;
      s.put('competitions', comp);
    }
    s.meta.divisions = last.divisions;
    s.touchMeta();
    syncPreparingSeasons(s);
  });
  toast('Cambio deshecho.', 'info', { sound: null });
  await app.refresh();
}

const nameOf = (id) => app.session.state.competitions.get(id)?.name ?? '—';

function setRule(compId, value) {
  const state = app.session.state, comp = state.competitions.get(compId);
  const [kind, target, phase] = value.split(':');
  if (kind === 'after') {
    if (target === compId) return;
    if (wouldLoop(state, compId, target)) { toast(`${nameOf(target)} ya espera a ${comp.name}: no pueden esperarse entre las dos.`, 'error'); return; }
  }
  const msg = kind === 'year' ? `${comp.name} arranca con el año.`
    : kind === 'manual' ? `${comp.name} queda en el banco: la arrancás a mano.`
      : kind === 'auto' ? `${comp.name}: lo decide el juego.`
        : `${comp.name} arranca cuando termine ${phase ? 'el Apertura de ' : ''}${nameOf(target)}.`;
  return change((s) => setCalendarRule(s, compId, value), msg, compId);
}

// ---------- Divisiones ----------
const levelsCopy = (state) => divisionLevels(state).map((l) => ({ id: l.id, up: l.up, down: l.down, number: l.number }));

function saveLevels(levels, message, popId) {
  // La primera no tiene de dónde subir, la última no tiene adónde bajar.
  const fixed = levels.map((l, i) => ({ ...l, up: i ? l.up : 0, down: i === levels.length - 1 ? 0 : l.down }));
  return change((s) => {
    saveDivisions(s, fixed);
    for (const l of fixed) { const c = s.competitions.get(l.id); if (c?.calendar) { delete c.calendar; s.put('competitions', c); } }
    syncPreparingSeasons(s);
  }, message, popId);
}

function addToPyramid(state, compId) {
  const levels = levelsCopy(state);
  if (levels.some((l) => l.id === compId)) return;
  if (!levels.length) {
    // La primera liga que se suelta espera a una segunda: arranca con la más importante que quede.
    const other = activeCompetitions(state).filter((c) => c.kind === 'league' && !c.recopa && c.id !== compId)
      .sort((a, b) => importanceOf(state, b).level - importanceOf(state, a).level)[0];
    if (!other) { toast('Hacen falta dos ligas para armar divisiones.', 'error'); return; }
    return saveLevels([{ id: other.id, up: 0, down: 2 }, { id: compId, up: 2, down: 0 }],
      `Divisiones armadas: ${other.name} arriba, ${nameOf(compId)} abajo. Suben 2 y bajan 2.`, compId);
  }
  const last = levels.at(-1);
  if (!last.down) last.down = 2;
  levels.push({ id: compId, up: last.down, down: 0 });
  return saveLevels(levels, `${nameOf(compId)} es la ${levels.length}ª división.`, compId);
}

function swapLevels(state, a, b) {
  const levels = levelsCopy(state);
  // Se intercambian las ligas (con su edición); los cupos de subida y bajada quedan en su lugar.
  [levels[a].id, levels[b].id, levels[a].number, levels[b].number] = [levels[b].id, levels[a].id, levels[b].number, levels[a].number];
  return saveLevels(levels, `${nameOf(levels[b].id)} pasa a ser la ${b + 1}ª división.`, levels[b].id);
}

function removeLevel(state, index) {
  const levels = levelsCopy(state);
  const gone = levels.splice(index, 1)[0];
  if (levels.length < 2) return change((s) => { saveDivisions(s, []); syncPreparingSeasons(s); }, 'Divisiones desarmadas: cada liga juega por su cuenta.', gone.id);
  return saveLevels(levels, `${nameOf(gone.id)} sale de las divisiones.`, gone.id);
}

// ---------- Arrastrar (mouse y dedo) ----------
// Con mouse arrastra al moverse; con el dedo, después de mantener apretado un ratito (así se puede seguir scrolleando).
const drag = { on: false };

function resolveDrop(x, y) {
  const el = document.elementFromPoint(x, y);
  return el?.closest('[data-drop]') ?? null;
}

function makeDraggable(card, compId, onTap) {
  card.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, a, input, select')) return;
    const touch = e.pointerType !== 'mouse';
    const start = { x: e.clientX, y: e.clientY };
    let ghost = null, over = null, timer = null, armed = !touch, moved = false;
    const offset = card.getBoundingClientRect();
    const dx = start.x - offset.left, dy = start.y - offset.top;

    function begin(x, y) {
      drag.on = true; drag.compId = compId; drag.comp = app.session.state.competitions.get(compId);
      ghost = card.cloneNode(true);
      ghost.classList.add('yb-ghost');
      ghost.style.width = offset.width + 'px';
      document.body.append(ghost);
      document.body.classList.add('yb-dragging');
      document.body.dataset.dragKind = kindOf(drag.comp);
      if (divisionLevels(app.session.state).some((l) => l.id === compId)) document.body.dataset.dragLevel = '1';
      card.classList.add('is-lifted');
      place(x, y);
      if (navigator.vibrate && touch) navigator.vibrate(12);
    }
    function place(x, y) {
      ghost.style.transform = `translate(${x - dx}px, ${y - dy}px) rotate(-2deg) scale(1.04)`;
      const target = resolveDrop(x, y);
      if (target !== over) { over?.classList.remove('is-over'); over = target; over?.classList.add('is-over'); }
    }
    function move(ev) {
      const dist = Math.hypot(ev.clientX - start.x, ev.clientY - start.y);
      if (!drag.on) {
        if (!armed) { if (dist > 8) cleanup(); return; } // el dedo se movió antes: es scroll
        if (dist > 6) begin(ev.clientX, ev.clientY);
        else return;
      }
      moved = true;
      ev.preventDefault();
      place(ev.clientX, ev.clientY);
      // Cerca de los bordes, la página se mueve sola.
      const edge = 70;
      if (ev.clientY < edge) window.scrollBy(0, -12); else if (ev.clientY > innerHeight - edge) window.scrollBy(0, 12);
    }
    function blockScroll(ev) { if (drag.on) ev.preventDefault(); }
    function up(ev) {
      const target = drag.on ? resolveDrop(ev.clientX, ev.clientY) : null;
      const wasDrag = drag.on && moved;
      cleanup();
      if (wasDrag) { if (target) drop(target, compId); }
      else if (!touch || armed || Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 8) onTap();
    }
    function cleanup() {
      clearTimeout(timer);
      over?.classList.remove('is-over');
      ghost?.remove();
      card.classList.remove('is-lifted');
      document.body.classList.remove('yb-dragging');
      delete document.body.dataset.dragKind;
      delete document.body.dataset.dragLevel;
      drag.on = false;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', cleanup);
      document.removeEventListener('touchmove', blockScroll);
    }
    if (touch) timer = setTimeout(() => { armed = true; begin(start.x, start.y); }, 260);
    document.addEventListener('pointermove', move, { passive: false });
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', cleanup);
    document.addEventListener('touchmove', blockScroll, { passive: false });
  });
}

function drop(dropTarget, compId) {
  let target = dropTarget;
  const state = app.session.state, comp = state.competitions.get(compId);
  const inPyramid = divisionLevels(state).findIndex((l) => l.id === compId);
  // Una división soltada sobre otra (aunque caiga en el "½ tras el Apertura") cambia de lugar con ella.
  if (inPyramid >= 0) target = target.closest('[data-drop^="level:"]') ?? target;
  const value = target.dataset.drop;
  if (value.startsWith('level:')) {
    const index = Number(value.slice(6));
    if (inPyramid >= 0) { if (inPyramid !== index) swapLevels(state, inPyramid, index); return; }
    if (comp.kind === 'league' && !comp.recopa) { addToPyramid(state, compId); return; }
    setRule(compId, 'after:' + divisionLevels(state)[index].id);
    return;
  }
  if (value === 'pyramid') {
    if (comp.kind !== 'league' || comp.recopa) { toast('A las divisiones solo entran ligas.', 'error'); return; }
    if (inPyramid >= 0) return;
    addToPyramid(state, compId);
    return;
  }
  if (inPyramid >= 0 && value === 'manual') { toast('Sacala primero de las divisiones (✕) para jugarla a mano.', 'error'); return; }
  if (inPyramid >= 0 && value.startsWith('after:')) { toast('Las divisiones arrancan juntas con el año. Para que espere a otra, sacala primero de las divisiones (✕).', 'error'); return; }
  const current = calendarRule(state, comp);
  const same = (value === 'year' && current.start === 'year' && !current.auto) || (value === 'manual' && current.start === 'manual');
  if (!same) setRule(compId, value);
}

// ---------- Tarjetas ----------
function statusDot(state, comp, rows) {
  const row = rows.find((r) => r.comp.id === comp.id);
  if (!row) return null;
  if (row.status === 'active') {
    const cur = currentMatchday(state, row.season);
    return h('span', { class: 'yb-live' }, h('i'), cur ? `Fecha ${cur}` : 'En juego');
  }
  if (row.status === 'finished') return h('span', { class: 'yb-live is-done' }, '✓ Jugada');
  return null;
}

function waitsLine(state, rule) {
  if (rule.start !== 'after') return null;
  return h('span', { class: 'yb-waits' }, '⏳ tras ',
    rule.after.map((t, i) => [i ? (i === rule.after.length - 1 ? ' y ' : ', ') : null,
      h('b', null, compEmblem(state, state.competitions.get(t.id), 'sm'), (t.phase === 'opening' ? 'Apertura de ' : '') + nameOf(t.id))]));
}

function card(state, comp, rows, { level = null } = {}) {
  const rule = calendarRule(state, comp);
  const el = h('article', {
    class: `yb-card kind-${kindOf(comp)}${pop === comp.id ? ' is-pop' : ''}`,
    'data-drop': level != null ? `level:${level}` : `after:${comp.id}`,
    tabindex: 0, role: 'button', 'aria-label': `${comp.name}: ${ruleText(state, rule)}. Tocá para cambiar cuándo se juega.`,
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSheet(comp.id); } },
  },
  h('span', { class: 'yb-grip', 'aria-hidden': 'true' }, '⠿'),
  compEmblem(state, comp, 'sm'),
  h('span', { class: 'yb-card-text' },
    h('strong', null, comp.name),
    h('small', null, KIND_LABEL[kindOf(comp)], rule.auto && rule.start !== 'year' ? h('em', { class: 'yb-auto', title: 'Lo dedujo el juego por cómo se clasifica' }, ' · ✨ auto') : null),
    waitsLine(state, rule)),
  statusDot(state, comp, rows),
  isSplit(comp) ? h('span', { class: 'yb-pad', 'data-drop': `after:${comp.id}:opening` }, '½ tras el Apertura') : null,
  h('span', { class: 'yb-drop-hint', 'aria-hidden': 'true' }, level != null ? '⇅ cambiar de división' : '⏳ arranca cuando termine esta'));
  makeDraggable(el, comp.id, () => openSheet(comp.id));
  return el;
}

// Tocar una tarjeta: las mismas opciones que arrastrar, en una lista grande.
function openSheet(compId) {
  const state = app.session.state, comp = state.competitions.get(compId);
  const rule = calendarRule(state, comp), auto = calendarRule(state, { ...comp, calendar: undefined });
  const others = activeCompetitions(state).filter((c) => c.id !== compId);
  const inPyramid = divisionLevels(state).findIndex((l) => l.id === compId);
  let modal;
  const pick = (value) => () => { modal.close(); setRule(compId, value); };
  const isNow = (value) => (value === 'auto' ? !comp.calendar : value === 'year' ? comp.calendar?.start === 'year'
    : value === 'manual' ? rule.start === 'manual' : comp.calendar?.start === 'after' && `after:${comp.calendar.after[0]?.id}${comp.calendar.after[0]?.phase ? ':opening' : ''}` === value);
  const option = (value, emoji, title, text, extra = null) => h('button', { type: 'button', class: `yb-option${isNow(value) ? ' is-now' : ''}`, onclick: pick(value) },
    h('span', { class: 'yb-option-emoji', 'aria-hidden': 'true' }, emoji), h('span', null, h('strong', null, title), text ? h('small', null, text) : null), extra,
    isNow(value) ? h('span', { class: 'chip' }, 'Ahora') : null);
  const content = h('div', { class: 'yb-sheet' },
    h('p', { class: 'muted' }, 'Ahora: ', h('b', null, ruleText(state, rule))),
    option('year', '🏁', 'Al empezar el año', 'Arranca junto con todo lo demás.'),
    inPyramid >= 0 ? h('p', { class: 'muted small' }, '🔺 Está en las divisiones: arranca junto con las otras ligas. Para cambiarla, sacala de las divisiones (✕).') : null,
    others.length && inPyramid < 0 ? h('p', { class: 'yb-sheet-title' }, '⏳ Cuando termine…') : null,
    inPyramid >= 0 ? null : h('div', { class: 'yb-sheet-grid' }, others.flatMap((o) => {
      const loop = wouldLoop(state, compId, o.id);
      const btns = [option(`after:${o.id}`, '', o.name, loop ? 'Ya espera a esta' : null, compEmblem(state, o, 'sm'))];
      if (o.kind === 'league' && isSplit(o)) btns.push(option(`after:${o.id}:opening`, '', 'Apertura de ' + o.name, null, compEmblem(state, o, 'sm')));
      if (loop) btns.forEach((b) => { b.disabled = true; });
      return btns;
    })),
    inPyramid >= 0 ? null : option('auto', '✨', 'Que lo decida el juego', ruleText(state, auto)),
    inPyramid < 0 ? option('manual', '🪑', 'Al banco: la juego a mano', 'Queda fuera del calendario.') : null,
    comp.kind === 'league' && !comp.recopa && inPyramid < 0
      ? h('button', { type: 'button', class: 'yb-option', onclick: () => { modal.close(); addToPyramid(app.session.state, compId); } },
        h('span', { class: 'yb-option-emoji' }, '🔺'), h('span', null, h('strong', null, 'Sumar a las divisiones'), h('small', null, 'Ascensos y descensos con las otras ligas.'))) : null,
    h('a', { class: 'btn btn-small yb-sheet-link', href: `#/u/${state.meta.id}/comp/${compId}`, onclick: () => modal.close() }, 'Ver la competición ', icon('chevron', 14)));
  modal = openModal({ title: comp.name, content });
}

// ---------- Pirámide ----------
function stepper(value, label, onchange) {
  return h('span', { class: 'yb-step' },
    h('button', { type: 'button', 'aria-label': 'Menos: ' + label, disabled: value <= 0, onclick: () => onchange(value - 1) }, '−'),
    h('b', { 'aria-label': label }, value),
    h('button', { type: 'button', 'aria-label': 'Más: ' + label, onclick: () => onchange(value + 1) }, '+'));
}

function pyramid(state, rows) {
  const levels = divisionLevels(state);
  const leagues = activeCompetitions(state).filter((c) => c.kind === 'league' && !c.recopa);
  if (!levels.length) {
    if (leagues.length < 2) return null;
    return h('div', { class: 'yb-pyramid is-empty', 'data-drop': 'pyramid' },
      h('span', { class: 'yb-pyramid-emoji', 'aria-hidden': 'true' }, '🔺'),
      h('strong', null, 'Divisiones'),
      h('small', null, 'Soltá una liga acá (o tocala → «Sumar a las divisiones») para armar ascensos y descensos.'));
  }
  const items = [];
  levels.forEach((l, i) => {
    const comp = state.competitions.get(l.id);
    if (!comp) return;
    items.push(h('div', { class: 'yb-level' },
      h('span', { class: 'yb-level-num' }, `${i + 1}ª`),
      card(state, comp, rows, { level: i }),
      h('button', { type: 'button', class: 'yb-level-x', title: 'Sacar de las divisiones', 'aria-label': `Sacar ${comp.name} de las divisiones`, onclick: () => removeLevel(app.session.state, i) }, '✕')));
    if (i < levels.length - 1) {
      const below = levels[i + 1];
      const edit = (key, idx) => (v) => { const copy = levelsCopy(app.session.state); copy[idx][key] = Math.max(0, v); saveLevels(copy, null); };
      items.push(h('div', { class: 'yb-link' },
        h('span', { class: 'is-up' }, '⬆ suben', stepper(below.up, `equipos que suben a ${comp.name}`, edit('up', i + 1))),
        h('span', { class: 'is-down' }, '⬇ bajan', stepper(l.down, `equipos que bajan desde ${comp.name}`, edit('down', i)))));
    }
  });
  const free = leagues.filter((c) => !levels.some((l) => l.id === c.id));
  return h('div', { class: 'yb-pyramid' },
    h('div', { class: 'yb-pyramid-head' }, h('strong', null, '🔺 Divisiones'), h('small', null, 'Arrastrá para cambiar el orden')),
    items,
    free.length ? h('div', { class: 'yb-pyramid-add', 'data-drop': 'pyramid' }, '+ Soltá una liga para sumar la ', h('b', null, `${levels.length + 1}ª división`)) : null);
}

// ---------- Resumen en una frase ----------
function storyLine(state, columns) {
  const names = (list) => {
    const n = list.map((c) => c.name);
    return n.length > 1 ? n.slice(0, -1).join(', ') + ' y ' + n.at(-1) : n[0];
  };
  const parts = columns.filter((c) => c.length).map((col, i) =>
    i === 0 ? h('span', null, '🏁 Arrancan ', h('b', null, names(col)))
      : h('span', null, i === columns.length - 1 && i > 0 ? '🏆 al final, ' : 'después, ', h('b', null, names(col))));
  if (!parts.length) return null;
  return h('p', { class: 'yb-story' }, parts.flatMap((p, i) => (i ? [h('span', { class: 'yb-arrow', 'aria-hidden': 'true' }, ' → '), p] : [p])));
}

// ---------- Vista ----------
export function yearBuilderView() {
  const state = app.session.state, uid = state.meta.id;
  const comps = activeCompetitions(state);
  if (!comps.length) {
    return universeShell({ active: 'comps', content: h('section', { class: 'panel' }, h('h2', null, 'Todavía no hay competiciones'),
      h('p', null, 'Creá una liga o una copa y volvé para armar tu año.'), h('a', { class: 'btn btn-primary', href: `#/u/${uid}/comps` }, 'Ir a torneos')) });
  }
  const stages = calendarStages(state);
  const rows = yearStatus(state).rows;
  const pyramidIds = new Set(divisionLevels(state).map((l) => l.id));
  const max = Math.max(0, ...[...stages.values()].filter((d) => d != null));
  const columns = Array.from({ length: max + 1 }, (_, d) => comps.filter((c) => stages.get(c.id) === d));
  const bench = comps.filter((c) => stages.get(c.id) == null && !pyramidIds.has(c.id));
  const titles = (d) => (d === 0 ? ['🏁', 'Arranca el año', 'Todo lo que empieza junto'] : d === max ? ['🏆', 'Gran final', 'Lo último del año'] : ['⏩', `Después`, `Etapa ${d + 1}`]);

  const board = h('div', { class: 'yb-board', style: `--cols:${columns.length}` },
    columns.map((col, d) => {
      const [emoji, title, sub] = titles(d);
      const loose = col.filter((c) => !pyramidIds.has(c.id));
      return [d ? h('div', { class: 'yb-flow', 'aria-hidden': 'true' }, h('span', null, '→')) : null,
        h('section', { class: `yb-col${d === 0 ? ' is-start' : ''}${d === max && d ? ' is-final' : ''}`, 'data-drop': d === 0 ? 'year' : null, 'aria-label': title },
          h('header', { class: 'yb-col-head' }, h('span', { class: 'yb-col-emoji', 'aria-hidden': 'true' }, emoji), h('span', null, h('strong', null, title), h('small', null, sub))),
          d === 0 ? pyramid(state, rows) : null,
          loose.map((c) => card(state, c, rows)),
          d === 0 ? h('div', { class: 'yb-col-drop' }, 'Soltá acá para que arranque con el año') : null)];
    }),
    max === 0 ? [h('div', { class: 'yb-flow', 'aria-hidden': 'true' }, h('span', null, '→')),
      h('section', { class: 'yb-col is-ghost' }, h('header', { class: 'yb-col-head' }, h('span', { class: 'yb-col-emoji' }, '⏩'), h('span', null, h('strong', null, 'Después'), h('small', null, 'Todavía vacío'))),
        h('p', { class: 'yb-ghost-tip' }, 'Arrastrá una copa ', h('b', null, 'sobre'), ' otra competición y aparece acá: arranca cuando esa termina.'))] : null);

  const benchBox = h('section', { class: `yb-bench${bench.length ? '' : ' is-empty'}`, 'data-drop': 'manual' },
    h('header', { class: 'yb-col-head' }, h('span', { class: 'yb-col-emoji', 'aria-hidden': 'true' }, '🪑'),
      h('span', null, h('strong', null, 'Banco'), h('small', null, 'Fuera del calendario: las arrancás a mano'))),
    h('div', { class: 'yb-bench-cards' }, bench.length ? bench.map((c) => card(state, c, rows)) : h('small', { class: 'muted' }, 'Soltá acá lo que quieras jugar cuando vos digas.')));

  const canUndo = (undoStacks.get(uid)?.length ?? 0) > 0;
  const view = universeShell({
    active: 'comps',
    content: [
      h('div', { class: 'page-head yb-head' },
        h('div', null, h('a', { class: 'text-link', href: `#/u/${uid}/comps` }, '‹ Torneos'), h('p', { class: 'kicker' }, 'Calendario'), h('h1', null, 'Armá tu año')),
        h('div', { class: 'actions actions-wrap' },
          h('button', { class: 'btn btn-small', type: 'button', disabled: !canUndo, onclick: undo }, '↶ Deshacer'),
          h('a', { class: 'btn btn-primary', href: `#/u/${uid}/comps` }, icon('check', 18), 'Listo'))),
      h('ol', { class: 'yb-howto' },
        h('li', null, h('span', null, '✋'), h('span', null, h('b', null, 'Arrastrá'), ' una competición ', h('b', null, 'sobre otra'), ': arranca cuando esa termina. ', h('small', { class: 'yb-touch-tip' }, 'En el celu, mantenela apretada un segundo.'))),
        h('li', null, h('span', null, '🏁'), h('span', null, 'Soltala en ', h('b', null, 'Arranca el año'), ' para que empiece con todo.')),
        h('li', null, h('span', null, '👆'), h('span', null, '¿Sin arrastrar? ', h('b', null, 'Tocala'), ' y elegí.'))),
      storyLine(state, columns),
      h('div', { class: 'yb-scroller' }, board),
      benchBox,
    ],
  });
  pop = null;
  return view;
}
