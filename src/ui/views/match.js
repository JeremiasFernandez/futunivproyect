import { mediaBadge } from '../components.js';
import { derbyBadge } from '../derbies.js';
import { h } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { emptyState, crest, link } from '../components.js';
import { matchLabel } from '../compParts.js';
import { icon } from '../icons.js';
import { ROLES } from '../../core/constants.js';
import { currentMatchday } from '../../core/compQueries.js';
import { simulateMatch } from '../../core/simulation.js';
import { EVENT_TEXT } from '../matchPlayback.js';
import { runBroadcast } from '../broadcast.js';
import { pinFixtureDate } from '../fixtureDate.js';
import { bestOf } from '../../core/history.js';
import { statNumber } from '../statsParts.js';
import { qualityPanel } from '../qualityParts.js';
import { STYLES, PHILOSOPHIES, styleDuel } from '../../core/coachStyle.js';
const metrics = [
  ['Posesión', 'possession', '%'], ['Tiros', 'shots'], ['Tiros al arco', 'onTarget'], ['Goles esperados (xG)', 'xg'],
  ['Faltas', 'fouls'], ['Córners', 'corners'], ['Atajadas', 'saves'], ['Distancia recorrida', 'distanceKm', ' km'],
];
const decimal = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const eloText = (p) => `${decimal.format(p.eloBefore)} → ${decimal.format(p.eloAfter)}`;

function statsTable(home, away, attendance) {
  return h('section', { class: 'panel' }, h('h2', null, 'Estadísticas del partido'),
    Number.isFinite(attendance) ? h('p', { class: 'muted' }, 'Público · ', statNumber(attendance), ' espectadores') : null,
    h('div', { class: 'table-wrap' }, h('table', { class: 'match-stats' },
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, home.name), h('th', { scope: 'col' }, 'Estadística'), h('th', { scope: 'col' }, away.name))),
      h('tbody', null, metrics.map(([label, key, suffix = '']) => h('tr', null,
        h('td', null, Number.isFinite(home.stats[key]) ? statNumber(home.stats[key]) + suffix : '—'), h('th', { scope: 'row' }, label),
        h('td', null, Number.isFinite(away.stats[key]) ? statNumber(away.stats[key]) + suffix : '—'))),
      h('tr', null, h('td', null, eloText(home)), h('th', { scope: 'row' }, 'ELO'), h('td', null, eloText(away)))))));
}

// La pizarra: qué estilo eligió cada DT y quién ganó el piedra, papel o tijera.
function tacticsPanel(state, report) {
  const [home, away] = report.sides;
  if (!home?.style || !away?.style) return null;
  const duel = styleDuel(home.style, away.style);
  const card = (side) => h('div', { class: 'tactic-side' + (styleDuel(side.style, (side === home ? away : home).style) > 0 ? ' is-winner' : '') },
    h('span', { class: 'tactic-emoji', 'aria-hidden': 'true' }, STYLES[side.style].emoji),
    h('strong', null, STYLES[side.style].label), h('small', null, side.name),
    side.philo ? h('small', { class: 'muted' }, `${PHILOSOPHIES[side.philo].emoji} ${PHILOSOPHIES[side.philo].label}`) : null);
  const text = duel === 0 ? 'Mismo planteo: nadie sacó ventaja en la pizarra.'
    : `${(duel > 0 ? home : away).coach?.name ?? 'El DT'} ganó la pulseada táctica: ${STYLES[(duel > 0 ? home : away).style].label.toLowerCase()} le gana a ${STYLES[(duel > 0 ? away : home).style].label.toLowerCase()}.`;
  return h('section', { class: 'panel tactics-panel' }, h('h2', null, 'La pizarra'),
    h('div', { class: 'tactic-duel' }, card(home), h('span', { class: 'tactic-vs' }, 'vs'), card(away)),
    h('p', { class: 'muted small' }, text));
}

function playerTable(state, side) {
  const columns = ['Jugador', 'Minutos', 'Nota', 'Goles', 'Asist.', 'xG', 'Tiros', 'Al arco', 'Atajadas', 'Entradas', 'Faltas', 'TA', 'TR', 'Media'];
  return h('section', { class: 'panel' }, h('h2', null, side.name),
    side.coach ? h('p', { class: 'muted' }, 'DT · ', link(`#/u/${state.meta.id}/person/${side.coach.id}`, side.coach.name), side.style ? ` · ${STYLES[side.style].emoji} ${STYLES[side.style].label}` : '', side.philo ? ` (${PHILOSOPHIES[side.philo].emoji} ${PHILOSOPHIES[side.philo].label})` : '') : null,
    h('div', { class: 'table-wrap' }, h('table', { class: 'match-stats player-match-stats' },
      h('thead', null, h('tr', null, columns.map((label) => h('th', { scope: 'col' }, label)))),
      h('tbody', null, side.players.map((p) => h('tr', null,
        h('th', { scope: 'row' }, link(`#/u/${state.meta.id}/person/${p.id}`, p.name), h('small', { class: 'muted' }, ROLES[p.role].label)),
        [p.minutes, decimal.format(p.rating), p.goals, p.assists, statNumber(p.xg), p.shots, statNumber(p.onTarget), p.saves, p.tackles,
          p.fouls, p.yellows, Number(!!p.red), p.mediaAfter ? mediaBadge(p.mediaAfter) : '—'].map((value) => h('td', null, value))))))));
}

