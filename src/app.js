import { powersView } from './ui/powersParts.js';
import { startView, shouldShowIntro } from './ui/universeIntro.js';
import { templatesView } from './ui/views/templates.js';
import { app } from './ui/app-context.js';
import { h, replace, toast } from './ui/dom.js';
import { paintStatus } from './ui/shell.js';
import { applySettings } from './ui/settings.js';
import { sfx } from './ui/sound.js';
import { initTilt } from './ui/fx.js';
import { homeView } from './ui/views/home.js';
import { teamsView } from './ui/views/teams.js';
import { teamView } from './ui/views/teamProfile.js';
import { personView } from './ui/views/personProfile.js';
import { transfersView } from './ui/views/transfers.js';
import { competitionsView } from './ui/views/competitions.js';
import { yearBuilderView } from './ui/views/yearBuilder.js';
import { competitionView } from './ui/views/competition.js';
import { seasonView } from './ui/views/season.js';
import { matchView } from './ui/views/match.js';
import { pressDesk,watchBulletins } from './ui/pressDesk.js';
import { coachesView } from './ui/views/coaches.js';
import { showChampion } from './ui/champion.js';
import { freeAgentsView } from './ui/views/freeAgents.js';
import { universeStatisticsView } from './ui/views/statistics.js';
import { favoritesView } from './ui/views/favorites.js';
import { requestsView } from './ui/views/requests.js';
import { rumorsView } from './ui/views/rumors.js';
import { Library } from './storage/library.js';
import { IdbBackend } from './storage/idb.js';
import { MemoryBackend } from './storage/memory.js';
import { ICON_SRC } from './ui/brand.js';
// Ícono de la app: pestaña del navegador y pantalla de inicio.
{ for (const rel of ['icon', 'apple-touch-icon']) { const link = document.createElement('link'); link.rel = rel; link.href = ICON_SRC; document.head.append(link); } }

const root = () => document.getElementById('root');
let renderToken = 0;
let lastRouteKey = null;
let unsubscribe = null;

function parseRoute() {
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('?')[0].split('/').filter(Boolean);
  if (parts[0] === 'plantillas') return {name:'templates'};
  if (!parts.length) return { name: 'home' };
  if (parts[0] === 'u' && parts[1]) {
    const uid = parts[1];
    const section = parts[2] || 'teams';
    if (section === 'start') return { name: 'start', uid };
    if (section === 'teams') return { name: 'teams', uid };
    if (section === 'team' && parts[3]) return { name: 'team', uid, id: parts[3], tab: parts[4] };
    if (section === 'person' && parts[3]) return { name: 'person', uid, id: parts[3], tab: parts[4] };
    if (section === 'comps') return { name: 'comps', uid };
    if (section === 'year') return { name: 'year', uid };
    if (section === 'comp' && parts[3]) return { name: 'comp', uid, id: parts[3], tab: parts[4] };
    if (section === 'stats') return { name: 'stats', uid };
    if (section === 'favs') return { name: 'favs', uid };
    if (section === 'requests') return { name: 'requests', uid };
    if (section === 'rumors') return { name: 'rumors', uid };
    if (section === 'season' && parts[3]) return { name: 'season', uid, id: parts[3], tab: parts[4] };
    if (section === 'match' && parts[3]) return { name: 'match', uid, id: parts[3] };
    if (section === 'transfers') return { name: 'transfers', uid };
    if (section === 'coaches') return { name: 'coaches', uid };
    if(section==='events'||section==='news') return {name:section,uid};
    if (section === 'powers') return { name: 'powers', uid };
    if (section === 'free') return { name: 'free', uid };
  }
  return { name: 'home' };
}

let opening = null;

async function closeSession() {
  if (opening) await opening.promise.catch(() => {});
  await closeSessionNow();
}

async function closeSessionNow() {
  if (unsubscribe) unsubscribe();
  unsubscribe = null;
  if (app.session) {
    const s = app.session;
    app.session = null;
    await s.close();
  }
}

async function ensureSession(uid) {
  while (opening) {
    if (opening.uid === uid) {
      await opening.promise.catch(() => {});
      if (app.session && app.session.id === uid) return;
    } else {
      await opening.promise.catch(() => {});
    }
  }
  if (app.session && app.session.id === uid) return;
  const promise = (async () => {
    await closeSessionNow();
    app.session = await app.library.open(uid);
    const stopPress=watchBulletins(app.session);
    const stopSave = app.session.onStatus((status) => {
      const el = document.getElementById('save-status');
      if (el) paintStatus(el, status);
      if (status === 'error') toast('No se pudo guardar el último cambio. Tocá "Error al guardar" para reintentar.', 'error');
    });
    unsubscribe=()=>{stopPress();stopSave();};
  })();
  opening = { uid, promise };
  try {
    await promise;
  } finally {
    if (opening && opening.promise === promise) opening = null;
  }
}

