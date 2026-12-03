import { h } from './dom.js';
import { personLink, teamLink } from './components.js';
import { clubLifeEnabled, CLUB_DNA, CLUB_ERAS } from '../core/clubTraits.js';
import { clubSummary, nextDerby } from '../core/clubLife.js';

// Piezas visuales de la vida de los clubes: época, ADN, directiva, estadio y semana de clásico.

const LOG_ICON = { dna: '🧬', era: '📜', election: '🗳️', stadium: '🏟️', event: '📰' };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function eraChip(team) {
  const era = CLUB_ERAS[team.club?.era];
  if (!era || team.club.era === 'calma') return null;
  return h('span', { class: `life-chip era-${team.club.era}`, title: era.text }, h('b', null, era.emoji), `Época: ${era.label}`);
}

export function derbyWeekStrip(state, team) {
  if (!clubLifeEnabled(state) || team.archived) return null;
  const match = nextDerby(state, team.id);
  if (!match) return null;
  const rivalId = match.homeId === team.id ? match.awayId : match.homeId;
  return h('div', { class: 'derby-week' }, h('span', { 'aria-hidden': 'true' }, '🔥'),
    h('strong', null, 'Semana de clásico'), h('span', null, ' · se viene ', teamLink(state, rivalId), match.homeId === team.id ? ' de local' : ' de visitante', '. El resultado le pega el doble a la hinchada.'));
}

function box(kicker, main, sub, extra = null) {
  return h('div', { class: 'club-box' }, h('p', { class: 'life-card-kicker' }, kicker), h('strong', null, main), sub ? h('small', null, sub) : null, extra);
}

export function identityPanel(state, team) {
  if (!clubLifeEnabled(state) || team.soloPlayerId || team.archived) return null;
  const { club, president, style, nextElection, occupancy } = clubSummary(state, team);
  const era = CLUB_ERAS[club.era] ?? CLUB_ERAS.calma;
  const eraLength = club.leagues - (club.eraSince ?? 0);
  const stadium = club.stadium;
  return h('section', { class: `panel club-card era-${club.era}` },
    h('div', { class: 'club-head' },
      h('div', { class: 'life-card-main' }, h('span', { class: 'life-emoji', 'aria-hidden': 'true' }, era.emoji),
        h('div', null, h('p', { class: 'life-card-kicker' }, 'La vida del club'), h('strong', null, era.label),
          h('small', null, club.leagues ? `${era.text} ${eraLength > 0 ? `Hace ${plural(eraLength, 'temporada', 'temporadas')}.` : 'Arrancó esta temporada.'}` : 'La historia empieza al cerrar la primera liga.')))),
    h('div', { class: 'club-dna' },
      club.dna?.length ? club.dna.map((id) => h('span', { class: 'life-chip dna-chip', title: CLUB_DNA[id].text }, h('b', null, CLUB_DNA[id].emoji), CLUB_DNA[id].label))
        : h('span', { class: 'muted small' }, '🧬 Sin ADN todavía: se gana con la historia (títulos, finales, juveniles, ascensos, pases).')),
    h('div', { class: 'club-boxes' },
      president
        ? box('Presidente', president.person ? personLink(state, president.person.id) : president.name,
          nextElection === 0 ? 'Elecciones al cerrar esta temporada' : `Elecciones en ${plural(nextElection, 'temporada', 'temporadas')}`,
          style ? h('span', { class: 'life-chip', title: style.text }, h('b', null, style.emoji), style.label) : null)
        : box('Presidente', 'A definir', 'La directiva se arma al cerrar la primera liga'),
      stadium
        ? box('Estadio', `${stadium.capacity.toLocaleString('es-AR')} lugares`,
          `${occupancy != null ? `Ocupación ${Math.round(occupancy * 100)} % esta temporada` : 'Sin partidos de local esta temporada'}${stadium.expansions ? ` · ${plural(stadium.expansions, 'ampliación', 'ampliaciones')}` : ''}`)
        : box('Estadio', 'Sin inaugurar', 'Se estrena con el primer partido de local'),
      box('Temporadas de liga', String(club.leagues ?? 0), club.leagues ? (club.sinceTitle ? `${plural(club.sinceTitle, 'temporada', 'temporadas')} sin títulos` : 'Campeón en la última') : null)),
    club.log?.length ? h('div', null, h('h3', { class: 'eco-sub' }, 'Lo último en el club'),
      h('ul', { class: 'club-log' }, club.log.slice(0, 6).map((l) => h('li', null, h('span', { 'aria-hidden': 'true' }, LOG_ICON[l.kind] ?? '•'), l.text)))) : null);
}

