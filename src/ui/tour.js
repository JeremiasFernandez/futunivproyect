// Recorrido de bienvenida: se ofrece al terminar de armar un universo y enseña lo mínimo,
// jugar una fecha. Torneos → una competición → Fixture → Simular. Lo demás se descubre jugando.
// Es interactivo: oscurece la pantalla, deja tocar solo lo que pide el paso y siempre se puede saltar.
// En «Clubes con planteles» arranca antes con misiones (crear los clubes y sus planteles) y, al cumplirlas, sigue igual.
import { h, toast } from './dom.js';
import { activeTeams, completeness } from '../core/selectors.js';
import { sfx } from './sound.js';
import { app } from './app-context.js';
import { openSeasonOf, seasonMatches } from '../core/compQueries.js';
import { calendarRule, startNewYear, startTriggered, yearStatus } from '../core/calendar.js';
import { createSeason, setSeasonParticipants, startSeason } from '../core/seasons.js';

const SEEN_KEY = 'futuniv-tour-v1';
const STEPS = ['comps', 'comp', 'fixture', 'sim'];
const TEXT = {
  comps: ['Tocá «Torneos».', 'Ahí están todas las ligas y copas de tu universo.'],
  comp: ['Elegí una competición.', 'La que quieras: te llevamos a su temporada.'],
  fixture: ['Tocá «Fixture».', 'Son los partidos de cada fecha.'],
  sim: ['Simulá la fecha.', 'Con «Simular fecha» se juegan todos los partidos; con «Simular partido», uno solo.'],
};

let tour = null;

const seen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; } };
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* sin almacenamiento: se vuelve a ofrecer */ } };

function route() {
  const p = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
  return p[0] === 'u' ? { uid: p[1], section: p[2] || 'teams', id: p[3], tab: p[4] } : null;
}

// Pregunta al terminar de armar el universo. La primera vez, la opción marcada es «Sí»; después, «No».
// clubs: el universo todavía no tiene clubes; primero vienen las misiones de armarlos.
export function offerTour({ clubs = false } = {}) {
  if (tour || document.querySelector('.tour-offer')) return;
  const first = !seen();
  markSeen();
  const previous = document.activeElement;
  const close = (start) => {
    document.removeEventListener('keydown', onKey, true);
    box.classList.add('is-leaving');
    setTimeout(() => box.remove(), 180);
    if (start && clubs) startMissions();
    else if (start) startTour();
    else if (previous?.isConnected) previous.focus();
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(false); } };
  const yes = h('button', { class: `btn ${first ? 'btn-primary' : ''}`, type: 'button', onclick: () => close(true) }, 'Sí, mostrame');
  const no = h('button', { class: `btn ${first ? '' : 'btn-primary'}`, type: 'button', onclick: () => close(false) }, 'No, gracias');
  const box = h('div', { class: 'tour-offer', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tour-offer-title' },
    h('div', { class: 'tour-offer-card' },
      h('p', { class: 'tour-kicker' }, 'Bienvenido a Futuniv'),
      h('h2', { id: 'tour-offer-title' }, '¿De qué se trata?'),
      h('p', null, 'En Futuniv simulás un mundo de fútbol y seguís las historias de sus clubes, jugadores y técnicos: fichajes, rachas, campeonatos y dramas.'),
      h('p', { class: 'tour-question' }, clubs
        ? '¿Querés que te guiemos? Primero armás tus clubes y después jugás tu primera fecha.'
        : '¿Querés que te mostremos cómo se juega una fecha? Son cuatro toques.'),
      h('div', { class: 'tour-actions' }, no, yes)));
  document.body.append(box);
  document.addEventListener('keydown', onKey, true);
  (first ? yes : no).focus();
}

export function startTour() {
  const r = route();
  if (!r || !app.session) return;
  stopTour();
  const dim = h('div', { class: 'tour-dim', 'aria-hidden': 'true' });
  const counter = h('span', { class: 'tour-count' });
  const title = h('strong', { class: 'tour-title' });
  const text = h('p', { class: 'tour-text' });
  const bubble = h('div', { class: 'tour-bubble', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'tour-bubble-top' }, counter, h('button', { class: 'tour-skip', type: 'button', onclick: () => stopTour() }, 'Saltar recorrido')),
    title, text);
  tour = { uid: r.uid, step: 'comps', dim, bubble, title, text, counter, busy: false, played: null, seasonId: null, quietSince: 0, scrolled: null, frame: 0, sig: '' };
  document.body.append(dim, bubble);
  document.addEventListener('click', blockClicks, true);
  window.addEventListener('hashchange', onRoute);
  setStep(stepForRoute() ?? 'comps');
  loop();
}

export function stopTour() {
  if (!tour) return;
  cancelAnimationFrame(tour.frame);
  document.removeEventListener('click', blockClicks, true);
  window.removeEventListener('hashchange', onRoute);
  tour.dim.remove();
  tour.bubble.remove();
  tour = null;
}