function matchTimeline(report) {
  const names = new Map(report.sides.flatMap((side) => [[side.teamId, side.name], ...side.players.map((p) => [p.id, p.name])]));
  const eventList = (events) => h('ol', { class: 'match-events' }, events.map((e) => h('li', null,
    h('b', null, e.kick ? `Tiro ${e.kick}` : `${e.minute}′`),
    h('span', null, `${EVENT_TEXT[e.type]} · ${names.get(e.playerId)}`, e.assistId ? ` (asistencia de ${names.get(e.assistId)})` : e.saved ? ' (atajado)' : '', h('small', { class: 'muted' }, names.get(e.teamId))))));
  const regular = report.events.filter((e) => !e.kick);
  const shootout = report.events.filter((e) => e.kick);
  return h('section', { class: 'panel' }, h('h2', null, 'Acontecimientos'),
    regular.length ? eventList(regular) : h('p', { class: 'muted' }, 'Sin goles, penales ni tarjetas.'),
    shootout.length ? [h('h3', null, 'Tanda de penales'), eventList(shootout)] : null,
    report.coachDepartures.map((c) => h('p', { class: 'callout callout-warn' }, `${c.name} ${c.reason === 'resigned' ? 'renunció al cargo de DT de' : 'fue despedido como DT de'} ${names.get(c.teamId)}.`)));
}

function injuryReport(state, report) {
  if (!report.injuries?.length) return null;
  return h('section', { class: 'panel injury-report' }, h('h2', null, 'Parte médico'),
    h('ul', { class: 'list' }, report.injuries.map((i) => h('li', null, h('b', null, `${i.minute}′ `), '🤕 ',
      link(`#/u/${state.meta.id}/person/${i.playerId}`, state.persons.get(i.playerId)?.name ?? 'Jugador'),
      ` · ${i.name} · ${i.matches === 1 ? '1 partido' : i.matches + ' partidos'} afuera`,
      h('small', { class: 'muted' }, ` (${state.teams.get(i.teamId)?.name ?? ''})`)))));
}

export function matchView(id) {
  const state = app.session.state;
  const match = state.matches.get(id);
  if (!match) return universeShell({ active: 'comps', content: emptyState('Partido no disponible', 'Volvé a competiciones para consultar el fixture.', link(`#/u/${state.meta.id}/comps`, 'Volver a competiciones'), 'pitch') });
  const season = state.seasons.get(match.seasonId);
  const teams = [match.homeId, match.awayId].map((teamId) => state.teams.get(teamId));
  const result = match.result;
  const report = match.report;
  const figures = report ? bestOf(report.sides.flatMap((side) => side.players), 'rating') : [];
  const canPlay = !result && match.matchday === currentMatchday(state, season);
  const team = (t) => h('a', { class: 'detail-team', href: `#/u/${state.meta.id}/team/${t.id}` }, crest(state, t, 'lg'), h('strong', null, t.name));
  const host = h('div', { class: 'broadcast-host' });
  const play = h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => {
    pinFixtureDate(state.meta.id, season.id, match.matchday);
    runBroadcast({ host, button: play, title: matchLabel(season, match) ?? `Fecha ${match.matchday}`,
      execute: (s) => [simulateMatch(s, id)],
      onFinish: () => app.refresh().then(() => document.getElementById('match-heading')?.focus({ preventScroll: true })),
    });
  } }, icon('play', 20), 'Simular partido');
  return universeShell({ active: 'comps', content: [
    h('section', { class: 'panel match-detail' },
      h('a', { class: 'text-link', href: `#/u/${state.meta.id}/season/${season.id}/fixture`,
        onclick: () => pinFixtureDate(state.meta.id, season.id, match.matchday) }, '‹ Volver al fixture'),
      h('h1', { id: 'match-heading', tabindex: '-1' }, matchLabel(season, match) ?? `Fecha ${match.matchday}`),
      derbyBadge(state,match),
      report?.rivalry?.type?h('p',{class:'derby-elo'},'ELO de clubes ×'+report.rivalry.factor+' · Local '+report.rivalry.delta+' / visitante '+(-report.rivalry.delta)+' · Variación local sin clásico '+report.rivalry.base):null,
      match.neutral ? h('span', { class: 'chip chip-neutral' }, 'Cancha neutral') : null,
      host,
      h('div', { class: 'detail-score' }, team(teams[0]), h('div', { class: 'match-score' },
        h('span', { class: 'score' }, result ? `${result.home} – ${result.away}` : 'VS'),
        result?.extraTime ? h('small', null, report ? `90′ · ${report.regular.home}–${report.regular.away} · Prórroga` : 'Prórroga') : null,
        result?.pens ? h('small', null, `Penales ${result.pens.home}–${result.pens.away}`) : null), team(teams[1])),
      canPlay ? h('div', { class: 'match-detail-play' }, play) : !result ? h('p', { class: 'muted' }, 'Disponible cuando sea la fecha actual.') : !report ? h('p', { class: 'muted' }, 'Este resultado se registró sin un informe de simulación.') : null),
    result ? qualityPanel(state, match) : null,
    report ? [
      figures.length ? h('section', { class: 'panel career-honors' }, h('h2', null, figures.length > 1 ? 'Figuras del partido' : 'Figura del partido'),
        figures.map((p, i) => [i ? ' · ' : '', link(`#/u/${state.meta.id}/person/${p.id}/history`, p.name), ` · ${statNumber(p.rating)}`])) : null,
      matchTimeline(report), injuryReport(state, report), tacticsPanel(state, report), statsTable(...report.sides, report.attendance), report.sides.map((side) => playerTable(state, side)),
    ] : null,
  ] });
}
