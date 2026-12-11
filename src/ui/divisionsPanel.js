import { h, toast, replace } from './dom.js';
import { app } from './app-context.js';
import { guard } from './actions.js';
import { crest } from './components.js';
import { icon } from './icons.js';
import { divisionLevels, divisionPreview, saveDivisions, selectionIssues } from '../core/divisions.js';
import { confirmDivisions, syncPreparingSeasons, startSeason } from '../core/seasons.js';
import { seasonsOf, activeCompetitions, currentMatchday, seasonMatches } from '../core/compQueries.js';
import { importanceOf } from '../core/importance.js';

// Panel "Próxima temporada": muestra la pirámide de ligas, quién sube y quién baja,
// y deja confirmar todo con un solo botón que siempre queda a mano.
export function divisionsPanel(session, { adjustOnly = false } = {}) {
  const state = session.state;
  // Orden sugerido: primero las más importantes y, a igual importancia, las más antiguas.
  const leagues = activeCompetitions(state).filter(c => c.kind === 'league')
    .sort((a, b) => importanceOf(state, b).level - importanceOf(state, a).level || (a.createdSeq ?? 0) - (b.createdSeq ?? 0));
  if (leagues.length < 2 && !divisionLevels(state).length) return null;
  const root = h('section', { class: 'panel season-hub', id: 'divisiones' });
  const btn = (label, onclick, cls = 'btn btn-small') => h('button', { type: 'button', class: cls, onclick }, label);
  const teamName = id => state.teams.get(id)?.name ?? 'Equipo eliminado';
  const head = (kicker, title, ...extra) => h('div', { class: 'hub-head' },
    h('div', null, h('p', { class: 'kicker' }, kicker), h('h2', null, title)), ...extra);

  // ---------- Pirámide sin armar ----------
  function emptyView() {
    replace(root, head('Ascensos y descensos', 'Pirámide de ligas'),
      h('p', { class: 'muted' }, 'Uní tus ligas en divisiones y al terminar cada temporada te armamos la siguiente: los mejores suben, los últimos bajan.'),
      h('div', { class: 'actions' }, btn('Armar pirámide', editLevels, 'btn btn-primary')));
  }

  // ---------- Editor de la pirámide ----------
  function editLevels() {
    const levels = divisionLevels(state).map(l => ({ ...l }));
    if (!levels.length) levels.push(...leagues.slice(0, 2).map((l, i) => ({ id: l.id, up: i ? 2 : 0, down: i ? 0 : 2 })));
    const errorBox = h('div', { 'aria-live': 'polite' });
    function stepper(value, label, onchange) {
      const input = h('input', { type: 'number', min: 0, step: 1, value, inputmode: 'numeric', 'aria-label': label,
        oninput: e => onchange(e.target.valueAsNumber) });
      const bump = by => () => { const v = Math.max(0, (Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : 0) + by); input.value = v; onchange(v); };
      return h('span', { class: 'stepper' }, btn('−', bump(-1), 'step-btn'), input, btn('+', bump(1), 'step-btn'));
    }
    function draw() {
      const list = h('ol', { class: 'pyramid-edit' });
      levels.forEach((l, i) => {
        const editions = seasonsOf(state, l.id);
        const lastPlayed = editions.filter(s => s.status !== 'setup').at(-1);
        const choices = editions.filter(s => s.number >= (lastPlayed?.number ?? 1));
        const swap = by => () => {
          const a = levels[i], b = levels[i + by];
          [a.id, b.id, a.number, b.number] = [b.id, a.id, b.number, a.number];
          draw();
        };
        list.append(h('li', { class: 'pyramid-level' },
          h('span', { class: 'level-num' }, i + 1),
          h('div', { class: 'level-main' },
            h('select', { 'aria-label': 'Liga de la división ' + (i + 1), onchange: e => { l.id = e.target.value; l.number = undefined; draw(); } },
              leagues.map(c => h('option', { value: c.id, selected: c.id === l.id, disabled: c.id !== l.id && levels.some(o => o.id === c.id) }, c.name))),
            choices.length > 1 ? h('label', { class: 'level-source' }, 'Usar la tabla de ',
              h('select', { onchange: e => { l.number = Number(e.target.value); } }, choices.map(s => h('option', { value: s.number, selected: s.number === (l.number ?? lastPlayed?.number ?? 1) },
                s.label + ' · ' + ({ active: 'en juego', setup: 'en preparación', finished: 'cerrada' }[s.status]))))) : null),
          h('span', { class: 'level-tools' },
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Subir división', disabled: !i, onclick: swap(-1) }, '▲'),
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Bajar división', disabled: i === levels.length - 1, onclick: swap(1) }, '▼'),
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Quitar división', disabled: levels.length <= 2, onclick: () => { levels.splice(i, 1); draw(); } }, '✕'))));
        if (i < levels.length - 1) {
          const below = levels[i + 1];
          list.append(h('li', { class: 'pyramid-link' },
            h('span', { class: 'link-up' }, icon('arrow', 16), 'Suben ', stepper(below.up, 'Equipos que suben a la división ' + (i + 1), v => { below.up = v; })),
            h('span', { class: 'link-down' }, icon('arrow', 16), 'Bajan ', stepper(l.down, 'Equipos que bajan a la división ' + (i + 2), v => { l.down = v; }))));
        }
      });
      const free = leagues.find(c => !levels.some(l => l.id === c.id));
      replace(root, head('Ascensos y descensos', 'Armar la pirámide'),
        h('p', { class: 'muted small' }, 'La división 1 es la de más arriba. Entre cada par de divisiones elegís cuántos suben y cuántos bajan.'),
        list,
        free ? btn('+ Agregar división', () => { const last = levels.at(-1); if (!last.down) last.down = 2; levels.push({ id: free.id, up: last.down, down: 0 }); draw(); }) : null,
        errorBox,
        h('div', { class: 'hub-bar' },
          btn('Cancelar', () => render()),
          btn('Guardar pirámide', async () => {
            const ok = await guard(() => session.run(s => { saveDivisions(s, levels); syncPreparingSeasons(s); }), 'Pirámide guardada');
            if (ok) render();
          }, 'btn btn-primary')));
    }
    draw();
  }

  // ---------- Temporadas en juego o ya preparadas ----------
  function waitingView(rows) {
    const status = r => {
      const s = r.source;
      if (!s) return ['Sin temporada', 'is-idle'];
      if (s.status === 'finished') return ['Terminada', 'is-done'];
      if (s.status === 'setup') return ['Lista para arrancar', 'is-ready'];
      const matches = seasonMatches(state, s.id);
      const total = Math.max(0, ...matches.map(m => m.matchday ?? 0));
      const day = currentMatchday(state, s);
      return [day ? 'Fecha ' + day + ' de ' + total : 'En juego', 'is-live'];
    };
    const allReady = rows.every(r => r.source?.status === 'setup');
    const list = h('ol', { class: 'pyramid-view' }, rows.map((r, i) => {
      const [text, cls] = status(r);
      return h('li', null, h('span', { class: 'level-num' }, i + 1),
        h('a', { class: 'level-name', href: r.source ? '#/u/' + state.meta.id + '/season/' + r.source.id : '#/u/' + state.meta.id + '/comp/' + r.id }, r.name),
        h('span', { class: 'level-state ' + cls }, text));
    }));
    const startAll = async () => {
      const failures = [];
      for (const r of rows) {
        if (r.source?.status !== 'setup') continue;
        try { await session.run(s => startSeason(s, r.source.id)); } catch (e) { failures.push(r.name + ': ' + e.message); }
      }
      if (failures.length) toast(failures.join(' · '), 'error');
      await app.refresh();
    };
    replace(root, 
      head('Próxima temporada', allReady ? 'Todo listo para arrancar' : 'Temporada en juego', btn('Editar pirámide', editLevels)),
      h('p', { class: 'muted small' }, allReady
        ? 'Los participantes ya están confirmados. Podés revisar cada liga o arrancarlas todas juntas.'
        : 'Cuando terminen todas las divisiones vas a ver acá quién sube y quién baja.'),
      list,
      allReady ? h('div', { class: 'hub-bar' }, btn('Arrancar todas las divisiones', startAll, 'btn btn-primary')) : null);
  }

  // ---------- Fin de temporada: resumen + confirmar ----------
  function readyView(preview) {
    const { rows, errors } = preview;
    const fresh = () => rows.map(r => [...r.ids]);
    const initial = rows.map(r => [...(r.draft?.divisionReasons ? r.draft.participantIds : r.ids)]);
    const selections = initial.map(ids => [...ids]);
    let editing = false;
    const teams = [...state.teams.values()].filter(t => !t.archived).sort((a, b) => a.name.localeCompare(b.name, 'es'));
    const where = id => rows.findIndex((_, j) => selections[j].includes(id));
    const moveTo = (id, target) => {
      selections.forEach(list => { const pos = list.indexOf(id); if (pos !== -1) list.splice(pos, 1); });
      if (target >= 0) selections[target].push(id);
      draw();
    };
    const changed = () => selections.some((ids, i) => ids.length !== initial[i].length || ids.some(id => !initial[i].includes(id)));

    function teamChip(id, tag, cls) {
      return h('li', { class: 'move-chip ' + cls }, crest(state, state.teams.get(id), 'sm'),
        h('span', null, h('strong', null, teamName(id)), tag ? h('small', null, tag) : null));
    }
    function movesOf(i) {
      const row = rows[i], prev = new Set(row.source.participantIds), ids = selections[i];
      const arrivals = ids.filter(id => !prev.has(id)).map(id => {
        const from = rows.findIndex(r => r.source.participantIds.includes(id));
        return [id, from >= 0 ? (from < i ? 'Baja de ' : 'Sube de ') + rows[from].name : 'Agregado a mano'];
      });
      const exits = [...prev].filter(id => !ids.includes(id) && state.teams.has(id) && !state.teams.get(id).archived).map(id => {
        const to = where(id);
        return [id, to >= 0 ? (to < i ? 'Sube a ' : 'Baja a ') + rows[to].name : 'Queda afuera'];
      });
      return { arrivals, exits };
    }
    function summaryCard(i) {
      const row = rows[i], { arrivals, exits } = movesOf(i);
      const kind = tag => tag.startsWith('Sube') ? 'is-up' : tag.startsWith('Baja') ? 'is-down' : 'is-manual';
      return h('article', { class: 'div-card' },
        h('header', null, h('span', { class: 'level-num' }, i + 1), h('strong', null, row.name), h('small', null, selections[i].length + ' equipos')),
        arrivals.length || exits.length
          ? h('div', { class: 'div-moves' },
            arrivals.length ? h('div', null, h('p', { class: 'moves-title in' }, 'Llegan'), h('ul', { class: 'move-list' }, arrivals.map(([id, tag]) => teamChip(id, tag, kind(tag))))) : null,
            exits.length ? h('div', null, h('p', { class: 'moves-title out' }, 'Se van'), h('ul', { class: 'move-list' }, exits.map(([id, tag]) => teamChip(id, tag, kind(tag))))) : null)
          : h('p', { class: 'muted small' }, 'Sin cambios: juegan los mismos equipos.'));
    }
    function rosterEditor(i) {
      const row = rows[i], ids = selections[i];
      const prev = new Set(row.source.participantIds);
      const sorted = [...ids].sort((a, b) => teamName(a).localeCompare(teamName(b), 'es'));
      const changes = ids.filter(id => !prev.has(id)).length + [...prev].filter(id => !ids.includes(id)).length;
      const free = teams.filter(t => where(t.id) < 0);
      const box = h('details', { class: 'roster-box', open: openBoxes.has(i) },
        h('summary', null, h('strong', null, row.name), h('small', null, ids.length + ' equipos' + (changes ? ' · ' + changes + ' cambios' : ''))),
        h('ul', { class: 'roster-list' }, sorted.map(id => h('li', null, crest(state, state.teams.get(id), 'sm'),
          h('span', { class: 'roster-name' }, h('strong', null, teamName(id)), h('small', null, row.reasons[id] ?? 'Agregado a mano')),
          h('select', { 'aria-label': 'Mover ' + teamName(id), onchange: e => moveTo(id, Number(e.target.value)) },
            rows.map((r, j) => h('option', { value: j, selected: j === i }, (j === i ? '' : '→ ') + r.name)),
            h('option', { value: -1 }, '✕ Sacar de la pirámide'))))),
        h('select', { class: 'roster-add', 'aria-label': 'Agregar equipo a ' + row.name, disabled: !free.length,
          onchange: e => { if (e.target.value) moveTo(e.target.value, i); } },
          h('option', { value: '' }, free.length ? '+ Agregar un equipo libre…' : 'No hay equipos libres para agregar'),
          free.map(t => h('option', { value: t.id }, t.name))));
      return box;
    }
    const openBoxes = new Set();
    function draw() {
      // Las divisiones que estaban abiertas siguen abiertas después de mover un equipo.
      const boxes = root.querySelectorAll('.roster-box');
      if (boxes.length) { openBoxes.clear(); boxes.forEach((b, i) => b.open && openBoxes.add(i)); }
      const issues = [...errors, ...selectionIssues(state, rows, selections)];
      const confirm = btn('Confirmar próxima temporada', async () => {
        const ok = await guard(() => session.run(s => confirmDivisions(s, selections, rows.map(r => r.source.id))), 'Próxima temporada armada');
        if (ok) await app.refresh();
      }, 'btn btn-primary hub-confirm');
      confirm.disabled = issues.length > 0;
      const label = rows[0].source?.label ?? 'la temporada';
      replace(root, 
        head('Próxima temporada', 'Terminó ' + label, adjustOnly ? h('a', { class: 'btn btn-small', href: '#/u/' + state.meta.id + '/year' }, '🗓️ Armar el año') : btn('Editar pirámide', editLevels)),
        h('p', { class: 'muted small' }, editing
          ? 'Abrí una división para mover equipos. El resumen de arriba se actualiza solo.'
          : 'Así quedan las divisiones según las tablas finales. Si está bien, confirmá y listo.'),
        h('div', { class: 'div-cards' }, rows.map((_, i) => summaryCard(i))),
        editing ? h('div', { class: 'roster-editor' },
          h('h3', null, 'Ajustar equipos'),
          rows.map((_, i) => rosterEditor(i)),
          h('div', { class: 'actions actions-wrap' },
            changed() ? btn('Deshacer cambios', () => { initial.forEach((ids, i) => selections[i] = [...ids]); draw(); }) : null,
            rows.some(r => r.draft?.divisionReasons) ? btn('Volver a las tablas finales', () => { fresh().forEach((ids, i) => selections[i] = ids); draw(); }) : null)) : null,
        h('div', { class: 'hub-bar' },
          issues.length ? h('div', { class: 'hub-issues', role: 'status' }, issues.map(msg => h('p', null, msg))) : null,
          btn(editing ? 'Listo' : 'Ajustar equipos', () => { editing = !editing; draw(); }),
          confirm));
    }
    draw();
  }

  function render() {
    const preview = divisionPreview(state);
    if (!preview.rows.length) emptyView();
    else if (preview.pending.length) waitingView(preview.rows);
    else readyView(preview);
  }
  if (adjustOnly) {
    const preview = divisionPreview(state);
    if (!preview.rows.length || preview.pending.length) return null;
  }
  render();
  if (location.hash.endsWith('/comps/divisiones')) requestAnimationFrame(() => root.scrollIntoView({ block: 'start' }));
  return root;
}