function errorScreen(message) {
  return h('div', { class: 'app app-home' }, h('main', { class: 'main' }, h('div', { class: 'empty' }, h('h3', null, 'No se pudo abrir'), h('p', null, message), h('a', { class: 'btn btn-primary', href: '#/' }, 'Volver al inicio'))));
}

async function render() {
  const token = ++renderToken;
  const route = parseRoute();
  let node;
  try {
    if (route.name === 'home' || route.name === 'templates') {
      await closeSession();
      node = route.name === 'templates' ? await templatesView() : await homeView();
    } else {
      await ensureSession(route.uid);
      // Un universo recién creado pasa primero por la introducción, y no se puede saltear.
      const intro = shouldShowIntro(app.session.state);
      if (intro !== (route.name === 'start')) {
        const target = `#/u/${route.uid}/${intro ? 'start' : 'teams'}`;
        history.replaceState(null, '', target);
        route.name = intro ? 'start' : 'teams';
      }
      if (route.name === 'start') node = startView();
      else if (route.name === 'teams') node = teamsView();
      else if (route.name === 'team') node = teamView(route.id, route.tab);
      else if (route.name === 'person') node = personView(route.id, route.tab);
      else if (route.name === 'comps') node = competitionsView();
      else if (route.name === 'year') node = yearBuilderView();
      else if (route.name === 'comp') node = competitionView(route.id, route.tab);
      else if (route.name === 'stats') node = universeStatisticsView();
      else if (route.name === 'favs') node = favoritesView();
      else if (route.name === 'requests') node = requestsView();
      else if (route.name === 'rumors') node = rumorsView();
      else if (route.name === 'season') node = seasonView(route.id, route.tab);
      else if (route.name === 'match') node = matchView(route.id);
      else if (route.name === 'transfers') node = transfersView();
      else if (route.name === 'coaches') node = coachesView();
      else if(route.name==='events'||route.name==='news') node=pressDesk(route.name);
      else if (route.name === 'powers') node = powersView();
      else node = freeAgentsView();
    }
  } catch (err) {
    console.error(err);
    await closeSession();
    node = errorScreen(err && err.message ? err.message : 'Ocurrió un error inesperado.');
  }
  if (token !== renderToken) return;
  const key = `${route.name}:${route.uid || ''}:${route.id || ''}:${route.tab || ''}`;
  const navigated = key !== lastRouteKey;
  if (navigated && lastRouteKey !== null) {
    node.classList.add('is-entering');
    sfx.play('nav');
  }
  lastRouteKey = key;
  replace(root(), node);
  window.__tuligazaBooted = true;
  if (app.session && route.name !== 'home') await showChampion(app.session);
  if (navigated) window.scrollTo(0, 0);
  document.title = app.session && route.name !== 'home' ? `${app.session.state.meta.name} · Futuniv` : 'Futuniv';
}

// Sonidos de clic y de "pasar el cursor" para toda la interfaz.
function initSoundDelegation() {
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest && e.target.closest('button, a[href], [role=tab], summary, label.btn');
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    sfx.play('click');
  });
  let hovered = null;
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const el = e.target.closest && e.target.closest('.btn, .card, .nav-link, .pick, .token, .tab');
    if (el && el !== hovered) sfx.play('hover');
    hovered = el;
  });
}

async function main() {
  applySettings();
  initTilt();
  initSoundDelegation();
  try {
    app.backend = typeof indexedDB !== 'undefined' ? new IdbBackend() : new MemoryBackend();
    await app.backend.listLibrary(); // falla acá si IndexedDB no está disponible
  } catch (err) {
    console.error(err);
    window.__tuligazaBooted = true;
    replace(root(), h('div', { class: 'app app-home' }, h('main', { class: 'main' }, h('div', { class: 'empty' }, h('h3', null, 'Este navegador no permite guardar datos'), h('p', null, 'Futuniv necesita almacenamiento local (IndexedDB) para guardar tus universos. Probá fuera del modo privado o con otro navegador.')))));
    return;
  }
  app.library = new Library(app.backend);
  app.closeSession = closeSession;
  app.refresh = () => {
    const y = window.scrollY;
    return render().then(() => window.scrollTo(0, y));
  };
  app.go = (hash) => {
    if (location.hash === hash) render();
    else location.hash = hash;
  };
  window.addEventListener('hashchange', render);
  // El guardado va en segundo plano: al salir o esconder la pestaña se termina de guardar lo pendiente.
  const flushNow = () => { app.session?.flush().catch(() => {}); };
  window.addEventListener('pagehide', flushNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });
  window.addEventListener('beforeunload', (e) => {
    if (app.session && app.session.status !== 'saved') {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  await render();
}

main();