function setStep(step) {
  if (!tour) return;
  tour.step = step;
  tour.scrolled = null;
  tour.quietSince = 0;
  if (step === 'sim') {
    tour.seasonId = route()?.id ?? null;
    tour.played = playedIn(tour.seasonId);
  }
  if (step === 'watch' || step === 'end') return paint();
  const [t, x] = TEXT[step];
  tour.title.textContent = t;
  tour.text.textContent = x;
  tour.counter.textContent = `${STEPS.indexOf(step) + 1} de ${STEPS.length}`;
  paint();
}

const playedIn = (seasonId) => {
  const state = app.session?.state;
  return state && seasonId ? seasonMatches(state, seasonId).filter((m) => m.result).length : 0;
};

// El paso sale de la pantalla en la que estás: si volvés atrás, el recorrido vuelve con vos.
function stepForRoute() {
  const r = route();
  if (!r || r.uid !== tour.uid || !app.session) return null;
  if (r.section === 'comps') return 'comp';
  if (r.section === 'season') {
    const season = app.session.state.seasons.get(r.id);
    if (season?.status !== 'active') return 'comps';
    return r.tab === 'fixture' ? 'sim' : 'fixture';
  }
  return 'comps';
}

function onRoute() {
  if (!tour || tour.busy) return;
  const r = route();
  if (!r || r.uid !== tour.uid) return stopTour();
  if (tour.step === 'watch' || tour.step === 'end') return;
  const next = stepForRoute();
  if (next && next !== tour.step) setStep(next);
}

// ---------- Lo que se puede tocar en cada paso ----------
// En celular el body tiene zoom (0.88): lo que se mide viene en píxeles de pantalla y lo que se dibuja adentro del body va dividido.
const zoom = () => parseFloat(getComputedStyle(document.body).zoom) || 1;
const visible = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };

function targets() {
  const uid = tour.uid;
  if (tour.step === 'comps') return [...document.querySelectorAll(`a[href="#/u/${uid}/comps"]`)].filter(visible).slice(0, 1);
  if (tour.step === 'comp') return [...document.querySelectorAll('.comp-card')].filter((el) => visible(el) && playable(el.getAttribute('href')?.split('/').pop()));
  if (tour.step === 'fixture') return [...document.querySelectorAll('.tabs a[href$="/fixture"]')].filter(visible);
  if (tour.step === 'sim') return [...document.querySelectorAll('.fixture-actions .btn-primary, .match-controls .btn-primary')].filter((el) => visible(el) && !el.disabled);
  return [];
}

// Competiciones que se pueden jugar ya: las que esperan a otra (la Supercopa, la Recopa) quedan afuera.
function playable(compId) {
  const state = app.session?.state;
  const comp = compId && state?.competitions.get(compId);
  if (!comp || comp.archived) return false;
  const open = openSeasonOf(state, comp.id);
  if (open?.status === 'active') return true;
  return calendarRule(state, comp).start !== 'after';
}

function blockClicks(e) {
  if (!tour) return;
  const el = e.target;
  if (tour.bubble.contains(el) || el.closest?.('.tour-end, .toast')) return;
  if (tour.step === 'watch') {
    if (el.closest?.('.broadcast')) return;
  } else if (!tour.busy) {
    const hit = targets().find((t) => t.contains(el));
    if (hit && !el.closest('.comp-move')) {
      if (tour.step === 'comp') { e.preventDefault(); e.stopPropagation(); goToCompetition(hit.getAttribute('href').split('/').pop()); return; }
      if (tour.step === 'sim') setStep('watch');
      return;
    }
  }
  e.preventDefault();
  e.stopPropagation();
}

// «Te llevamos directo»: arranca el año (o la temporada) si hace falta y abre la temporada en juego.
async function goToCompetition(compId) {
  tour.busy = true;
  tour.title.textContent = 'Preparando la temporada…';
  tour.text.textContent = '';
  paint();
  const session = app.session;
  const active = () => { const s = openSeasonOf(session.state, compId); return s?.status === 'active' ? s : null; };
  // La primera temporada de una competición nueva no trae equipos (se eligen a mano al prepararla):
  // el recorrido anota a todos los clubes, como hace «Entre amigos».
  const fill = (s, season) => {
    if (season?.status !== 'setup' || season.participantIds.length) return;
    setSeasonParticipants(s, season.id, activeTeams(s).map((t) => t.id));
    delete season.calendarBlocked;
    s.put('seasons', season);
  };
  try {
    if (!active() && yearStatus(session.state).fresh && calendarRule(session.state, session.state.competitions.get(compId)).start !== 'manual') {
      await session.run((s) => {
        startNewYear(s);
        for (const c of s.competitions.values()) if (!c.archived) fill(s, openSeasonOf(s, c.id));
        startTriggered(s);
      });
    }
    if (!active()) {
      await session.run((s) => {
        const open = openSeasonOf(s, compId) ?? createSeason(s, compId);
        fill(s, open);
        if (open.status === 'setup') startSeason(s, open.id);
      });
    }
  } catch (error) {
    toast(error.message || 'No se pudo arrancar esa competición.', 'error');
  }
  const season = active();
  if (!tour) return;
  tour.busy = false;
  if (!season) {
    toast('Esa competición todavía no puede arrancar. Probá con otra.', 'info');
    setStep('comp');
    app.refresh();
    return;
  }
  setStep('fixture');
  app.go(`#/u/${tour.uid}/season/${season.id}`);
}

