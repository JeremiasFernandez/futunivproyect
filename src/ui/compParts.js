import { roundInfo } from '../core/fixtures.js';
import { derbyBadge } from './derbies.js';
import { h } from './dom.js';

import { icon } from './icons.js';
import { crest } from './components.js';
import { qualityBadge } from './qualityParts.js';
import { imageOf } from '../core/selectors.js';
import { matchesOfTie } from '../core/compQueries.js';
import { manualResults } from '../core/simulation.js';
import { openManualResult } from './manualResult.js';
import { app } from './app-context.js';

// Emblema de una competición: su logo o un ícono según el tipo.
export function compEmblem(state, comp, size = 'md') {
  const src = imageOf(state, comp);
  if (src) return h('div', { class: `emblem emblem-${size} kind-${comp.kind}` }, h('img', { src, alt: '' }));
  return h('div', { class: `emblem emblem-${size} kind-${comp.kind}`, 'aria-hidden': 'true' }, icon(comp.kind === 'league' ? 'pitch' : 'trophy', size === 'xl' ? 46 : size === 'lg' ? 34 : 24));
}


function teamCell(state, id, coachId = null) {
  const t = state.teams.get(id);
  if (!t) return h('span', { class: 'muted' }, '—');
  // Vista de DT: el nombre del técnico (con el escudo del club); sin DT, el club.
  const coach = coachId ? state.persons.get(coachId) : null;
  if (coach) return h('a', { class: 'team-cell is-coach', href: `#/u/${state.meta.id}/person/${coach.id}`, title: `DT de ${t.name}` }, crest(state, t, 'sm'), h('span', null, coach.name, h('small', null, t.name)));
  return h('a', { class: 'team-cell', href: `#/u/${state.meta.id}/team/${id}` }, crest(state, t, 'sm'), h('span', null, t.name));
}

function matchActions(state, match, simulate, label = null) {
  return h('div', { class: 'match-controls' },label?derbyBadge(state,match):null,
    simulate && !match.result ? h('button', { class: 'btn btn-small btn-primary', type: 'button', onclick: (e) => simulate(match, e.currentTarget) },
      icon('play', 16), label ? `Simular ${label.toLowerCase()}` : 'Simular partido') : null,
    simulate && !match.result && manualResults(state) ? h('button', { class: 'btn btn-small', type: 'button', onclick: () => openManualResult(match.id, { onDone: () => app.refresh() }) },
      icon('edit', 16), 'Cargar resultado') : null,
    h('a', { class: 'btn btn-small', href: `#/u/${state.meta.id}/match/${match.id}` },
      label ? (match.result ? `${label} · ${match.result.home}–${match.result.away}` : label) : (match.result ? 'Ver partido' : 'Abrir partido')));
}

// Tabla de posiciones. Las zonas de clasificación y descenso se pintan en el borde de la fila.
export function standingsTable(state, rows, { routes = [], qualify = 0, secondary = 0, relegate = 0, championId = null, compact = false, leagueLeader = false, layout = 'classic', form = new Map(), previous = new Map(), coachNames = null } = {}) {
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
      h('thead', null, h('tr', null, h('th', { class: 'col-pos', title: 'Posición' }, '#'), h('th', { class: 'col-team' }, coachNames ? 'DT' : 'Equipo'), cols.map(([t, full, key]) => h('th', { class: `col-${key}`, title: full }, t)), showForm ? h('th', {class:'col-form'}, 'Últimos 5') : null)),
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
          const leader = leagueLeader && r.position === 1 && r.played > 0; // antes de jugar no hay líder
          const label = champ ? 'Campeón definitivo' : leader ? 'Líder provisional' : null;
          return h(
            'tr',
            { class: `${zone}${champ ? ' is-champ' : ''}${leader ? ' league-leader' : ''}`, title:label, 'data-team': r.teamId },
            h('td', { class: 'col-pos' }, h('span', { class: 'pos-num' }, champ ? icon('crown', 16) : r.position), arrow),
            h('td', { class: 'col-team' }, teamCell(state, r.teamId, coachNames?.get(r.teamId)), label ? h('small',{class:'leader-label'},label) : null),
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
    const rd = roundInfo(st, m.round);
    return rd.legs === 2 ? `${rd.name} · ${['Ida', 'Vuelta', 'Desempate'][m.leg - 1]}` : rd.name;
  }
  return null;
}

