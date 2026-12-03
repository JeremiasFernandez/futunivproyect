import { h } from './dom.js';
import { app } from './app-context.js';
import { toast } from './dom.js';
import { crest, personLink, avatar } from './components.js';
import { answerRenewal } from '../core/coaches.js';
import { fanLevel } from '../core/fans.js';

// Tarjeta de renovación de un DT: lo que hizo, lo que opina la directiva y lo que quiere el técnico.
export function renewalCard(state, stint) {
  const r = stint.contract.renewal;
  const coach = state.persons.get(stint.personId), club = state.teams.get(stint.teamId);
  const fan = fanLevel(r.fans);
  const respond = async (renew) => {
    try {
      await app.session.run((s) => answerRenewal(s, stint.id, renew));
      toast(renew ? `${coach.name} renovó con ${club.name} por ${r.duration} temporadas.` : `${coach.name} deja ${club.name}.`, 'ok');
    } catch (error) {
      toast(error.message, 'error');
    }
    app.refresh();
  };
  return h('section', { class: `panel renewal-card${r.offer ? ' is-wanted' : ''}` },
    h('p', { class: 'life-card-kicker' }, 'Se vence el contrato'),
    h('div', { class: 'renewal-head' }, avatar(state, coach, 'md'),
      h('div', null, h('strong', null, personLink(state, coach.id)), h('span', { class: 'request-club' }, crest(state, club, 'sm'), club.name))),
    h('dl', { class: 'renewal-facts' },
      h('div', null, h('dt', null, 'Títulos'), h('dd', null, r.titles ? `${r.titles} · ${r.glory} de gloria` : 'Ninguno')),
      h('div', null, h('dt', null, 'Objetivos cumplidos'), h('dd', null, r.leagues ? `${r.met} de ${r.leagues}` : '—')),
      h('div', null, h('dt', null, 'Confianza'), h('dd', null, `${Math.round(r.confidence)} %`)),
      h('div', null, h('dt', null, 'Hinchada'), h('dd', null, `${fan.emoji} ${fan.label}`))),
    h('p', { class: 'renewal-verdict' },
      h('span', { class: r.offer ? 'is-up' : 'is-down' }, r.offer ? '👍 La directiva quiere renovarle' : '👎 La directiva no lo renovaría'),
      h('span', { class: r.wants ? 'is-up' : 'is-down' }, r.wants ? '✍️ Él quiere seguir' : '🧳 Él prefiere irse')),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-small', onclick: () => respond(true) }, `Renovar ${r.duration} temporadas`),
      h('button', { type: 'button', class: 'btn btn-small', onclick: () => respond(false) }, 'Dejarlo ir')));
}
