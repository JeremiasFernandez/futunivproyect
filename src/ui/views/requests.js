import { h } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { emptyState } from '../components.js';
import { pendingRequests, departureRate, departureMode, DEPARTURE_RATES, DEPARTURE_MODES } from '../../core/decisions.js';
import { requestCard } from '../lifeParts.js';
import { openSettings } from '../settings.js';
import { pendingRenewals } from '../../core/coaches.js';
import { renewalCard } from '../renewalParts.js';
import { pendingOffers, pendingPlayerRenewals, marketOn } from '../../core/transferMarket.js';
import { offerCard, offersToolbar, playerRenewalCard, renewalsToolbar, coachOfferCard, coachOffersToolbar } from '../marketParts.js';
import { pendingCoachOffers } from '../../core/coachMarket.js';

export function requestsView() {
  const state = app.session.state;
  const list = pendingRequests(state);
  const renewals = pendingRenewals(state);
  const offers = marketOn(state) ? pendingOffers(state) : [];
  const playerRenewals = marketOn(state) ? pendingPlayerRenewals(state) : [];
  const coachOffers = marketOn(state) ? pendingCoachOffers(state) : [];
  const rate = departureRate(state), mode = departureMode(state);
  const status = h('p', { class: 'muted' }, `Facilidad para irse: ${DEPARTURE_RATES[rate]} · ${DEPARTURE_MODES[mode]}. `,
    h('button', { type: 'button', class: 'text-link link-button', onclick: () => openSettings() }, 'Cambiar en Configuración'));
  return universeShell({
    active: 'requests',
    content: [
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'kicker' }, 'Decisiones que esperan por vos'), h('h1', null, `Pedidos (${list.length + renewals.length + offers.length + playerRenewals.length + coachOffers.length})`))),
      status,
      offers.length ? [h('h2', { class: 'section-title' }, `Ofertas por jugadores (${offers.length})`), offersToolbar(offers.length),
        h('div', { class: 'request-grid' }, offers.map((p) => h('div', { class: 'request-slot' }, offerCard(state, p))))] : null,
      playerRenewals.length ? [h('h2', { class: 'section-title' }, `Renovaciones de jugadores (${playerRenewals.length})`), renewalsToolbar(playerRenewals.length),
        h('div', { class: 'request-grid' }, playerRenewals.map((st) => h('div', { class: 'request-slot' }, playerRenewalCard(state, st))))] : null,
      coachOffers.length ? [h('h2', { class: 'section-title' }, `Clubes que van por un DT (${coachOffers.length})`), coachOffersToolbar(coachOffers.length),
        h('div', { class: 'request-grid' }, coachOffers.map((r) => h('div', { class: 'request-slot' }, coachOfferCard(state, r))))] : null,
      renewals.length ? [h('h2', { class: 'section-title' }, `Renovaciones de DT (${renewals.length})`),
        h('div', { class: 'request-grid' }, renewals.map((st) => h('div', { class: 'request-slot' }, renewalCard(state, st))))] : null,
      renewals.length || offers.length || playerRenewals.length || coachOffers.length ? h('h2', { class: 'section-title' }, `Pedidos de salida (${list.length})`) : null,
      list.length
        ? h('div', { class: 'request-grid' }, list.map((p) => h('div', { class: 'request-slot' }, requestCard(state, p, { withPerson: true }))))
        : offers.length || playerRenewals.length || coachOffers.length ? h('p', { class: 'muted' }, 'Ningún jugador pidió irse.') : emptyState('No hay pedidos', rate === 'off' ? 'Las salidas están desactivadas: nadie se va a ir de su club.' : mode === 'auto' ? 'Los jugadores deciden solos: cuando alguien se va, aparece en Noticias y en su biografía.' : 'Cuando un jugador quiera irse o se le venza el contrato a un DT, vas a poder decidir acá.', null, 'transfer'),
    ],
  });
}
