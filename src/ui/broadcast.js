import { icon } from './icons.js';
import { preMatchUnbeatenRuns } from '../core/compQueries.js';
import { leagueDateContext } from '../core/leagueDateContext.js';
import { standingsTable } from './compParts.js';
import { derbyBadge } from './derbies.js';
import { app } from './app-context.js';
import { h, toast } from './dom.js';
import { crest } from './components.js';
import { qualityBadge } from './qualityParts.js';
import { motion } from './settings.js';
import { sfx } from './sound.js';
import { playbackSteps, EVENT_TEXT } from './matchPlayback.js';
import { suspendBulletins } from './pressDesk.js';

const busy = new WeakSet();
const BATCH_INTRO_MS = 500;
const RESULT_REVEAL_MS = 300;
const RESULT_HOLD_MS = 1000;
const BEFORE_NEXT_MATCH_MS = 500;

function wait(ms, signal, frame = () => {}) {
  if (!ms || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let id;
    let start;
    function stop() {
      cancelAnimationFrame(id);
      signal.removeEventListener('abort', stop);
      resolve();
    }
    function tick(now) {
      start ??= now;
      const progress = Math.min(1, (now - start) / ms);
      frame(progress);
      if (progress === 1) stop();
      else id = requestAnimationFrame(tick);
    }
    signal.addEventListener('abort', stop, { once: true });
    id = requestAnimationFrame(tick);
  });
}

function effect(step) {
  if (step.goal) return 'stadiumGoal';
  if (step.type === 'yellow') return 'stadiumYellow';
  if (step.type === 'red' || step.type === 'secondYellow') return 'stadiumRed';
  if (step.kick || step.type === 'penaltyMiss') return 'stadiumKick';
  return step.phase === 'Final' ? 'stadiumFinal' : step.phase ? 'stadiumWhistle' : null;
}

function favoriteStar(state, id) {
  return state.teams.get(id)?.favorite
    ? h('small', {class:'broadcast-favorite', role:'img', 'aria-label':'Favorito', title:'Favorito'}, '★') : null;
}

function unbeatenBadge(count = 0, minimum = 1) {
  if (count < minimum) return null;
  const label = count === 1 ? '1 partido sin perder' : count + ' partidos sin perder';
  return h('small', { class: 'broadcast-unbeaten', role: 'img', 'aria-label': label, title: label }, '🔥 ' + count);
}

