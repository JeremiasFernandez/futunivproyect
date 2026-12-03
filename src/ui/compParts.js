import { derbyBadge } from './derbies.js';
import { h } from './dom.js';

import { icon } from './icons.js';
import { crest } from './components.js';
import { qualityBadge } from './qualityParts.js';
import { imageOf } from '../core/selectors.js';
import { matchesOfTie } from '../core/compQueries.js';

// Emblema de una competición: su logo o un ícono según el tipo.
export function compEmblem(state, comp, size = 'md') {
  const src = imageOf(state, comp);
  if (src) return h('div', { class: `emblem emblem-${size} kind-${comp.kind}` }, h('img', { src, alt: '' }));
  return h('div', { class: `emblem emblem-${size} kind-${comp.kind}`, 'aria-hidden': 'true' }, icon(comp.kind === 'league' ? 'pitch' : 'trophy', size === 'xl' ? 46 : size === 'lg' ? 34 : 24));
}


function teamCell(state, id) {
  const t = state.teams.get(id);
  if (!t) return h('span', { class: 'muted' }, '—');
  return h('a', { class: 'team-cell', href: `#/u/${state.meta.id}/team/${id}` }, crest(state, t, 'sm'), h('span', null, t.name));
}

function matchActions(state, match, simulate, label = null) {
  return h('div', { class: 'match-controls' },label?derbyBadge(state,match):null,
    simulate && !match.result ? h('button', { class: 'btn btn-small btn-primary', type: 'button', onclick: (e) => simulate(match, e.currentTarget) },
      icon('play', 16), label ? `Simular ${label.toLowerCase()}` : 'Simular partido') : null,
    h('a', { class: 'btn btn-small', href: `#/u/${state.meta.id}/match/${match.id}` },
      label ? (match.result ? `${label} · ${match.result.home}–${match.result.away}` : label) : (match.result ? 'Ver partido' : 'Abrir partido')));
}

// Tabla de posiciones. Las zonas de clasificación y descenso se pintan en el borde de la fila.
export function standingsTable(state, rows, { routes = [], qualify = 0, secondary = 0, relegate = 0, championId = null, compact = false, leagueLeader = false, layout = 'classic', form = new Map(), previous = new Map() } = {}) {
  const n = rows.length;
  const classic = [['PJ', 'Partidos jugados', 'played'], ['PG', 'Ganados', 'won'], ['PE', 'Empatados', 'drawn'], ['PP', 'Perdidos', 'lost'], ['GF', 'Goles a favor', 'gf'], ['GC', 'Goles en contra', 'ga'], ['DG', 'Diferencia de gol', 'gd']];
  const points = ['PTS', 'Puntos', 'points'];
  const cols = layout === 'dynamic' ? [points, classic[0]] :
    layout === 'compact' ? [points, ...classic.filter(([, , key]) => !['gf','ga'].includes(key))] : [...classic, points];
  const showForm = layout === 'dynamic' || layout === 'full';
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: `standings layout-${layout}${compact ? ' compact' : ''}` },
      h('thead', null, h('tr', null, h('th', { class: 'col-pos', title: 'Posición' }, '#'), h('th', { class: 'col-team' }, 'Equipo'), cols.map(([t, full, key]) => h('th', { class: `col-${key}`, title: full }, t)), showForm ? h('th', {class:'col-form'}, 'Últimos 5') : null)),
      h(
        'tbody',
        null,
        rows.map((r) => {
          const zone = r.position <= qualify || routes.some(route=>r.position>=route.first && r.position<route.first+route.count) ? 'zone-q' : r.position > n - relegate && relegate > 0 ? 'zone-r' : r.position <= qualify + secondary ? 'zone-secondary' : '';
          const delta = showForm ? (previous.get(r.teamId) ?? r.position) - r.position : 0;
          const movement = delta > 0 ? 'Subió' : 'Bajó';
          const description = movement + ' de ' + previous.get(r.teamId) + '.º a ' + r.position + '.º';
          const arrow = delta ? h('span', {class:'position-arrow ' + (delta > 0 ? 'up' : 'down'),
            role:'img', 'aria-label':description, title:description}, delta > 0 ? '↑' : '↓') : null;
          const champ = championId && r.teamId === championId;
          const leader = leagueLeader && r.position === 1;
          const label = champ ? 'Campeón definitivo' : leader ? 'Líder provisional' : null;
          return h(
            'tr',
            { class: `${zone}${champ ? ' is-champ' : ''}${leader ? ' league-leader' : ''}`, title:label, 'data-team': r.teamId },
            h('td', { class: 'col-pos' }, h('span', { class: 'pos-num' }, champ ? icon('crown', 16) : r.position), arrow),
            h('td', { class: 'col-team' }, teamCell(state, r.teamId), label ? h('small',{class:'leader-label'},label) : null),
            cols.map(([, , key]) => h('td', { class: `col-${key}` }, key === 'gd' && r.gd > 0 ? `+${r.gd}` : r[key],
              key === 'points' && r.penalty ? h('small', { class: 'pts-penalty', title: `Sanción: ${r.penalty} puntos menos` }, ` (−${r.penalty})`) : null)),
            showForm ? h('td', {class:'col-form'}, h('span', {class:'form-dots'}, (form.get(r.teamId) || []).map(outcome =>
              h('span', {class:'form-dot ' + outcome, role:'img', 'aria-label':outcome, title:outcome})))) : null,
          );
        }),
      ),
    ),
  );
}