export function matchCard(state, season, m, simulate = null, context = null) {
  const label = matchLabel(season, m);
  const r = m.result;
  // En un cruce ya definido, el partido que lo cerró marca quién pasa (sobre todo si fue por penales).
  const tie = r && m.tieId ? state.ties.get(m.tieId) : null;
  const closer = tie?.winnerId && matchesOfTie(state, tie.id).filter((x) => x.result).at(-1)?.id === m.id;
  const through = closer ? tie.winnerId : null;
  const pensWinner = r?.pens ? (r.pens.home > r.pens.away ? 'home' : 'away') : null;
  const center = r
    ? h('div', { class: 'match-score' }, h('span', { class: 'score' }, `${r.home} - ${r.away}`), r.extraTime ? h('small', null, 'Prórroga') : null,
      r.pens ? h('small', { class: `pens-line is-${pensWinner}` }, pensWinner === 'home' ? '◀ ' : '', `Penales ${r.pens.home}-${r.pens.away}`, pensWinner === 'away' ? ' ▶' : '') : null)
    : h('div', { class: 'match-score' }, h('span', { class: 'vs' }, 'VS'));
  const side = (id, where) => h('div', { class: `match-side match-${where}${through === id ? ' is-through' : through ? ' is-out' : ''}` },
    teamCell(state, id), through === id ? h('span', { class: 'through-badge' }, '✓ Pasa') : null);
  return h(
    'article',
    { class: `match${r ? ' is-done' : ''}` },
    h('div', { class: 'match-meta' }, derbyBadge(state,m),label ? h('span', { class: 'chip' }, label) : null, m.neutral ? h('span', { class: 'chip chip-neutral' }, 'Cancha neutral') : null, h('span', { class: `chip ${r ? 'chip-signing' : 'chip-pending'}` }, r ? 'Finalizado' : 'Pendiente'), r ? qualityBadge(state, m) : null),
    h('div', { class: 'match-body' }, side(m.homeId, 'home'), center, side(m.awayId, 'away')),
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


function roundHint(rd, final = false) {
  return rd.playoff ? 'Ida y vuelta con desempate neutral' : rd.legs === 2 ? 'Ida y vuelta' : final ? 'Partido único en cancha neutral' : 'Partido único';
}

// Cuadro de copa. En pantalla grande se ven todas las rondas con sus conexiones;
// en el celular se muestra una ronda por vez y se abre en la que se está jugando.
export function bracketView(state, season, ties, simulate = null, currentDay = null) {
  const st = season.structure;
  const matchesByTie = new Map();
  for (const t of ties) matchesByTie.set(t.id, matchesOfTie(state, t.id));
  const tiesOf = (i) => ties.filter((t) => t.round === i);
  const lastIndex = st.rounds.length - 1;
  const pending = st.rounds.findIndex((rd) => tiesOf(rd.index).some((t) => !t.winnerId));
  const open = pending === -1 ? Math.max(0, lastIndex) : pending;

  const tieCard = (tie, rd) => {
    const ms = matchesByTie.get(tie.id) || [];
    const regular = ms.filter((m) => m.leg !== 3);
    const playoff = ms.find((m) => m.leg === 3);
    const closed = regular.length > 0 && regular.every((m) => m.result);
    const agg = (id) => (closed ? regular.reduce((acc, m) => acc + (m.homeId === id ? m.result.home : m.result.away), 0) : null);
    const live = ms.some((m) => !m.result && m.matchday === currentDay);
    const line = (side) => {
      const slot = tieSlot(state, season, tie, side);
      const winner = tie.winnerId && tie.winnerId === slot.id;
      const out = tie.winnerId && slot.id && tie.winnerId !== slot.id;
      return h(
        'div',
        { class: `tie-team${winner ? ' is-winner' : ''}${out ? ' is-out' : ''}${slot.id ? '' : ' is-tbd'}` },
        slot.id ? teamCell(state, slot.id) : h('span', { class: 'muted' }, slot.text),
        slot.id && agg(slot.id) !== null ? h('b', { class: 'tie-score' }, agg(slot.id)) : null,
      );
    };
    const decided = tie.decidedBy && tie.decidedBy !== 'goals' && tie.decidedBy !== 'bye' ? { extra: 'Prórroga', pens: 'Penales', seed: 'Mejor sembrado' }[tie.decidedBy] : null;
    const playoffScore = playoff?.result && [tie.a, tie.b].map((id) => (playoff.homeId === id ? playoff.result.home : playoff.result.away)).join('–');
    return h('div', { class: `tie${tie.bye ? ' is-bye' : ''}${live ? ' is-live' : ''}` },
      line('a'), line('b'),
      tie.bye ? h('small', { class: 'tie-note' }, 'Pase directo') : null,
      playoff ? h('small', { class: 'tie-note' }, playoffScore ? `Desempate neutral · ${playoffScore}` : 'Desempate neutral pendiente') : null,
      decided ? h('small', { class: 'tie-note' }, `Definido por: ${decided}`) : null,
      h('div', { class: 'tie-matches' }, ms.map((m) => matchActions(state, m, m.matchday === currentDay ? simulate : null,
        rd.legs === 1 ? 'Partido' : ['Ida', 'Vuelta', 'Desempate'][m.leg - 1]))));
  };

  const roundEls = st.rounds.map((rd) => {
    const rts = tiesOf(rd.index);
    const pairs = [];
    for (let i = 0; i < rts.length; i += 2) pairs.push(rts.slice(i, i + 2));
    return h(
      'section',
      { class: `bracket-round${rd.index === lastIndex ? ' is-final' : ''}${rd.index === open ? ' is-open' : ''}`, 'aria-label': rd.name },
      h('h3', { class: 'bracket-title' }, rd.index === lastIndex ? icon('trophy', 18) : null, rd.name,
        rts.some((t) => (matchesByTie.get(t.id) || []).some((m) => !m.result && m.matchday === currentDay)) ? h('span', { class: 'br-now' }, 'En juego') : null,
        h('small', null, roundHint(rd, rd.index === lastIndex))),
      h('div', { class: 'bracket-ties' },
        pairs.map((pair) => h('div', { class: `bracket-pair${pair.length === 2 ? ' is-paired' : ''}` },
          pair.map((tie) => h('div', { class: 'tie-wrap' }, tieCard(tie, rd)))))),
    );
  });

  const bracket = h('div', { class: 'bracket' }, roundEls);
  const chips = st.rounds.map((rd) => h('button', {
    class: `br-chip${rd.index === open ? ' is-on' : ''}`,
    type: 'button',
    'aria-label': `Ver ${rd.name}`,
    onclick: (e) => {
      for (const b of e.currentTarget.parentElement.children) b.classList.toggle('is-on', b === e.currentTarget);
      for (const el of roundEls) el.classList.toggle('is-open', el === roundEls[rd.index]);
    },
  }, rd.name));

  // Tercer puesto: va aparte, debajo del cuadro (no es una ronda hacia el título).
  const thirdTie = st.third ? ties.find((t) => t.third) : null;
  const thirdEl = thirdTie ? h('section', { class: 'bracket-third', 'aria-label': 'Tercer puesto' },
    h('h3', { class: 'bracket-title' }, '🥉 Tercer puesto',
      (matchesByTie.get(thirdTie.id) || []).some((m) => !m.result && m.matchday === currentDay) ? h('span', { class: 'br-now' }, 'En juego') : null,
      h('small', null, 'Partido único en cancha neutral')),
    h('div', { class: 'tie-wrap' }, tieCard(thirdTie, st.third))) : null;
  const championId = tiesOf(lastIndex)[0]?.winnerId;
  const champion = championId && state.teams.get(championId);
  const third = season.thirdId && state.teams.get(season.thirdId);
  return h('div', { class: 'bracket-wrap' },
    champion ? h('div', { class: 'bracket-champ' }, icon('trophy', 26), h('div', null, h('small', null, 'Campeón'), h('strong', null, champion.name)),
      third ? h('div', { class: 'bracket-third-chip' }, h('small', null, '🥉 Tercero'), h('strong', null, third.name)) : null) : null,
    h('div', { class: 'br-chips' }, chips),
    h('div', { class: 'bracket-scroll' }, bracket),
    thirdEl);
}
