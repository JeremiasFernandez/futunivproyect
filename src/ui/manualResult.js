import { h, formModal } from './dom.js';
import { app } from './app-context.js';
import { crest } from './components.js';
import { simulateMatch, manualNeedsPens, availablePlayers, MAX_MANUAL_GOALS } from '../core/simulation.js';

// Cargar un resultado a mano (opción "Cargar resultados a mano" de Configuración).
// El partido se juega igual que uno simulado, pero termina como lo cargó el usuario.
const MAX_SCORER_PICKS = 12; // más goles que esto se reparten solos

const number = (label, value = 0) => h('input', { type: 'number', class: 'mr-num', min: 0, max: MAX_MANUAL_GOALS, step: 1, value, inputmode: 'numeric', 'aria-label': label });
const read = (input) => (input.value.trim() === '' ? NaN : Number(input.value));

function playersOf(state, team) {
  try { return availablePlayers(state, team.id); } catch { return []; }
}

export async function openManualResult(matchId, { onDone } = {}) {
  const session = app.session, state = session.state, match = state.matches.get(matchId);
  const teams = [match.homeId, match.awayId].map((id) => state.teams.get(id));
  const goals = teams.map((t) => number(`Goles de ${t.name}`));
  const pens = teams.map((t) => number(`Penales de ${t.name}`, ''));
  const pensBox = h('fieldset', { class: 'mr-pens', hidden: true },
    h('legend', null, 'Penales'),
    h('p', { class: 'field-hint' }, 'Quedó empatado y el cruce se define por penales. ¿Cómo salieron?'),
    h('div', { class: 'mr-score' }, h('span', null, teams[0].name), pens[0], h('b', null, '–'), pens[1], h('span', null, teams[1].name)));
  const scorerCols = teams.map(() => h('div', { class: 'mr-scorers-col' }));
  const scorersBox = h('fieldset', { class: 'mr-scorers', hidden: true },
    h('legend', null, 'Goleadores (opcional)'),
    h('p', { class: 'field-hint' }, 'Si dejás «Al azar», el juego elige quién hizo el gol.'),
    h('div', { class: 'mr-scorers-grid' }, scorerCols));

  function syncScorers() {
    let any = false;
    teams.forEach((team, i) => {
      const col = scorerCols[i];
      const kept = [...col.querySelectorAll('select')].map((s) => s.value);
      const count = Math.min(MAX_SCORER_PICKS, Math.max(0, read(goals[i]) || 0));
      const roster = team.soloPlayerId ? [] : playersOf(state, team);
      col.replaceChildren(h('strong', null, team.name));
      if (!count) return;
      if (!roster.length) { col.append(h('small', { class: 'muted' }, 'Los goles son de ' + team.name + '.')); return; }
      any = true;
      for (let k = 0; k < count; k++) {
        col.append(h('select', { 'aria-label': `Gol ${k + 1} de ${team.name}` },
          h('option', { value: '' }, `Gol ${k + 1} · al azar`),
          roster.map((p) => h('option', { value: p.id, selected: kept[k] === p.id }, p.name))));
      }
    });
    scorersBox.hidden = !any;
  }
  function sync() {
    const [a, b] = goals.map(read);
    pensBox.hidden = !(Number.isInteger(a) && Number.isInteger(b) && manualNeedsPens(state, matchId, a, b));
    syncScorers();
  }
  goals.forEach((input) => input.addEventListener('input', sync));
  sync();

  const body = h('div', { class: 'manual-result' },
    h('p', { class: 'field-hint' }, 'El partido se juega igual que uno simulado (tarjetas, notas, figura), pero termina como lo cargues.'),
    h('div', { class: 'mr-score mr-main' },
      h('span', { class: 'mr-team' }, crest(state, teams[0], 'md'), h('b', null, teams[0].name)),
      goals[0], h('b', { class: 'mr-dash' }, '–'), goals[1],
      h('span', { class: 'mr-team mr-away' }, h('b', null, teams[1].name), crest(state, teams[1], 'md'))),
    pensBox, scorersBox);

  const done = await formModal({
    title: 'Cargar resultado', wide: true,
    body,
    submitLabel: 'Guardar resultado',
    onSubmit: async () => {
      const [home, away] = goals.map(read);
      if (![home, away].every((n) => Number.isInteger(n) && n >= 0 && n <= MAX_MANUAL_GOALS)) throw new Error(`Poné los goles de cada equipo (de 0 a ${MAX_MANUAL_GOALS}).`);
      const forced = { home, away, scorers: { home: [], away: [] } };
      scorerCols.forEach((col, i) => { forced.scorers[i ? 'away' : 'home'] = [...col.querySelectorAll('select')].map((s) => s.value || null); });
      if (!pensBox.hidden) {
        const [ph, pa] = pens.map(read);
        if (!Number.isInteger(ph) || !Number.isInteger(pa)) throw new Error('Cargá cómo salieron los penales.');
        if (ph === pa) throw new Error('En los penales tiene que haber un ganador.');
        forced.pens = { home: ph, away: pa };
      }
      await session.run((s) => simulateMatch(s, matchId, { forced }));
      return true;
    },
  });
  if (done) await onDone?.();
}