async function playMatch(state, match, board, signal, compact, reduced, batch, context, runs) {
  const scores = [h('b', { class: 'broadcast-digit' }, '0'), h('b', { class: 'broadcast-digit' }, '0')];
  const badge = h('span', { class: 'broadcast-phase' }, 'En juego');
  const clock = h('time', { class: 'broadcast-clock' }, '00′');
  const line = h('p', { class: 'broadcast-call', role: 'status' }, '¡Arranca el partido!');
  const pen = h('p', { class: 'broadcast-pen', hidden: true });
  const ticks = h('progress', { class: 'broadcast-progress', max: match.report.minutes, value: 0, 'aria-label': 'Minutos jugados' });
  const feed = h('ol', { class: 'broadcast-feed', 'aria-label': 'Últimos acontecimientos' });
  const names = new Map();
  const teams = match.report.sides.map((side, i) => {
    for (const p of side.players) names.set(p.id, p.name);
    return h('div', { class: 'broadcast-club' }, crest(state, state.teams.get(side.teamId), 'md'), h('strong', null, side.name, favoriteStar(state, side.teamId), unbeatenBadge(runs?.[i])), context?.before ? h('small', {class:'broadcast-standing'}, context.before[i].position + '.º · ' + context.before[i].points + ' pts') : null, scores[i]);
  });
  const story = h('p', {class:'broadcast-context', hidden:!context?.preview}, context?.preview);
  board.replaceChildren(h('div', { class: 'broadcast-top' }, derbyBadge(state,match),badge, clock), h('div', { class: 'broadcast-teams' }, teams),
    story, pen, ticks, line, compact ? null : feed);
  const setMinute = (minute) => {
    const display = `${String(minute).padStart(2, '0')}′`;
    if (clock.textContent !== display) clock.textContent = display;
    ticks.value = minute;
    if (minute > 45 && badge.textContent === 'Descanso') {
      badge.textContent = 'Segundo tiempo';
      line.textContent = 'Arranca el segundo tiempo';
    }
  };
  let minute = 0;
  let inShootout = false;
  let lastEvent = null;
  const steps = playbackSteps(match, compact);
  const rate = compact ? 9 : reduced ? 24 : 38;
  function pauseFor(step) {
    const sound = effect(step);
  let pause = step.phase === 'Final' ? 410 : step.goal ? (compact ? 340 : reduced ? 280 : 570) : compact ? 85 : 170;
  if (batch) {
      if (step.goal) pause = 680;
      else if (sound === 'stadiumRed') pause = 350;
      else if (sound === 'stadiumKick') pause = 240;
      else if (sound === 'stadiumWhistle') pause = 330;
      else if (sound === 'stadiumYellow') pause = 160;
    }
    return pause;
  }
  // Reserve the existing result reveal and transition inside the five-second slot.
  const budget = batch ? 3100 : 4900;
  const deadline = performance.now() + budget;
  const scale = Math.min(1, budget / (match.report.minutes * rate + steps.reduce((sum, step) => sum + pauseFor(step), 0)));
  for (const step of steps) {
    await wait(Math.min((step.minute - minute) * rate * scale, Math.max(0, deadline - performance.now())), signal,
      p => setMinute(Math.floor(minute + (step.minute - minute) * p)));
    if (signal.aborted) return;
    minute = step.minute;
    setMinute(minute);
    if (step.phase) {
      if (step.phase === 'Final') {
        story.textContent = context?.effect || '';
        story.hidden = !story.textContent;
      }
      badge.textContent = step.phase === 'Entretiempo' ? 'Descanso' : step.phase;
      line.textContent = step.phase === 'Final' ? '¡Final del partido!' : step.phase;
      if (step.phase === 'Tanda de penales') inShootout = true;
      if (lastEvent) {
        feed.prepend(lastEvent);
        if (feed.children.length > 4) feed.lastElementChild.remove();
        lastEvent = null;
      }
    } else {
      badge.textContent = inShootout ? 'Tanda de penales' : minute > 90 ? 'Prórroga' : minute > 45 ? 'Segundo tiempo' : 'Primer tiempo';
      const prefix = step.kick ? `Tiro ${step.kick}` : `${minute}′`;
      const text = `${prefix} · ${EVENT_TEXT[step.type]} · ${names.get(step.playerId)}`;
      line.textContent = text;
      if (!compact) {
        if (lastEvent) feed.prepend(lastEvent);
        if (feed.children.length > 4) feed.lastElementChild.remove();
        lastEvent = h('li', { class: step.goal ? 'broadcast-feed-goal' : '' }, text, h('small', null, match.report.sides[step.side].name));
      }
    }
    line.className = `broadcast-call${step.goal ? ' is-goal' : step.type === 'yellow' ? ' is-yellow' : effect(step) === 'stadiumRed' ? ' is-red' : ''}`;
    if (step.goal) {
      const digit = h('b', { class: 'broadcast-digit is-scoring'+(match.report.rivalry?.type?' derby-goal':'') }, step.scores[step.side]);
      scores[step.side].replaceWith(digit);
      scores[step.side] = digit;
    }
    if (inShootout) {
      pen.hidden = false;
      pen.textContent = `Penales ${step.penalties.join(' – ')}`;
    }
    const sound = effect(step);
    if (sound) sfx.play(sound);
    await wait(Math.min(pauseFor(step) * scale, Math.max(0, deadline - performance.now())), signal);
  }
}

function resultLine(state, match, runs, animate = true) {
  const { result } = match;
  const name = (id) => state.teams.get(id).name;
  return h('li', { class: `broadcast-result${animate ? ' is-revealing' : ''}`, dataset: { match: match.id } },
    h('span', null, derbyBadge(state,match),name(match.homeId), favoriteStar(state, match.homeId), unbeatenBadge(runs?.[0], 5)),
    h('strong', null, result ? `${result.home} – ${result.away}` : 'Por jugar',
      result?.pens ? h('small', null, `Penales ${result.pens.home}–${result.pens.away}`) : null,
      result ? qualityBadge(state, match) : null),
    h('span', null, name(match.awayId), favoriteStar(state, match.awayId), unbeatenBadge(runs?.[1], 5)));
}

