import { h, toast } from './dom.js';
import { app } from './app-context.js';
import { crest, personLink, avatar } from './components.js';
import { answerOffer, answerAllOffers, answerPlayerRenewal, answerAllPlayerRenewals } from '../core/transferMarket.js';
import { contractOf, contractText } from '../core/playerContracts.js';
import { money } from '../core/economy.js';
import { moodChip } from './lifeParts.js';
import { answerCoachOffer, answerAllCoachOffers } from '../core/coachMarket.js';
import { headCoachOf } from '../core/selectors.js';
import { reputationOf, reputationLevel } from '../core/coachReputation.js';

// Tarjetas del mercado entre clubes (Pedidos): ofertas por jugadores y renovaciones de figuras.

async function act(fn, ok) {
  try { const r = await app.session.run(fn); toast(ok(r), 'ok'); }
  catch (error) { toast(error.message, 'error'); }
  app.refresh();
}

const club = (state, id) => { const t = state.teams.get(id); return t ? h('span', { class: 'request-club' }, crest(state, t, 'sm'), t.name) : null; };

function loanCard(state, person, o) {
  const from = state.teams.get(o.fromTeamId), to = state.teams.get(o.toTeamId);
  return h('section', { class: 'panel request-card offer-card is-loan' },
    h('p', { class: 'life-card-kicker' }, '🔁 Préstamo'),
    h('div', { class: 'request-route' },
      h('strong', { class: 'request-who' }, avatar(state, person, 'sm'), personLink(state, person.id), ' ', moodChip(person.life)),
      club(state, o.fromTeamId), h('span', { class: 'request-arrow', 'aria-hidden': 'true' }, '→'), club(state, o.toTeamId)),
    h('p', null, `${o.reason}.`),
    h('dl', { class: 'renewal-facts' },
      h('div', null, h('dt', null, 'Hasta'), h('dd', null, 'Fin de año')),
      h('div', null, h('dt', null, 'Sueldo'), h('dd', null, `${money(o.salary)}/año`, h('small', null, ` (lo paga ${to?.name})`))),
      h('div', null, h('dt', null, 'Opción de compra'), h('dd', null, o.option ? money(o.option) : 'No'))),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-small', onclick: () => act((s) => answerOffer(s, person.id, true), () => `${person.name} se va a préstamo a ${to?.name}.`) }, 'Aprobar préstamo'),
      h('button', { type: 'button', class: 'btn btn-small', onclick: () => act((s) => answerOffer(s, person.id, false), () => `${person.name} se queda en ${from?.name}.`) }, 'Rechazar')));
}

export function offerCard(state, person) {
  const o = person.life.offer;
  if (o.kind === 'loan') return loanCard(state, person, o);
  const from = state.teams.get(o.fromTeamId), to = state.teams.get(o.toTeamId);
  const current = contractOf(state, person)?.contract;
  const rivals = (o.rivals ?? []).map((id) => state.teams.get(id)).filter(Boolean);
  return h('section', { class: 'panel request-card offer-card' },
    h('p', { class: 'life-card-kicker' }, rivals.length ? '🤼 Pulseada por un jugador' : '💼 Oferta de compra'),
    h('div', { class: 'request-route' },
      h('strong', { class: 'request-who' }, avatar(state, person, 'sm'), personLink(state, person.id), ' ', moodChip(person.life)),
      club(state, o.fromTeamId), h('span', { class: 'request-arrow', 'aria-hidden': 'true' }, '→'), club(state, o.toTeamId)),
    h('p', null, `${o.reason}.`),
    h('dl', { class: 'renewal-facts' },
      h('div', null, h('dt', null, 'Pase'), h('dd', null, money(o.fee))),
      h('div', null, h('dt', null, 'Sueldo nuevo'), h('dd', null, `${money(o.salary)}/año`, current?.salary ? h('small', null, ` (cobraba ${money(current.salary)})`) : null)),
      h('div', null, h('dt', null, 'Contrato'), h('dd', null, `${o.years} ${o.years === 1 ? 'año' : 'años'}`)),
      current ? h('div', null, h('dt', null, `En ${from?.name ?? 'su club'}`), h('dd', null, contractText(state, current))) : null),
    rivals.length ? h('p', { class: 'muted small' }, `También lo querían ${rivals.map((t) => t.name).join(' y ')}, pero él eligió ${to?.name}.`) : null,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-small', onclick: () => act((s) => answerOffer(s, person.id, true), () => `${person.name} es nuevo jugador de ${to?.name}.`) }, 'Aprobar pase'),
      h('button', { type: 'button', class: 'btn btn-small', onclick: () => act((s) => answerOffer(s, person.id, false), () => `Pase cancelado: ${person.name} sigue en ${from?.name}.`) }, 'Rechazar')));
}

export function offersToolbar(count) {
  if (count < 2) return null;
  const all = (accept) => act((s) => answerAllOffers(s, accept), (r) => accept
    ? `${r.moved} ${r.moved === 1 ? 'pase aprobado' : 'pases aprobados'}${r.dropped ? ` · ${r.dropped} ya no se podían hacer` : ''}.`
    : `${r.rejected} ${r.rejected === 1 ? 'oferta rechazada' : 'ofertas rechazadas'}.`);
  return h('div', { class: 'actions offers-toolbar' },
    h('button', { type: 'button', class: 'btn btn-primary btn-small', onclick: () => all(true) }, `Aprobar todas (${count})`),
    h('button', { type: 'button', class: 'btn btn-small', onclick: () => all(false) }, 'Rechazar todas'));
}