// ---------- Dibujo ----------
function loop() {
  if (!tour) return;
  tour.frame = requestAnimationFrame(loop);
  if (tour.step === 'watch') return checkWatch();
  paint();
}

// Termina cuando ya se jugó y la transmisión se cerró (en «Continuar» o al volver al fixture).
function checkWatch() {
  if (tour.dim.classList.contains('is-on')) paint();
  const live = !!document.querySelector('.broadcast');
  const played = playedIn(tour.seasonId) > tour.played;
  // Si el toque no llegó a simular nada (sin transmisión ni partidos nuevos), se vuelve a pedir.
  if (!live && !played) {
    if (!tour.quietSince) tour.quietSince = performance.now();
    else if (performance.now() - tour.quietSince > 1500) setStep(stepForRoute() ?? 'comps');
    return;
  }
  if (live || !played) { tour.quietSince = 0; return; }
  if (!tour.quietSince) tour.quietSince = performance.now();
  else if (performance.now() - tour.quietSince > 500) finish();
}

function paint() {
  if (!tour) return;
  const { dim, bubble, step } = tour;
  if (step === 'watch') {
    dim.classList.remove('is-on');
    bubble.hidden = true;
    return;
  }
  const list = tour.busy ? [] : targets();
  if (list[0] && tour.scrolled !== list[0]) {
    tour.scrolled = list[0];
    const b = list[0].getBoundingClientRect();
    if (b.top < 70 || b.bottom > innerHeight - 80) list[0].scrollIntoView({ block: 'center', behavior: 'instant' });
  }
  const pad = 6;
  const rects = list.map((el) => el.getBoundingClientRect()).map((b) => ({ x: b.left - pad, y: b.top - pad, w: b.width + pad * 2, h: b.height + pad * 2 }));
  const sig = `${step}|${tour.busy}|${innerWidth}x${innerHeight}|` + rects.map((r) => `${r.x|0},${r.y|0},${r.w|0},${r.h|0}`).join(';');
  if (sig === tour.sig) return;
  tour.sig = sig;
  const z = zoom();
  const scaled = rects.map((r) => ({ x: r.x / z, y: r.y / z, w: r.w / z, h: r.h / z }));
  const holes = scaled.map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="10" fill="black"/>`).join('');
  const rings = scaled.map((r) => `<rect class="tour-ring" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="10"/>`).join('');
  dim.innerHTML = `<svg width="100%" height="100%"><defs><mask id="tour-mask"><rect width="100%" height="100%" fill="white"/>${holes}</mask></defs>`
    + `<rect width="100%" height="100%" fill="rgba(3,6,18,.72)" mask="url(#tour-mask)"/>${rings}</svg>`;
  dim.classList.add('is-on');
  bubble.hidden = false;
  placeBubble(rects[0], rects.length > 1);
}

// La burbuja va debajo del objetivo; si no entra, arriba; sin objetivo, al centro de la pantalla.
// Con varios objetivos (las competiciones, los partidos) va abajo de todo, para no tapar ninguno fijo.
function placeBubble(r, docked = false) {
  const { bubble } = tour;
  const w = Math.min(340, innerWidth - 24);
  const z = zoom();
  bubble.style.width = `${w / z}px`;
  const bh = (bubble.offsetHeight || 120) * z;
  let left, top;
  if (!r) { left = (innerWidth - w) / 2; top = (innerHeight - bh) / 2; }
  else if (docked) {
    const nav = [...document.querySelectorAll('.bottom-nav, .mobile-nav, nav')].map((el) => el.getBoundingClientRect()).find((b) => b.height && b.bottom >= innerHeight - 2 && b.top > innerHeight / 2);
    left = (innerWidth - w) / 2;
    top = (nav ? nav.top : innerHeight) - bh - 12;
  }
  else {
    left = Math.min(innerWidth - w - 12, Math.max(12, r.x + r.w / 2 - w / 2));
    top = r.y + r.h + 12;
    if (top + bh > innerHeight - 12) top = r.y - bh - 12;
    if (top < 12) top = Math.min(innerHeight - bh - 12, r.y + r.h + 12);
  }
  bubble.style.left = `${Math.round(left / z)}px`;
  bubble.style.top = `${Math.round(Math.max(12, top) / z)}px`;
}

function finish() {
  const keep = tour;
  stopTour();
  if (!keep) return;
  const done = h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { card.classList.add('is-leaving'); setTimeout(() => card.remove(), 180); } }, 'A jugar');
  const card = h('div', { class: 'tour-offer tour-end', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tour-end-title' },
    h('div', { class: 'tour-offer-card' },
      h('h2', { id: 'tour-end-title' }, '¡Listo, se jugó!'),
      h('p', null, 'Lo demás es tuyo: tocá cualquier club, jugador o partido para ver su historia.'),
      h('div', { class: 'tour-actions' }, done)));
  document.body.append(card);
  done.focus();
}

// ---------- Misiones (modo «Clubes con planteles») ----------
// Un cuadrito fijo que no frena nada: se tilda solo a medida que armás los clubes. Sobrevive a recargar la página.
const MISSIONS_KEY = 'futuniv-missions-v1';
let missions = null;

const storedMissions = () => { try { return localStorage.getItem(MISSIONS_KEY); } catch { return null; } };
const storeMissions = (uid) => { try { if (uid) localStorage.setItem(MISSIONS_KEY, uid); else localStorage.removeItem(MISSIONS_KEY); } catch { /* sin almacenamiento */ } };

export function startMissions() {
  const r = route();
  if (!r) return;
  storeMissions(r.uid);
  watchMissions();
}

function stopMissions() {
  storeMissions(null);
  if (!missions) return;
  clearInterval(missions.timer);
  missions.panel.remove();
  missions = null;
}

function missionState(state) {
  const teams = activeTeams(state);
  const ready = teams.filter((t) => completeness(state, t.id).complete).length;
  return [
    { text: 'Creá 2 clubes o más', note: `${Math.min(teams.length, 2)} de 2`, done: teams.length >= 2 },
    { text: 'Ponele a cada club un arquero y otro jugador en otra posición', note: teams.length ? `${ready} de ${teams.length} clubes listos` : 'Primero creá los clubes', done: teams.length >= 2 && ready === teams.length },
  ];
}

function watchMissions() {
  if (missions) return;
  const list = h('ul', { class: 'tour-missions-list' });
  const title = h('strong', { class: 'tour-missions-title' }, 'Misiones');
  const panel = h('aside', { class: 'tour-missions', 'aria-live': 'polite', hidden: true },
    h('div', { class: 'tour-missions-top' }, title, h('button', { class: 'tour-skip', type: 'button', onclick: stopMissions }, 'Saltar')),
    list);
  document.body.append(panel);
  missions = { panel, list, title, sig: '', doneAt: 0, timer: setInterval(tickMissions, 600) };
  tickMissions();
}

function tickMissions() {
  if (!missions) return;
  const r = route();
  const uid = storedMissions();
  if (!uid) return stopMissions();
  const here = r && r.uid === uid && app.session?.state.meta.id === uid && r.section !== 'start';
  missions.panel.hidden = !here || !!tour;
  if (!here) return;
  const items = missionState(app.session.state);
  const all = items.every((m) => m.done);
  const sig = items.map((m) => `${m.done}|${m.note}`).join(';');
  if (sig !== missions.sig) {
    const before = missions.sig ? missions.sig.split(';').map((x) => x.startsWith('true')) : [];
    missions.sig = sig;
    missions.list.replaceChildren(...items.map((m, i) => h('li', { class: `tour-mission${m.done ? ' is-done' : ''}${m.done && before[i] === false ? ' just-done' : ''}` },
      h('span', { class: 'tour-check', 'aria-hidden': 'true' }, m.done ? '✓' : ''),
      h('span', null, h('span', { class: 'tour-mission-text' }, m.text), h('small', null, m.done ? '¡Hecho!' : m.note)))));
    const ticked = items.some((m, i) => m.done && before[i] === false);
    if (ticked) sfx.play(all ? 'achievement' : 'confirm');
    missions.title.textContent = all ? '¡Misiones cumplidas!' : 'Misiones';
    missions.panel.classList.toggle('is-complete', all);
  }
  if (!all) { missions.doneAt = 0; return; }
  // Cumplidas: se ven los dos tildes un momento y sigue la parte de los campeonatos (cuando no hay una ventana abierta).
  if (!missions.doneAt) missions.doneAt = performance.now();
  if (performance.now() - missions.doneAt < 1800 || document.querySelector('.modal-backdrop, .celebrate')) return;
  stopMissions();
  toast('¡Clubes listos! Ahora, a jugar tu primera fecha.', 'ok');
  startTour();
}

if (typeof window !== 'undefined' && storedMissions()) setTimeout(watchMissions, 0);
