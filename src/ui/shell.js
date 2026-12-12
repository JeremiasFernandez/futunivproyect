import { prestigeOf } from '../core/prestige.js';
import { LOGO_SRC } from './brand.js';
import { h, replace } from './dom.js';
import { app } from './app-context.js';
import { icon } from './icons.js';
import { openSettings } from './settings.js';
import { pendingRequests } from '../core/decisions.js';
import { pendingRenewals } from '../core/coaches.js';
import { marketPendingCount } from '../core/transferMarket.js';
import { veteransWaiting } from '../core/lives.js';
import { inboxButton } from './inbox.js';
import { infoTip } from './infoTip.js';

export const FEDERATION_TIP = 'El prestigio de tu federación. Arranca bajo y sube un poco con cada temporada que termina. Cuanto más alto, más altas son las medias de los jugadores: con 1 % el mejor tiene 76; cerca del 100 %, 93.';

// [clave, nombre, ícono, nombre corto para la barra inferior del celular]
const NAV = [
  ['teams', 'Equipos', 'teams', 'Equipos'],
  ['comps', 'Torneos', 'trophy', 'Torneos'],
  ['stats', 'Estadísticas', 'chart', 'Estadíst.'],
];

document.addEventListener('pointerdown', (event) => {
  const open = document.querySelector('.nav-transfers[open]');
  if (open && !open.contains(event.target)) open.open = false;
});

function transferNav(uid, active,press=false,requests=0) {
  // Eventos en dos grupos: lo que pasa en el universo y tus herramientas (antes estaba todo mezclado).
  const items=press?[['—','Lo que pasa'],['news','📰 Noticias'],['events','🚪 Vestuario'],['—','Tus herramientas'],['favs','⭐ Favoritos'],['powers','✨ Poderes']]:[['transfers','🔁 Transferencias'],['coaches','📋 Directores técnicos'],['requests',requests?`📨 Pedidos (${requests})`:'📨 Pedidos']];
  // Agentes libres y Rumores son pestañas dentro de Transferencias: también marcan el menú como activo.
  const inside=press?[]:['free','rumors'];
  const trigger = h('summary', { class: `nav-link${items.some(([key])=>key===active) || inside.includes(active) ? ' is-active' : ''}` },
    icon(press?'list':'transfer', 22), !press && requests ? h('span',{class:'nav-dot',title:`${requests} pedidos pendientes`}) : null, h('span', {class:'lbl-long'}, press?'Eventos':'Mercado'), h('span',{class:'lbl-short'},press?'Eventos':'Mercado'), icon('chevron', 14));
  const dropdown = h('details', { class: 'nav-transfers', onkeydown: (event) => {
    if (event.key === 'Escape' && dropdown.open) {
      dropdown.open = false;
      trigger.focus();
    }
  } }, trigger, h('div', { class: 'nav-transfers-options' },
    items.map(([key, label]) => key === '—' ? h('span', { class: 'nav-group' }, label) :
      h('a', { href: `#/u/${uid}/${key}`, 'aria-current': active === key || (key==='transfers' && inside.includes(active)) ? 'page' : null, onclick: () => {
        dropdown.open = false;
        trigger.focus();
      } }, label))));
  return dropdown;
}

const STATUS_TEXT = { saved: 'Guardado', saving: 'Guardando…', error: 'Error al guardar' };

export function paintStatus(el, status) {
  el.className = `save-status save-${status}`;
  el.textContent = STATUS_TEXT[status] || '';
  el.title = status === 'error' ? 'No se pudo guardar. Tocá para reintentar.' : '';
}

export function logo({ small = false } = {}) {
  return h('a', { class: `logo${small ? ' logo-small' : ''}`, href: '#/', 'aria-label': 'Futuniv, ir al inicio' }, h('img', { class: 'logo-img', src: LOGO_SRC, alt: 'Futuniv', draggable: 'false' }));
}

export function settingsButton() {
  return h('button', { class: 'icon-btn icon-btn-hud', type: 'button', 'aria-label': 'Configuración', title: 'Configuración', onclick: () => openSettings() }, icon('gear', 22));
}

// Estructura general dentro de un universo: HUD superior + navegación (barra inferior en móvil).
let hasInternalHistory = false;
// Últimas pantallas visitadas, para volver a donde estabas (por ejemplo, al eliminar a alguien desde su perfil).
const visited = [location.hash];
window.addEventListener('hashchange', () => { hasInternalHistory = true; visited.push(location.hash); if (visited.length > 60) visited.shift(); });
export const lastScreenOutside = (prefix) => visited.slice().reverse().find((hash) => hash && !hash.startsWith(prefix)) ?? null;