// El dominio se confirma primero. Saltar, cambiar de pestaña o recargar jamás vuelve a jugar el partido.
export async function runBroadcast({ host, button, title, execute, compact = false, summaryMatches = null, hasNext = null, onFinish }) {
  const session = app.session;
  if (!session || busy.has(session)) return;
  busy.add(session);
  const resumeBulletins=suspendBulletins(session);
  button.disabled = true;
  const hash = location.hash;
  const controller = new AbortController();
  const { signal } = controller;
  const cancel = () => controller.abort();
  window.addEventListener('hashchange', cancel, { once: true });
  window.addEventListener('pagehide', cancel, { once: true });
  const skip = h('button', { class: 'btn btn-small', type: 'button', onclick: cancel }, 'Ver resultado ahora');
  const progress = h('p', { class: 'broadcast-count', role: 'status' }, 'Preparando la transmisión…');
  const board = h('div', { class: 'broadcast-board' });
  const results = h('ol', { class: 'broadcast-results', 'aria-label': 'Resultados revelados' });
  const panel = h('section', { class: 'broadcast', 'aria-label': title },
    h('div', { class: 'broadcast-heading' }, h('div', null, h('span', { class: 'broadcast-brand' }, 'Futuniv en vivo'), h('h2', null, title)), skip),
    progress, board, compact ? results : null);
  host.replaceChildren(panel);
  const mode = motion();
  const canShow = () => host.isConnected && session === app.session && hash === location.hash;
  const observer = new MutationObserver(() => { if (!canShow()) cancel(); });
  observer.observe(document.getElementById('root'), { childList: true });
  let played;
  let finished = false;
  try {
    const batch = !!summaryMatches;
    const intro = batch && mode !== 'off' ? wait(BATCH_INTRO_MS, signal) : null;
    if (mode !== 'off') sfx.play('stadiumWhistle');
    await session.run((state) => { played = execute(state); });
    await intro;
    if (!canShow()) return;
    const state = session.state;
    const first = played[0];
    const season = first && state.seasons.get(first.seasonId);
    const runs = preMatchUnbeatenRuns(state, first?.seasonId);
    const dateContext = first?.stage === 'league' ? leagueDateContext(state, season, first.matchday) : null;
    if (mode !== 'off') {
      if (compact) skip.textContent = 'Ver todos los resultados';
      for (const [index, match] of played.entries()) {
        if (signal.aborted) break;
        progress.textContent = compact ? `Partido ${index + 1} de ${played.length}` : 'Transmisión del partido';
        await playMatch(state, match, board, signal, compact, mode === 'reduced', batch, dateContext?.cards.get(match.id), runs.get(match.id));
        if (signal.aborted) break;
        if (compact) results.append(resultLine(state, match, runs.get(match.id)));
        if (batch) {
          await wait((mode === 'reduced' ? 0 : RESULT_REVEAL_MS) + RESULT_HOLD_MS, signal);
          if (index < played.length - 1) await wait(BEFORE_NEXT_MATCH_MS, signal);
        }
      }
    }
    if (!canShow()) return;
    if (mode === 'off') sfx.play('stadiumFinal');
    if (batch) {
      const existing = new Map([...results.children].map((row) => [row.dataset.match, row]));
      for (const row of existing.values()) row.classList.remove('is-revealing');
      results.replaceChildren(...summaryMatches(state).map((match) => existing.get(match.id) ?? resultLine(state, match, runs.get(match.id), false)));
      board.replaceChildren();
      progress.textContent = 'Resultados finales';
      skip.hidden = true;
      // Sin bajar hasta el fondo: los botones quedan arriba de los resultados y se repiten abajo.
      const finish = async (opts) => { for (const b of panel.querySelectorAll('.broadcast-complete button')) b.disabled = true; await onFinish(played, opts); };
      const more = hasNext ? hasNext(state) : false;
      const bar = () => h('div', { class: 'broadcast-complete' },
        more && h('button', { class: 'btn btn-primary', type: 'button', onclick: () => finish({ next: true }) }, icon('play', 18), 'Simular la siguiente'),
        h('button', { class: more ? 'btn' : 'btn btn-primary', type: 'button', onclick: () => finish({}) }, 'Continuar'));
      const next = bar();
      progress.after(next);
      panel.append(bar());
      if (dateContext?.rows) panel.append(h('section', {class:'broadcast-table'},
        h('h3', null, dateContext.tableTitle), dateContext.summary ? h('p', null, dateContext.summary) : null,
        standingsTable(state, dateContext.rows, {compact:true, layout:'dynamic', form:dateContext.form, previous:dateContext.previous, routes:dateContext.routes, qualify:dateContext.showZones ? season.config.qualifyCount : 0, secondary:dateContext.showZones && season.config.secondaryEnabled ? season.config.secondaryCount : 0, relegate:dateContext.showZones ? season.config.relegateCount : 0})));
      if (skip === document.activeElement) next.querySelector('button').focus();
      finished = true;
      return;
    }
    await onFinish(played);
    finished = true;
  } catch (error) {
    if (canShow()) toast(error.message || 'No se pudo guardar la simulación.', 'error');
  } finally {
    resumeBulletins();
    busy.delete(session);
    observer.disconnect();
    window.removeEventListener('hashchange', cancel);
    window.removeEventListener('pagehide', cancel);
    button.disabled = false;
    if (!finished && canShow()) {
      host.replaceChildren();
      if (played) app.refresh();
    }
  }
}
