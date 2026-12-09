import { h, field, formModal, toast } from './dom.js';
import { app } from './app-context.js';
import { crest, teamLink } from './components.js';
import { canBeFan, chooseFanClub, FAN_WHY, isDevoted } from '../core/fanClubs.js';

// ---------- Club del corazón (perfil) ----------

// Dato rápido del perfil: escudo, club y por qué. Con un botoncito para elegirlo a mano.
export function fanClubFact(state, person, teamId) {
  if (!canBeFan(person)) return null;
  const fan = person.fan;
  const club = fan ? state.teams.get(fan.teamId) : null;
  const change = person.archived ? null : h('button', { class: 'text-link small fan-change', type: 'button', onclick: () => openFanClub(person) }, 'Cambiar');
  const devoted = teamId && isDevoted(person, teamId) ? h('small', { class: 'fan-devoted', title: 'Dirige o juega en su club del corazón: la directiva le tiene más paciencia.' }, ' ❤️ en casa') : null;
  return h('div', { class: 'quick-fact quick-fact-wide fan-fact' }, h('small', null, 'Hincha de'),
    h('strong', null, club ? h('span', { class: 'stat-team' }, crest(state, club, 'sm'), teamLink(state, club.id)) : 'Todavía no eligió', devoted),
    h('small', { class: 'muted' }, fan ? FAN_WHY[fan.why] ?? '' : 'Lo elige solo al jugar su primer partido', ' · ', change));
}

export async function openFanClub(person) {
  const state = app.session.state;
  const teams = [...state.teams.values()].filter((t) => !t.archived).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const select = h('select', null, h('option', { value: '' }, 'Que lo elija solo'),
    teams.map((t) => h('option', { value: t.id, selected: person.fan?.why === 'manual' && person.fan.teamId === t.id ? true : null }, t.name)));
  const done = await formModal({
    title: `❤️ ¿De qué club es hincha ${person.name}?`, submitLabel: 'Guardar',
    body: [field('Club del corazón', select, 'Elegido a mano no cambia nunca. "Que lo elija solo" vuelve a las reglas: inferiores o al azar, y después leyenda o 6 temporadas en un club.')],
    onSubmit: () => app.session.run((s) => ({ fan: chooseFanClub(s, person.id, select.value || null) })),
  });
  if (!done) return; // canceló
  const club = done.fan ? state.teams.get(done.fan.teamId) : null;
  toast(club ? `${person.name} es hincha de ${club.name}.` : `${person.name} todavía no eligió club.`, 'ok');
  await app.refresh();
}