function backButton(uid, active) {
  return h('button', {type:'button', class:'icon-btn mobile-back', title:'Atrás', 'aria-label':'Atrás', onclick:() => {
    const navigation = window.navigation;
    const previous = navigation?.entries().find(entry => entry.index === navigation.currentEntry.index - 1);
    if (previous?.url?.split('#')[0] === location.href.split('#')[0] || (!navigation && hasInternalHistory)) history.back();
    else {
      const section = '#/u/' + uid + '/' + active;
      app.go(location.hash === section ? '#/' : section);
    }
  }}, icon('back', 22));
}

export function universeShell({ active, content }) {
  const session = app.session;
  const uid = session.id;
  const statusEl = h('button', { type: 'button', id: 'save-status', onclick: () => session.status === 'error' && session.flush().catch(() => {}) });
  paintStatus(statusEl, session.status);
  // El menú de secciones queda pegado justo debajo del encabezado (que cambia de alto según la pantalla).
  requestAnimationFrame(() => { const hud = document.querySelector('.hud'); if (hud) document.documentElement.style.setProperty('--hud-h', hud.offsetHeight + 'px'); });
  return h(
    'div',
    { class: 'app' },
    h('div', { class: 'bg-stage', 'aria-hidden': 'true' }),
    h(
      'header',
      { class: 'hud' },
      h(
        'div',
        { class: 'hud-row' },
        backButton(uid, active), logo({ small: true }),
        h('div', { class: 'hud-universe' }, h('span', { class: 'hud-label' }, 'Universo'), h('strong', { class: 'universe-name' }, session.state.meta.name),h('small', {class:'hud-prestige'},'Federación · '+prestigeOf(session.state).toLocaleString('es-AR')+' %', infoTip(FEDERATION_TIP, 'Qué es la Federación'))),
        h('div', { class: 'hud-right' }, statusEl, inboxButton(session), settingsButton(), h('a', { class: 'btn btn-small btn-ghost', href: '#/' }, 'Cambiar de universo')),
      ),
    ),
    h('nav', { class: 'nav', 'aria-label': 'Secciones' },
      NAV.map(([key, label, ic, short]) => h('a', { href: `#/u/${uid}/${key}`, class: `nav-link${active === key ? ' is-active' : ''}`, 'aria-label': label, 'aria-current': active === key ? 'page' : null }, icon(ic, 22), h('span', { class: 'lbl-long' }, label), h('span', { class: 'lbl-short' }, short))),
      transferNav(uid, active, false, pendingRequests(session.state).length + pendingRenewals(session.state).length + marketPendingCount(session.state)),transferNav(uid,active,true)),
    h('main', { class: 'main' }, retirementNotice(session), content),
  );
}

// Universos viejos: el retiro por edad venía apagado. Se ofrece activarlo, sin forzarlo.
function retirementNotice(session) {
  const n = veteransWaiting(session.state);
  if (!n) return null;
  const choose = async (value) => {
    await session.run((s) => { s.meta.config.retirement = value; s.touchMeta(); });
    app.refresh();
  };
  return h('div', { class: 'callout callout-warn retire-notice', role: 'status' },
    h('div', null,
      h('strong', null, '🧓 El retiro por edad está apagado. '),
      `Tenés ${n} ${n === 1 ? 'jugador' : 'jugadores'} de 38 años o más que nunca se van a retirar. Si lo activás, desde los 35 años pueden colgar los botines al terminar cada año, y a los 40 casi todos ya se retiraron.`,
      h('div', { class: 'retire-notice-actions' },
        h('button', { type: 'button', class: 'btn btn-small btn-primary', onclick: () => choose(true) }, 'Activar retiro'),
        h('button', { type: 'button', class: 'btn btn-small', onclick: () => choose(false) }, 'Dejarlo apagado'))));
}


// Pestañas del mercado: Transferencias · Agentes libres · Rumores.
export function transferTabs(uid, active) {
  const tabs=[['transfers','🔁 Transferencias'],['free','🧑 Agentes libres'],['rumors','🗞️ Rumores']];
  return h('nav', { class: 'tabs market-tabs', 'aria-label': 'Secciones del mercado' }, tabs.map(([key, label]) =>
    h('a', { class: `tab${active === key ? ' is-active' : ''}`, href: `#/u/${uid}/${key}`, 'aria-current': active === key ? 'page' : null }, label)));
}
