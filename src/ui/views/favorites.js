import { h } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { emptyState, playerCard, crest, teamLink, personLink, roleLabel, avatar } from '../components.js';
import { teamOf } from '../../core/selectors.js';
import { historyIndex } from '../../core/statistics.js';
import { favoritesOf, favoritesFeed, lifeOf } from '../../core/lives.js';
import { coachLifeOf } from '../../core/coachLife.js';
import { isCoach } from '../../core/constants.js';
import { coachTraitChips, reputationChip, coachMoodChip } from '../coachParts.js';
import { favoriteButton, moodChip, bondChip, traitChips, ageText, milestoneList, injuryChip } from '../lifeParts.js';
import { gradeColor } from '../playerTimeline.js';

const number = (n) => (Number.isFinite(n) ? n.toLocaleString('es-AR', { maximumFractionDigits: 2 }) : '—');

function recentForm(state, id) {
  const logs = (historyIndex(state).byPlayer.get(id) ?? []).slice(-5);
  return logs.map((log) => h('span', { class: 'grade-square grade-' + gradeColor(log.player.rating), title: `${state.teams.get(log.opponentId)?.name ?? 'Rival'} · ${log.gf}-${log.ga}` }, number(log.player.rating)));
}

function eloTrend(state, id) {
  const logs = (historyIndex(state).byPlayer.get(id) ?? []).slice(-5);
  if (!logs.length) return null;
  const delta = logs.reduce((sum, log) => sum + ((log.player.eloAfter ?? 0) - (log.player.eloBefore ?? 0)), 0);
  const rounded = Math.round(delta);
  return h('span', { class: `elo-trend ${rounded > 0 ? 'is-up' : rounded < 0 ? 'is-down' : ''}`, title: 'Cambio de ELO en los últimos 5 partidos' },
    rounded > 0 ? '▲ +' + rounded : rounded < 0 ? '▼ ' + rounded : '= 0', ' ELO');
}

function coachCard(state, person, i) {
  const team = teamOf(state, person.id);
  const life = coachLifeOf(state, person);
  return h('article', { class: 'fav-card', style: `--i:${Math.min(i, 14)}` },
    h('div', { class: 'fav-card-art' }, playerCard(state, person, { i })),
    h('div', { class: 'fav-card-body' },
      h('div', { class: 'fav-card-head' }, h('div', { class: 'fav-avatar' }, avatar(state, person, 'md')), h('h3', null, personLink(state, person.id)), favoriteButton(state, person, { label: false })),
      h('p', { class: 'muted small' }, 'DT · ', `${life.age} años`),
      h('p', { class: 'fav-club' }, team ? [crest(state, team, 'sm'), teamLink(state, team.id)] : h('span', { class: 'muted' }, person.retired ? 'Retirado' : 'Sin club')),
      h('div', { class: 'fav-chips' }, reputationChip(state, person), coachMoodChip(life), team ? bondChip(life.bonds[team.id] ?? 0) : null),
      coachTraitChips(life.traits, life.gifted),
      life.notes?.[0] ? h('p', { class: 'fav-note' }, life.notes[0].text) : null,
    ));
}

function favoriteCard(state, person, i) {
  if (isCoach(person) && !person.life) return coachCard(state, person, i);
  const team = teamOf(state, person.id);
  const life = lifeOf(state, person);
  const form = recentForm(state, person.id);
  return h('article', { class: 'fav-card', style: `--i:${Math.min(i, 14)}` },
    h('div', { class: 'fav-card-art' }, playerCard(state, person, { i })),
    h('div', { class: 'fav-card-body' },
      h('div', { class: 'fav-card-head' }, h('div', { class: 'fav-avatar' }, avatar(state, person, 'md')), h('h3', null, personLink(state, person.id)), favoriteButton(state, person, { label: false })),
      h('p', { class: 'muted small' }, roleLabel(person), ' · ', ageText(state, person, life)),
      h('p', { class: 'fav-club' }, team ? [crest(state, team, 'sm'), teamLink(state, team.id)] : h('span', { class: 'muted' }, person.retired ? 'Retirado' : 'Agente libre')),
      h('div', { class: 'fav-chips' }, moodChip(life), injuryChip(life), life.request ? h('a', { class: 'life-chip chip-wants-out', href: `#/u/${state.meta.id}/person/${person.id}` }, h('b', null, '🧳'), 'Quiere irse') : null, team ? bondChip(life.bonds[team.id] ?? 0) : null, eloTrend(state, person.id)),
      traitChips(life.traits, life.gifted),
      h('div', { class: 'fav-form' }, h('small', null, 'Últimos partidos'), form.length ? h('div', { class: 'fav-grades' }, form) : h('span', { class: 'muted small' }, 'Sin partidos todavía')),
      life.notes[0] ? h('p', { class: 'fav-note' }, life.notes[0].text) : null,
    ));
}

export function favoritesView() {
  const state = app.session.state;
  const people = favoritesOf(state).map((id) => state.persons.get(id)).filter((p) => p && !p.archived);
  const feed = favoritesFeed(state, 40);
  return universeShell({
    active: 'favs',
    content: [
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'kicker' }, 'Los que seguís de cerca'), h('h1', null, `Favoritos (${people.length})`))),
      people.length
        ? [
          h('div', { class: 'fav-grid' }, people.map((p, i) => favoriteCard(state, p, i))),
          h('section', { class: 'panel' }, h('h2', null, 'Novedades'), milestoneList(state, feed, { withPerson: true, empty: 'Cuando jueguen, acá vas a ver lo que les pasa.' })),
        ]
        : emptyState('Todavía no seguís a nadie', 'Entrá al perfil de un jugador y tocá "Seguir". Acá vas a ver su ánimo, su relación con la hinchada y todo lo que le pase.', h('a', { class: 'btn btn-primary', href: `#/u/${state.meta.id}/teams` }, 'Ir a equipos'), 'free'),
    ],
  });
}