export function matchLabel(season, m) {
  const st = season.structure;
  if (m.stage === 'group') return st.groups[m.groupIndex].name;
  if (m.stage === 'knockout') {
    const rd = st.rounds[m.round];
    return rd.legs === 2 ? `${rd.name} · ${['Ida', 'Vuelta', 'Desempate'][m.leg - 1]}` : rd.name;
  }
  return null;
}

export function matchCard(state, season, m, simulate = null, context = null) {
  const label = matchLabel(season, m);
  const r = m.result;
  const center = r
    ? h('div', { class: 'match-score' }, h('span', { class: 'score' }, `${r.home} - ${r.away}`), r.extraTime ? h('small', null, 'Prórroga') : null, r.pens ? h('small', null, `Penales ${r.pens.home}-${r.pens.away}`) : null)
    : h('div', { class: 'match-score' }, h('span', { class: 'vs' }, 'VS'));
  return h(
    'article',
    { class: `match${r ? ' is-done' : ''}` },
    h('div', { class: 'match-meta' }, derbyBadge(state,m),label ? h('span', { class: 'chip' }, label) : null, m.neutral ? h('span', { class: 'chip chip-neutral' }, 'Cancha neutral') : null, h('span', { class: `chip ${r ? 'chip-signing' : 'chip-pending'}` }, r ? 'Finalizado' : 'Pendiente'), r ? qualityBadge(state, m) : null),
    h('div', { class: 'match-body' }, h('div', { class: 'match-side match-home' }, teamCell(state, m.homeId)), center, h('div', { class: 'match-side match-away' }, teamCell(state, m.awayId))),
    context?.before ? h('small', {class:'fixture-context'}, context.before.map(row => row.position + '.º · ' + row.points + ' pts').join('   /   '), (r ? context.effect : context.preview) && ' — ' + (r ? context.effect : context.preview)) : null,
    matchActions(state, m, simulate),
  );
}

function tieSlot(state, season, tie, side) {
  const id = tie[side];
  if (id) return { id, text: null };
  const src = tie[side === 'a' ? 'srcA' : 'srcB'];
  if (src && src.type === 'group') return { id: null, text: `${src.pos}º ${season.structure.groups[src.group].name}` };
  if (src && src.type === 'winner') return { id: null, text: 'Ganador del cruce anterior' };
  return { id: null, text: tie.bye ? 'Pase directo' : 'Por definir' };
}

export function bracketView(state, season, ties, simulate = null, currentDay = null) {
  const st = season.structure;
  const matchesByTie = new Map();
  for (const t of ties) matchesByTie.set(t.id, matchesOfTie(state, t.id));
  return h(
    'div',
    { class: 'bracket-scroll' },
    h(
      'div',
      { class: 'bracket' },
      st.rounds.map((rd) =>
        h(
          'section',
          { class: 'bracket-round', 'aria-label': rd.name },
          h('h3', { class: 'bracket-title' }, rd.name, h('small', null, rd.playoff ? 'Ida y vuelta con desempate neutral' : rd.legs === 2 ? 'Ida y vuelta' : 'Partido único')),
          h(
            'div',
            { class: 'bracket-ties' },
            ties.filter((t) => t.round === rd.index).map((tie) => {
              const ms = matchesByTie.get(tie.id) || [];
              const regular = ms.filter((m) => m.leg !== 3);
              const playoff = ms.find((m) => m.leg === 3);
              const agg = (id) => (regular.length && regular.every((m) => m.result) ? regular.reduce((acc, m) => acc + (m.homeId === id ? m.result.home : m.result.away), 0) : null);
              const line = (side) => {
                const slot = tieSlot(state, season, tie, side);
                const winner = tie.winnerId && tie.winnerId === slot.id;
                return h(
                  'div',
                  { class: `tie-team${winner ? ' is-winner' : ''}${slot.id ? '' : ' is-tbd'}` },
                  slot.id ? teamCell(state, slot.id) : h('span', { class: 'muted' }, slot.text),
                  slot.id && agg(slot.id) !== null ? h('b', { class: 'tie-score' }, agg(slot.id)) : null,
                );
              };
              const decided = tie.decidedBy && tie.decidedBy !== 'goals' && tie.decidedBy !== 'bye' ? { extra: 'Prórroga', pens: 'Penales', seed: 'Mejor sembrado' }[tie.decidedBy] : null;
              const playoffScore = playoff?.result && [tie.a, tie.b].map((id) => playoff.homeId === id ? playoff.result.home : playoff.result.away).join('–');
              return h('div', { class: `tie${tie.bye ? ' is-bye' : ''}` }, line('a'), line('b'),
                tie.bye ? h('small', { class: 'tie-note' }, 'Pase directo') : null,
                playoff ? h('small', { class: 'tie-note' }, playoffScore ? `Desempate neutral · ${playoffScore}` : 'Desempate neutral pendiente') : null,
                decided ? h('small', { class: 'tie-note' }, `Definido por: ${decided}`) : null,
                ms.map((m) => matchActions(state, m, m.matchday === currentDay ? simulate : null,
                  rd.legs === 1 ? 'Partido' : ['Ida', 'Vuelta', 'Desempate'][m.leg - 1])));
            }),
          ),
        ),
      ),
    ),
  );
}