export function renewalsToolbar(count) {
  if (count < 2) return null;
  const all = (accept) => act((s) => answerAllPlayerRenewals(s, accept), (n) => accept ? `${n} ${n === 1 ? 'renovación firmada' : 'renovaciones firmadas'}.` : `${n} ${n === 1 ? 'jugador se va' : 'jugadores se van'} a fin de año.`);
  return h('div', { class: 'actions offers-toolbar' },
    h('button', { type: 'button', class: 'btn btn-primary btn-small', onclick: () => all(true) }, `Renovar a todos (${count})`),
    h('button', { type: 'button', class: 'btn btn-small', onclick: () => all(false) }, 'Dejar ir a todos'));
}

export function playerRenewalCard(state, stint) {
  const r = stint.deal.renewal;
  const person = state.persons.get(stint.personId), team = state.teams.get(stint.teamId);
  const raise = stint.deal.salary ? Math.round((r.salary / stint.deal.salary - 1) * 100) : 0;
  return h('section', { class: `panel renewal-card${r.offer ? ' is-wanted' : ''}` },
    h('p', { class: 'life-card-kicker' }, '✍️ Renovación de una figura'),
    h('div', { class: 'renewal-head' }, avatar(state, person, 'md'),
      h('div', null, h('strong', null, personLink(state, person.id), ' ', moodChip(person.life)), club(state, team.id))),
    h('dl', { class: 'renewal-facts' },
      h('div', null, h('dt', null, 'Cobra hoy'), h('dd', null, `${money(stint.deal.salary)}/año`)),
      h('div', null, h('dt', null, 'Pide'), h('dd', null, `${money(r.salary)}/año`, raise > 0 ? h('small', null, ` (+${raise} %)`) : null)),
      h('div', null, h('dt', null, 'Por'), h('dd', null, `${r.years} ${r.years === 1 ? 'año' : 'años'}`)),
      h('div', null, h('dt', null, 'Vence'), h('dd', null, `Al terminar el Año ${stint.deal.until}`))),
    h('p', { class: 'renewal-verdict' },
      h('span', { class: r.offer ? 'is-up' : 'is-down' }, r.offer ? '👍 La directiva quiere renovarle' : '👎 La directiva tiene dudas'),
      h('span', { class: 'is-up' }, '✍️ Él quiere seguir')),
    h('p', { class: 'muted small' }, 'Si no lo renovás, se va gratis al terminar el año (o lo venden antes, barato).'),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-small', onclick: () => act((s) => answerPlayerRenewal(s, stint.id, true), () => `${person.name} renovó con ${team.name}.`) }, `Renovar ${r.years} ${r.years === 1 ? 'año' : 'años'}`),
      h('button', { type: 'button', class: 'btn btn-small', onclick: () => act((s) => answerPlayerRenewal(s, stint.id, false), () => `${person.name} se irá de ${team.name} a fin de año.`) }, 'Dejarlo ir')));
}

// Un club va por el DT de otro (rumor de nivel 4 esperando tu OK).
export function coachOfferCard(state, r) {
  const person = state.persons.get(r.personId), from = state.teams.get(r.fromTeamId), to = state.teams.get(r.teamId);
  const current = headCoachOf(state, to.id);
  const rep = reputationOf(state, person);
  return h('section', { class: 'panel request-card offer-card is-coach' },
    h('p', { class: 'life-card-kicker' }, '📋 Van por un DT'),
    h('div', { class: 'request-route' },
      h('strong', { class: 'request-who' }, avatar(state, person, 'sm'), personLink(state, person.id)),
      club(state, from.id), h('span', { class: 'request-arrow', 'aria-hidden': 'true' }, '→'), club(state, to.id)),
    h('p', { class: 'request-reason' }, `${to.name} ${r.note}. ${person.name} ya dijo que sí.`),
    h('dl', { class: 'renewal-facts' },
      h('div', null, h('dt', null, 'Indemnización'), h('dd', null, money(r.fee), h('small', null, ` (la cobra ${from.name})`))),
      h('div', null, h('dt', null, 'Reputación'), h('dd', null, `${rep} · ${reputationLevel(rep).label}`)),
      h('div', null, h('dt', null, `DT de ${to.name}`), h('dd', null, current ? personLink(state, current.id) : 'Sin DT'))),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-small', onclick: () => act((s) => answerCoachOffer(s, r.id, true), (x) => x.moved ? `${person.name} es el nuevo DT de ${to.name}.` : (x.why ?? 'Ya no se podía hacer.')) }, 'Aprobar'),
      h('button', { type: 'button', class: 'btn btn-small', onclick: () => act((s) => answerCoachOffer(s, r.id, false), () => `${person.name} sigue en ${from.name}.`) }, 'Rechazar')));
}

export function coachOffersToolbar(n) {
  return h('div', { class: 'offers-toolbar' },
    h('button', { type: 'button', class: 'btn btn-small', onclick: () => act((s) => answerAllCoachOffers(s, true), (k) => `${k} DT cambiaron de club.`) }, `Aprobar todos (${n})`),
    h('button', { type: 'button', class: 'btn btn-small', onclick: () => act((s) => answerAllCoachOffers(s, false), () => 'Todos siguen en sus clubes.') }, 'Rechazar todos'));
}
