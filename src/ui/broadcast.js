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
import { sfx, ambience } from './sound.js';
import { playbackSteps, EVENT_TEXT } from './matchPlayback.js';
import { dramaTimeline, matchHighlights } from './matchDrama.js';
import { clubColor, separate, cssColor } from './clubColor.js';
import { isFinal } from '../core/matchQuality.js';
import { suspendBulletins } from './pressDesk.js';

// ---------- Transmisión ----------
// El partido ya está jugado cuando empieza la transmisión: acá solo se cuenta, con el ritmo de siempre
// (unos 5 segundos un partido, 3 cada partido de una fecha). matchDrama dice qué tan caliente está y qué
// momento mostrar; acá se dibuja: tablero con los colores de los clubes, línea de tiempo, el último evento,
// el gol que toma el tablero, las franjas de los momentos y el clima (frío, normal, caliente, fuego).

const busy = new WeakSet();
const BATCH_INTRO_MS = 500;
const RESULT_REVEAL_MS = 300;
const RESULT_HOLD_MS = 1000;
const BEFORE_NEXT_MATCH_MS = 500;
const BIG_EXTRA_MS = 1000; // un partido con un momento grande puede durar hasta un segundo más
const FINAL_SLOWDOWN = 1.75; // las finales se viven más lento: de 3–6 s pasan a unos 5–10 s

function wait(ms, signal, frame = () => {}) {
  if (!(ms > 0) || signal.aborted) return Promise.resolve(); // nunca una espera negativa: el reloj no vuelve atrás
  return new Promise((resolve) => {
    let id;
    let start;
    // Red de seguridad: si la pestaña queda en segundo plano (sin cuadros), la espera igual termina.
    const guard = setTimeout(() => { frame(1); stop(); }, ms + 400);
    function stop() {
      clearTimeout(guard);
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

// Íconos de los eventos: pelota, tarjetas, penal fallado.
function eventIcon(step) {
  if (step.goal) return h('span', { class: 'bc-ico is-goal', 'aria-hidden': 'true' }, '⚽');
  if (step.type === 'yellow') return h('span', { class: 'bc-ico is-card is-yellow', 'aria-hidden': 'true' });
  if (step.type === 'red' || step.type === 'secondYellow') return h('span', { class: 'bc-ico is-card is-red', 'aria-hidden': 'true' });
  if (step.type === 'shootoutGoal') return h('span', { class: 'bc-ico is-kick is-in', 'aria-hidden': 'true' }, '●');
  if (step.type === 'shootoutMiss' || step.type === 'penaltyMiss') return h('span', { class: 'bc-ico is-kick is-out', 'aria-hidden': 'true' }, '✕');
  return null;
}

const random = (a, b) => a + Math.random() * (b - a);

// Partículas: un DIV por pedazo, con su recorrido en variables CSS. Se borran solas.
function burst(fx, { x, y, count, spread = 150, colors, kind = 'bit', life = 1100 }) {
  const bits = [];
  for (let i = 0; i < count; i++) {
    const angle = kind === 'spark' ? (i / count) * Math.PI * 2 : random(-Math.PI * 0.95, -Math.PI * 0.05);
    const dist = kind === 'spark' ? random(spread * 0.6, spread) : random(spread * 0.35, spread);
    bits.push(h('i', { class: 'bc-' + kind, style: `left:${x}%;top:${y}%;--x:${Math.cos(angle) * dist}px;--y:${Math.sin(angle) * dist}px;`
      + `--r:${random(-540, 540)}deg;--c:${colors[i % colors.length]};--d:${random(0, 90)}ms;--s:${random(0.7, 1.35)}` }));
  }
  fx.append(...bits);
  setTimeout(() => bits.forEach((b) => b.remove()), life + 200);
}

async function playMatch(state, match, board, signal, compact, reduced, batch, context, runs, sound) {
  const light = batch || compact; // en la fecha, solo los momentos grandes
  const sides = match.report.sides;
  const total = match.report.minutes;
  const teams = sides.map((side) => state.teams.get(side.teamId));
  // Colores de los clubes (si un escudo propio tarda en leerse, se repinta cuando está).
  const colors = teams.map((team) => clubColor(state, team, (c) => { colors[teams.indexOf(team)] = c; paint(); }));
  const paint = () => {
    board.style.setProperty('--home', cssColor(colors[0]));
    board.style.setProperty('--away', cssColor(separate(colors[0], colors[1])));
  };
  paint();

  const names = new Map();
  for (const side of sides) for (const p of side.players) names.set(p.id, p.name);
  const nums = [h('span', { class: 'bc-num' }, '0'), h('span', { class: 'bc-num' }, '0')];
  const digits = nums.map((n, i) => h('b', { class: `bc-digit is-${i ? 'away' : 'home'}` }, n));
  const clock = h('time', { class: 'bc-clock' }, '0′');
  const phase = h('span', { class: 'bc-phase' }, 'Primer tiempo');
  const kicks = [h('span', { class: 'bc-kicks is-home' }), h('span', { class: 'bc-kicks is-away' })];
  const penScore = h('b', { class: 'bc-pen-score' });
  const pen = h('div', { class: 'bc-pen', hidden: true, 'aria-label': 'Penales' }, kicks[0], penScore, kicks[1]);
  const reds = sides.map(() => h('span', { class: 'bc-reds', hidden: true }));
  const sideEls = sides.map((side, i) => h('div', { class: `bc-side is-${i ? 'away' : 'home'}` },
    h('div', { class: 'bc-crest' }, crest(state, teams[i], 'md')),
    h('strong', { class: 'bc-name' }, side.name, favoriteStar(state, side.teamId)),
    h('span', { class: 'bc-meta' },
      context?.before ? h('small', { class: 'broadcast-standing' }, context.before[i].position + '.º · ' + context.before[i].points + ' pts') : null,
      unbeatenBadge(runs?.[i]), reds[i])));
  const fill = h('span', { class: 'bc-fill' });
  const pips = h('div', { class: 'bc-pips' });
  const track = h('div', { class: 'bc-track', role: 'progressbar', 'aria-label': 'Minutos jugados', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': 0 },
    h('span', { class: 'bc-half', style: `left:${(45 / total) * 100}%` }), fill, pips);
  const ticker = h('div', { class: 'bc-ticker', role: 'status' },
    h('div', { class: 'bc-event is-kickoff' }, h('span', { class: 'bc-ico is-whistle', 'aria-hidden': 'true' }, '◉'), h('b', null, '¡Arranca el partido!')));
  const feed = h('ol', { class: 'bc-feed', 'aria-label': 'Últimos acontecimientos' });
  const story = h('p', { class: 'broadcast-context', hidden: !context?.preview }, context?.preview);
  const momentText = h('span', { class: 'bc-moment-text' });
  const moment = h('div', { class: 'bc-moment', 'aria-hidden': 'true' }, momentText);
  const goalWord = h('b', { class: 'bc-goal-word' }, '¡GOL!');
  const goalWho = h('span', { class: 'bc-goal-who' });
  const goal = h('div', { class: 'bc-goal', 'aria-hidden': 'true' }, goalWord, goalWho);
  const fx = h('div', { class: 'bc-fx', 'aria-hidden': 'true' });
  const embers = h('div', { class: 'bc-embers', 'aria-hidden': 'true' },
    Array.from({ length: 14 }, (_, i) => h('i', { style: `left:${4 + i * 7}%;--d:${(i * 371) % 1600}ms;--t:${1400 + (i * 263) % 1200}ms` })));
  board.className = 'broadcast-board bc-stage';
  board.dataset.climate = 'normal';
  board.classList.toggle('is-reduced', reduced);
  board.classList.toggle('is-light', light);
  // El marcador queda siempre arriba de todo: los efectos van detrás (el color del gol) o en la zona de abajo
  // (el ¡GOL! y las franjas de los momentos, sobre la línea de tiempo y el último evento).
  const glow = h('div', { class: 'bc-glow', 'aria-hidden': 'true' });
  const lower = h('div', { class: 'bc-lower' }, ...[track, ticker, story, compact ? null : feed, goal, moment].filter(Boolean));
  board.replaceChildren(
    h('div', { class: 'bc-sky', 'aria-hidden': 'true' }, h('i', { class: 'bc-beam is-left' }), h('i', { class: 'bc-beam is-right' }), h('i', { class: 'bc-turf' })),
    h('div', { class: 'bc-heat', 'aria-hidden': 'true' }),
    embers, glow, fx,
    h('div', { class: 'bc-top' }, derbyBadge(state, match)),
    h('div', { class: 'bc-score' }, sideEls[0],
      h('div', { class: 'bc-center' }, h('div', { class: 'bc-digits' }, digits[0], h('i', { class: 'bc-sep' }, ':'), digits[1]),
        h('div', { class: 'bc-time' }, clock, phase), pen),
      sideEls[1]),
    lower);

  // Solo se toca el DOM cuando cambia el minuto; la barra se mueve con transform (sin recalcular la página).
  let shown = -1;
  const setMinute = (minute) => {
    minute = Math.min(total, Math.max(0, minute));
    if (minute === shown) return;
    shown = minute;
    clock.textContent = `${minute}′`;
    fill.style.transform = `scaleX(${minute / total})`;
    track.setAttribute('aria-valuenow', minute);
    if (minute > 45 && phase.textContent === 'Descanso') phase.textContent = 'Segundo tiempo';
  };
  const setTicker = (cls, ...content) => {
    const card = h('div', { class: `bc-event ${cls}` }, ...content);
    ticker.replaceChildren(card);
  };
  const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
  let momentTimer = null;
  const showMoment = (m) => {
    moment.className = `bc-moment is-${m.kind}${m.big ? ' is-big' : ''}`;
    momentText.textContent = m.text;
    momentText.dataset.text = m.text;
    momentText.style.setProperty('--len', Math.max(8, m.text.length));
    restart(moment, 'is-on');
    clearTimeout(momentTimer);
    momentTimer = setTimeout(() => moment.classList.remove('is-on'), m.big ? 1250 : 900);
    momentFx(m);
  };
  // Lo que acompaña a un momento: fuegos artificiales en los festejos grandes, destello en los golpes.
  const momentFx = (m) => {
    if (reduced) return;
    if (['lluvia', 'locura', 'historico', 'epica', 'penalesGana'].includes(m.kind)) {
      const palette = m.kind === 'epica' || m.kind === 'penalesGana' ? ['#ffe08a', '#fff6d6', '#ffc23d'] : ['#ffcf4a', '#ff6a3d', '#8ef0ff', '#ff5d8f', '#fff'];
      for (let k = 0; k < 3; k++) setTimeout(() => burst(fx, { x: random(18, 82), y: random(55, 80), count: 10, spread: random(60, 110), colors: palette, kind: 'spark', life: 900 }), k * 170);
    }
    if (m.kind === 'horaGana' || m.kind === 'horaEmpata' || m.kind === 'batacazo') restart(board, 'is-flash');
  };
  const scoreDigit = (side, value) => {
    const old = nums[side];
    const next = h('span', { class: 'bc-num is-in' }, String(value));
    old.classList.add('is-out');
    digits[side].append(next);
    nums[side] = next;
    setTimeout(() => old.remove(), 450);
    restart(digits[side], 'is-scoring');
  };
  const goalBurst = (step, entry) => {
    const side = step.side;
    // Si el gol trae un momento (remontada, sobre la hora, lluvia de goles…), el gol lo grita él mismo.
    const m = shows(entry.moment) ? entry.moment : null;
    const word = m ? m.text : step.type === 'penaltyGoal' ? '¡GOL DE PENAL!' : '¡GOL!';
    goal.className = `bc-goal is-${side ? 'away' : 'home'}${entry.climate === 'fuego' ? ' is-fire' : ''}${m ? ` is-m is-m-${m.kind}${m.big ? ' is-big' : ''}` : ''}`;
    goalWord.textContent = word;
    goalWord.style.setProperty('--len', Math.max(5, word.length));
    goalWho.textContent = `${names.get(step.playerId) ?? ''} · ${step.minute}′${step.type === 'penaltyGoal' && m ? ' · de penal' : ''}`;
    clearTimeout(momentTimer);
    moment.classList.remove('is-on'); // un gol nunca se pisa con la franja anterior
    restart(goal, 'is-on');
    glow.className = `bc-glow is-${side ? 'away' : 'home'}${m ? ` is-m-${m.kind}` : ''}`;
    restart(glow, 'is-on');
    if (m) momentFx(m);
    if (reduced) return;
    const hot = entry.climate === 'fuego' ? 2 : entry.climate === 'caliente' ? 1.5 : 1;
    burst(fx, { x: side ? 76 : 24, y: 62, count: Math.min(26, Math.round((light ? 10 : 16) * hot)), spread: 110 + 30 * hot,
      colors: [`var(--${side ? 'away' : 'home'})`, '#ffffff', '#ffd75e'] });
    if (entry.climate === 'caliente' || entry.climate === 'fuego') restart(board, 'is-shake');
  };

  let minute = 0;
  let inShootout = false;
  let lastEvent = null;
  const timeline = dramaTimeline(match, playbackSteps(match, compact), {
    eloGap: (sides[0]?.eloBefore ?? 0) - (sides[1]?.eloBefore ?? 0), derby: !!match.report.rivalry?.type,
  });
  const shows = (m) => m && (!light || m.big);
  const final = isFinal(state.seasons.get(match.seasonId), match);
  const slow = final ? FINAL_SLOWDOWN : 1;
  const rate = (compact ? 9 : reduced ? 24 : 38) * slow;
  function pauseFor(entry) {
    const step = entry.step;
    if (step.drama) return light ? 0 : 320;
    const kind = effect(step);
    let pause = step.phase === 'Final' ? 410 : step.goal ? (compact ? 340 : reduced ? 280 : 570) : compact ? 85 : 170;
    if (batch) {
      if (step.goal) pause = 680;
      else if (kind === 'stadiumRed') pause = 350;
      else if (kind === 'stadiumKick') pause = 240;
      else if (kind === 'stadiumWhistle') pause = 330;
      else if (kind === 'stadiumYellow') pause = 160;
    }
    if (shows(entry.moment) && entry.moment.big) pause += step.phase === 'Final' ? 700 : 420;
    return pause * slow;
  }
  // Mismo tiempo de siempre; si el partido tiene un momento grande, hasta un segundo más para lucirlo.
  const epic = timeline.some((x) => shows(x.moment) && x.moment.big);
  const budget = ((batch ? 3100 : 4900) + (epic ? BIG_EXTRA_MS : 0)) * slow;
  const deadline = performance.now() + budget;
  const scale = Math.min(1, budget / (total * rate + timeline.reduce((sum, x) => sum + pauseFor(x), 0)));

  for (const entry of timeline) {
    const step = entry.step;
    const ahead = Math.max(0, step.minute - minute);
    await wait(Math.min(ahead * rate * scale, Math.max(0, deadline - performance.now())), signal,
      (p) => setMinute(Math.floor(minute + ahead * p)));
    if (signal.aborted) return;
    minute = Math.max(minute, step.minute);
    setMinute(minute);
    // Clima
    board.dataset.climate = entry.climate;
    board.classList.toggle('is-tense', entry.tension);
    board.classList.toggle('is-boring', entry.boring);
    entry.reds.forEach((n, i) => { reds[i].hidden = !n; reds[i].replaceChildren(...Array.from({ length: Math.min(n, 3) }, () => h('i', { class: 'bc-ico is-card is-red' }))); });
    if (sound) ambience.set(entry.heat);

    if (step.drama) {
      if (!light) setTicker(`is-${step.drama}`, h('span', { class: 'bc-ico', 'aria-hidden': 'true' }, step.drama === 'aburrido' ? '💤' : '💓'), h('b', null, entry.moment.text));
    } else if (step.phase) {
      if (step.phase === 'Final') {
        story.textContent = context?.effect || '';
        story.hidden = !story.textContent;
        const [hs, as] = step.scores;
        board.classList.add('is-final');
        sideEls[0].classList.toggle('is-winner', hs > as || (hs === as && step.penalties[0] > step.penalties[1]));
        sideEls[1].classList.toggle('is-winner', as > hs || (hs === as && step.penalties[1] > step.penalties[0]));
        sideEls.forEach((el) => el.classList.toggle('is-loser', !el.classList.contains('is-winner') && sideEls.some((x) => x.classList.contains('is-winner'))));
      }
      phase.textContent = step.phase === 'Entretiempo' ? 'Descanso' : step.phase === 'Final' ? 'Final' : step.phase;
      if (step.phase === 'Tanda de penales') inShootout = true;
      setTicker(`is-phase${step.phase === 'Final' ? ' is-final' : ''}`, h('span', { class: 'bc-ico is-whistle', 'aria-hidden': 'true' }, '◉'),
        h('b', null, step.phase === 'Final' ? '¡Final del partido!' : step.phase === 'Entretiempo' ? 'Entretiempo' : step.phase));
      if (lastEvent) {
        feed.prepend(lastEvent);
        if (feed.children.length > 4) feed.lastElementChild.remove();
        lastEvent = null;
      }
    } else {
      phase.textContent = inShootout ? 'Penales' : minute > 90 ? 'Prórroga' : minute > 45 ? 'Segundo tiempo' : 'Primer tiempo';
      const who = names.get(step.playerId) ?? '';
      const hat = entry.extra.some((x) => x.kind === 'hattrick') || entry.moment?.kind === 'hattrick';
      const when = step.kick ? `Tiro ${step.kick}` : `${minute}′`;
      setTicker(`is-${step.side ? 'away' : 'home'}${step.goal ? ' is-goal' : ''} is-${step.type}`, eventIcon(step),
        h('span', { class: 'bc-when' }, when),
        h('span', { class: 'bc-what' }, h('b', null, who, hat ? ' 🎩' : ''), h('small', null, EVENT_TEXT[step.type] + ' · ' + sides[step.side].name)));
      if (!step.kick) {
        pips.append(h('i', { class: `bc-pip is-${step.side ? 'away' : 'home'} is-${step.goal ? 'goal' : step.type === 'yellow' ? 'yellow' : 'red'}`,
          style: `left:${Math.min(100, (minute / total) * 100)}%`, title: `${minute}′ ${EVENT_TEXT[step.type]} · ${who}` }));
      }
      if (!compact) {
        if (lastEvent) feed.prepend(lastEvent);
        if (feed.children.length > 4) feed.lastElementChild.remove();
        lastEvent = h('li', { class: `is-${step.side ? 'away' : 'home'}${step.goal ? ' is-goal' : ''}` }, eventIcon(step), h('span', null, `${when} ${who}`), h('small', null, sides[step.side].name));
      }
    }
    if (step.goal) {
      scoreDigit(step.side, step.scores[step.side]);
      goalBurst(step, entry);
      if (sound) ambience.surge(entry.heat, entry.moment?.big ? 1.6 : 1);
    }
    // Goleada: el que pierde por 3 o más se apaga.
    const [hs, as] = step.scores ?? [0, 0];
    sideEls[0].classList.toggle('is-crushed', as - hs >= 3);
    sideEls[1].classList.toggle('is-crushed', hs - as >= 3);
    if (inShootout) {
      pen.hidden = false;
      penScore.textContent = step.penalties.join(' – ');
      if (step.kick) kicks[step.side].append(h('i', { class: step.type === 'shootoutGoal' ? 'is-in' : 'is-out' }));
    }
    if (shows(entry.moment) && !step.goal) showMoment(entry.moment);
    playSounds(entry, light);
    await wait(Math.min(pauseFor(entry) * scale, Math.max(0, deadline - performance.now())), signal);
  }
}

function playSounds(entry, light) {
  const { step, moment } = entry;
  if (step.drama === 'aburrido') { if (!light) { sfx.play('stadiumCrickets'); sfx.play('stadiumYawn'); } return; }
  if (step.drama === 'tension') { if (!light) sfx.play('stadiumHeart'); return; }
  if (step.goal) sfx.play('stadiumGoal', { pitch: entry.pitch ?? 0, heat: entry.heat });
  else if (step.phase === 'Final') {
    const kind = moment?.kind;
    sfx.play(kind === 'batacazo' ? 'stadiumUpset' : kind === 'olvido' ? 'stadiumFinalCold' : 'stadiumFinal');
  } else {
    const kind = effect(step);
    if (kind) sfx.play(kind);
  }
  if (moment?.big && step.phase !== 'Final' && (!light || step.goal)) sfx.play('stadiumBig', { pitch: entry.pitch ?? 0 });
  if (entry.tension && !light && !step.goal && !step.phase) sfx.play('stadiumHeart');
}

// Lo destacado de la fecha: un chip por partido (el mejor momento de cada uno), los 4 más jugosos.
function fechaHighlights(state, played) {
  const rows = played.filter((m) => m.result && m.report).map((match) => {
    const sides = match.report.sides;
    const tag = matchHighlights(match, playbackSteps(match), {
      eloGap: (sides[0]?.eloBefore ?? 0) - (sides[1]?.eloBefore ?? 0), derby: !!match.report.rivalry?.type,
    })[0];
    return tag && { match, tag };
  }).filter(Boolean).sort((a, b) => b.tag.score - a.tag.score).slice(0, 4);
  if (!rows.length) return null;
  const name = (id) => state.teams.get(id)?.name ?? '?';
  return h('div', { class: 'bc-highlights', 'aria-label': 'Lo destacado de la fecha' }, rows.map(({ match, tag }, i) =>
    h('a', { class: `bc-chip is-${tag.kind}`, style: `--i:${i}`, href: `#/u/${state.meta.id}/match/${match.id}` },
      h('span', { class: 'bc-chip-icon', 'aria-hidden': 'true' }, tag.icon),
      h('span', { class: 'bc-chip-text' }, h('b', null, tag.label), h('small', null, `${name(match.homeId)} ${match.result.home}-${match.result.away} ${name(match.awayId)}`)))));
}

function resultLine(state, match, runs, animate = true) {
  const { result } = match;
  const team = (id) => state.teams.get(id);
  const won = result ? (result.home > result.away || (result.pens && result.pens.home > result.pens.away) ? 0
    : result.away > result.home || (result.pens && result.pens.away > result.pens.home) ? 1 : null) : null;
  const cls = (i) => won == null ? '' : won === i ? ' is-winner' : ' is-loser';
  return h('li', { class: `broadcast-result${animate ? ' is-revealing' : ''}`, dataset: { match: match.id } },
    h('span', { class: 'bc-res-team is-home' + cls(0) }, h('span', { class: 'bc-res-name' }, derbyBadge(state, match), team(match.homeId).name, favoriteStar(state, match.homeId), unbeatenBadge(runs?.[0], 5)), crest(state, team(match.homeId), 'sm')),
    h('strong', { class: 'bc-res-score' }, result ? `${result.home} – ${result.away}` : 'Por jugar',
      result?.pens ? h('small', null, `Penales ${result.pens.home}–${result.pens.away}`) : null),
    h('span', { class: 'bc-res-team is-away' + cls(1) }, crest(state, team(match.awayId), 'sm'), h('span', { class: 'bc-res-name' }, team(match.awayId).name, favoriteStar(state, match.awayId), unbeatenBadge(runs?.[1], 5))),
    result ? h('span', { class: 'bc-res-quality' }, qualityBadge(state, match)) : null);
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
  const skip = h('button', { class: 'btn btn-small bc-skip', type: 'button', onclick: cancel }, 'Ver resultado ahora', icon('arrow', 14));
  const progress = h('p', { class: 'broadcast-count bc-count', role: 'status' }, 'Preparando la transmisión…');
  const dots = h('ol', { class: 'bc-dots', 'aria-hidden': 'true' });
  const board = h('div', { class: 'broadcast-board bc-stage' });
  const results = h('ol', { class: 'broadcast-results', 'aria-label': 'Resultados revelados' });
  const panel = h('section', { class: 'broadcast', 'aria-label': title },
    h('div', { class: 'bc-head' },
      h('div', { class: 'bc-title' }, h('span', { class: 'bc-live' }, h('i', { 'aria-hidden': 'true' }), 'En vivo'), h('h2', null, title)), skip),
    h('div', { class: 'bc-status' }, progress, dots), board, compact ? results : null);
  host.replaceChildren(panel);
  const mode = motion();
  // El partido que pusiste a jugar siempre a la vista (respeta el margen del encabezado fijo).
  // Se revisa al arrancar y al empezar cada partido: si el tablero no se ve entero, la pantalla va hasta él.
  const keepInView = () => {
    const r = board.getBoundingClientRect();
    const out = r.height ? r.top < 64 || r.bottom > innerHeight : panel.getBoundingClientRect().top > innerHeight * 0.35;
    if (out) panel.scrollIntoView({ block: 'start', behavior: mode === 'full' ? 'smooth' : 'instant' });
  };
  requestAnimationFrame(keepInView);
  const canShow = () => host.isConnected && session === app.session && hash === location.hash;
  const observer = new MutationObserver(() => { if (!canShow()) cancel(); });
  observer.observe(document.getElementById('root'), { childList: true });
  let played;
  let finished = false;
  let sound = false;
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
      if (compact) skip.firstChild.textContent = played.length > 1 ? 'Ver todos los resultados' : 'Ver resultado ahora';
      if (played.length > 1) dots.replaceChildren(...played.map(() => h('li')));
      sound = sfx.enabled;
      if (sound) ambience.start(30);
      for (const [index, match] of played.entries()) {
        if (signal.aborted) break;
        progress.textContent = played.length > 1 ? `Partido ${index + 1} de ${played.length}` : 'Transmisión del partido';
        [...dots.children].forEach((d, i) => { d.className = i < index ? 'is-done' : i === index ? 'is-live' : ''; });
        if (index === 0) requestAnimationFrame(keepInView); else keepInView();
        await playMatch(state, match, board, signal, compact, mode === 'reduced', batch, dateContext?.cards.get(match.id), runs.get(match.id), sound);
        if (signal.aborted) break;
        if (compact) results.append(resultLine(state, match, runs.get(match.id)));
        if (batch) {
          await wait((mode === 'reduced' ? 0 : RESULT_REVEAL_MS) + RESULT_HOLD_MS, signal);
          if (index < played.length - 1) await wait(BEFORE_NEXT_MATCH_MS, signal);
        }
      }
    }
    if (sound) ambience.stop();
    if (!canShow()) return;
    if (mode === 'off') sfx.play('stadiumFinal');
    if (batch) {
      const existing = new Map([...results.children].map((row) => [row.dataset.match, row]));
      for (const row of existing.values()) row.classList.remove('is-revealing');
      results.replaceChildren(...summaryMatches(state).map((match) => existing.get(match.id) ?? resultLine(state, match, runs.get(match.id), false)));
      board.replaceChildren();
      board.className = 'broadcast-board bc-stage';
      progress.textContent = 'Resultados finales';
      dots.replaceChildren();
      panel.querySelector('.bc-live').classList.add('is-over');
      panel.querySelector('.bc-live').lastChild.textContent = 'Final';
      skip.hidden = true;
      const chips = fechaHighlights(state, played);
      // Sin bajar hasta el fondo: los botones quedan arriba de los resultados y se repiten abajo.
      const finish = async (opts) => { for (const b of panel.querySelectorAll('.broadcast-complete button')) b.disabled = true; await onFinish(played, opts); };
      const more = hasNext ? hasNext(state) : false;
      const bar = () => h('div', { class: 'broadcast-complete' },
        more && h('button', { class: 'btn btn-primary', type: 'button', onclick: () => finish({ next: true }) }, icon('play', 18), 'Simular la siguiente'),
        h('button', { class: more ? 'btn' : 'btn btn-primary', type: 'button', onclick: () => finish({}) }, 'Continuar'));
      const next = bar();
      panel.querySelector('.bc-status').after(...[chips, next].filter(Boolean));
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
    if (sound) ambience.stop();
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

// Solo para revisar el diseño en el navegador: transmite partidos ya jugados sin tocar nada del universo.
export async function previewBroadcast({ host, state, matches, compact = false, batch = false }) {
  const controller = new AbortController();
  const board = h('div', { class: 'broadcast-board bc-stage' });
  host.replaceChildren(h('section', { class: 'broadcast' }, h('div', { class: 'bc-head' }, h('div', { class: 'bc-title' }, h('span', { class: 'bc-live' }, h('i'), 'En vivo'), h('h2', null, 'Vista previa'))), board));
  const sound = sfx.enabled;
  if (sound) ambience.start(30);
  for (const match of matches) await playMatch(state, match, board, controller.signal, compact, motion() === 'reduced', batch, null, null, sound);
  if (sound) ambience.stop();
  return controller;
}
