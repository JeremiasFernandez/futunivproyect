import { derbyBadge } from '../derbies.js';
import { h } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { emptyState, crest, link, tierBadge, showElo } from '../components.js';
import { matchLabel } from '../compParts.js';
import { icon } from '../icons.js';
import { currentMatchday } from '../../core/compQueries.js';
import { simulateMatch, manualResults } from '../../core/simulation.js';
import { openManualResult } from '../manualResult.js';
import { runBroadcast } from '../broadcast.js';
import { pinFixtureDate } from '../fixtureDate.js';
import { statNumber } from '../statsParts.js';
import { qualityPanel, qualityBadge } from '../qualityParts.js';
import { tierOf } from '../../core/selectors.js';
import { STYLES, PHILOSOPHIES, styleDuel } from '../../core/coachStyle.js';
import { matchStory } from '../../core/matchStory.js';
import { shownTeamElo, shownTeamEloDelta, expectedScore } from '../../core/elo.js';
import { scoreHero, storyCard, momentumBar, eventFeed, shootoutBoard, heroPlayerCard, statBars, eloSwing, pitchView, playerSheet } from '../matchCenter.js';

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

function injuryReport(state, report) {
  if (!report.injuries?.length) return null;
  return h('section', { class: 'panel injury-report' }, h('h2', null, 'Parte médico'),
    h('ul', { class: 'list' }, report.injuries.map((i) => h('li', null, h('b', null, `${i.minute}′ `), '🤕 ',
      link(`#/u/${state.meta.id}/person/${i.playerId}`, state.persons.get(i.playerId)?.name ?? 'Jugador'),
      ` · ${i.name} · ${i.matches === 1 ? '1 partido' : i.matches + ' partidos'} afuera`,
      h('small', { class: 'muted' }, ` (${state.teams.get(i.teamId)?.name ?? ''})`)))));
}

// Previa de un partido sin jugar: ELO, tier y cómo vienen los dos.
function previewPanel(state, match) {
  const recent = (teamId) => [...state.matches.values()].filter((m) => m.result && (m.homeId === teamId || m.awayId === teamId)).slice(-5).map((m) => {
    const mine = m.homeId === teamId ? m.result.home : m.result.away, theirs = m.homeId === teamId ? m.result.away : m.result.home;
    const pens = m.result.pens && (m.homeId === teamId ? m.result.pens.home - m.result.pens.away : m.result.pens.away - m.result.pens.home);
    const r = mine > theirs || pens > 0 ? 'G' : mine < theirs || pens < 0 ? 'P' : 'E';
    return h('a', { class: `mform-dot mform-${r}`, href: `#/u/${state.meta.id}/match/${m.id}`, title: `${state.teams.get(m.homeId)?.name} ${m.result.home}-${m.result.away} ${state.teams.get(m.awayId)?.name}` }, r);
  });
  const teams = [match.homeId, match.awayId].map((id) => state.teams.get(id));
  const elos = teams.map((t) => t.elo ?? 500);
  // La barra muestra la chance según el ELO real (sin localía), no la escala estirada de pantalla.
  const homeShare = expectedScore(elos[0], elos[1]);
  const col = (t, i) => { const form = recent(t.id); return h('div', { class: 'preview-col' },
    h('div', { class: 'preview-elo' }, tierBadge(tierOf(state, t.id), 'sm'), h('strong', null, showElo(shownTeamElo(elos[i]))), h('small', null, 'ELO')),
    h('div', { class: 'mform-dots' }, form.length ? form : h('small', { class: 'muted' }, 'Sin partidos todavía'))); };
  return h('section', { class: 'panel preview-panel' }, h('h2', null, 'La previa'),
    h('div', { class: 'preview-grid' }, col(teams[0], 0), h('span', { class: 'preview-vs' }, 'Últimos 5'), col(teams[1], 1)),
    h('div', { class: 'sb-track preview-bar', title: 'Peso de cada equipo según su ELO' },
      h('span', { class: 'sb-home is-lead', style: `--w:${homeShare * 100}%` }), h('span', { class: 'sb-away is-lead', style: `--w:${(1 - homeShare) * 100}%` })),
    h('p', { class: 'muted small' }, elos[0] === elos[1] ? 'Llegan parejos en ELO.' : `${teams[elos[0] > elos[1] ? 0 : 1].name} llega como favorito por ELO.`));
}

const fmtDelta = (d) => statNumber(Math.round(shownTeamEloDelta(d) * 10) / 10);

const TABS = [['summary', 'Resumen', 'list'], ['pitch', 'Cancha', 'pitch'], ['stats', 'Estadísticas', 'chart'], ['players', 'Jugadores', 'teams']];
const lastTab = new Map();

function matchTabs(matchId, panels) {
  let current = lastTab.get(matchId) ?? 'summary';
  const buttons = new Map();
  const bodies = new Map();
  const select = (id, focus = false) => {
    current = id; lastTab.set(matchId, id);
    for (const [key, b] of buttons) { const on = key === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; b.classList.toggle('is-active', on); if (on && focus) b.focus(); }
    for (const [key, body] of bodies) body.hidden = key !== id;
  };
  const bar = h('div', { class: 'mtabs', role: 'tablist', 'aria-label': 'Secciones del partido' }, TABS.map(([id, label, ic], i) => {
    const b = h('button', { type: 'button', role: 'tab', id: `mtab-${id}`, 'aria-controls': `mpanel-${id}`, class: 'mtab',
      onclick: () => select(id),
      onkeydown: (e) => { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; e.preventDefault(); select(TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length][0], true); } },
    icon(ic, 18), h('span', null, label));
    buttons.set(id, b); return b;
  }));
  const content = TABS.map(([id]) => { const body = h('div', { class: 'mpanel', role: 'tabpanel', id: `mpanel-${id}`, 'aria-labelledby': `mtab-${id}` }, panels[id]); bodies.set(id, body); return body; });
  select(current);
  return [bar, content];
}

export function matchView(id) {
  const state = app.session.state;
  const match = state.matches.get(id);
  if (!match) return universeShell({ active: 'comps', content: emptyState('Partido no disponible', 'Volvé a competiciones para consultar el fixture.', link(`#/u/${state.meta.id}/comps`, 'Volver a competiciones'), 'pitch') });
  const season = state.seasons.get(match.seasonId);
  const comp = state.competitions.get(season.competitionId);
  const result = match.result;
  const report = match.report;
  const names = new Map([match.homeId, match.awayId].map((tid) => [tid, state.teams.get(tid)?.name]));
  const story = result && report ? matchStory(match, names) : null;
  const canPlay = !result && match.matchday === currentMatchday(state, season);
  const label = matchLabel(season, match) ?? `Fecha ${match.matchday}`;
  const host = h('div', { class: 'broadcast-host' });
  const play = h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => {
    pinFixtureDate(state.meta.id, season.id, match.matchday);
    runBroadcast({ host, button: play, title: label,
      execute: (s) => [simulateMatch(s, id)],
      onFinish: () => app.refresh().then(() => document.getElementById('match-heading')?.focus({ preventScroll: true })),
    });
  } }, icon('play', 20), 'Simular partido');
  const manual = manualResults(state) ? h('button', { class: 'btn btn-lg', type: 'button', onclick: () => {
    pinFixtureDate(state.meta.id, season.id, match.matchday);
    openManualResult(id, { onDone: () => app.refresh() });
  } }, icon('edit', 20), 'Cargar resultado') : null;
  const back = h('a', { class: 'text-link hero-back', href: `#/u/${state.meta.id}/season/${season.id}/fixture`,
    onclick: () => pinFixtureDate(state.meta.id, season.id, match.matchday) }, '‹ Volver al fixture');
  const badges = [derbyBadge(state, match), match.neutral ? h('span', { class: 'chip chip-neutral' }, 'Cancha neutral') : null,
    result ? qualityBadge(state, match, { size: 'md', label: true }) : null,
    report?.manual ? h('span', { class: 'chip', title: 'El resultado se cargó a mano' }, '✍️ Cargado a mano') : null,
    Number.isFinite(report?.attendance) ? h('span', { class: 'chip hero-crowd' }, '👥 ', statNumber(report.attendance)) : null].filter(Boolean);
  const actions = canPlay ? h('div', { class: 'match-detail-play' }, play, manual)
    : !result ? h('p', { class: 'muted hero-note' }, 'Disponible cuando sea la fecha actual.')
    : !report ? h('p', { class: 'muted hero-note' }, 'Este resultado se registró sin un informe de simulación.') : null;
  const hero = scoreHero(state, match, { label, compName: [comp?.name, season.label].filter(Boolean).join(' · '), story, host, actions, extras: { back, badges } });
  const [home, away] = report?.sides ?? [];
  const departures = report?.coachDepartures?.map((c) => h('p', { class: 'callout callout-warn' }, `${c.name} ${c.reason === 'resigned' ? 'renunció al cargo de DT de' : 'fue despedido como DT de'} ${names.get(c.teamId) ?? ''}.`));
  const panels = report ? {
    summary: [
      storyCard(story),
      h('div', { class: 'mc-grid' },
        h('section', { class: 'panel mc-timeline' }, h('h2', null, 'Minuto a minuto'), momentumBar(report, match.homeId), eventFeed(report, match.homeId), shootoutBoard(state, report, match.homeId), departures),
        h('div', { class: 'mc-side' },
          heroPlayerCard(state, report),
          h('section', { class: 'panel mc-quick' }, h('h2', null, 'En números'), statBars(home, away, ['possession', 'xg', 'shots', 'onTarget']),
            h('button', { class: 'btn btn-small btn-ghost', type: 'button', onclick: () => document.getElementById('mtab-stats')?.click() }, 'Ver todas', icon('arrow', 16))),
          injuryReport(state, report))),
      qualityPanel(state, match), tacticsPanel(state, report)],
    pitch: h('section', { class: 'panel mpitch-panel' }, h('h2', null, 'Formaciones y notas'), pitchView(state, report, match.homeId)),
    stats: h('section', { class: 'panel mc-stats' }, h('h2', null, 'Estadísticas del partido'),
      h('div', { class: 'mc-stats-head' }, crest(state, state.teams.get(home.teamId), 'sm'), h('span', null, home.name), h('span', null, away.name), crest(state, state.teams.get(away.teamId), 'sm')),
      statBars(home, away), eloSwing(home, away),
      report.rivalry?.type ? h('p', { class: 'derby-elo derby-elo-note muted small' }, `Clásico: ELO de clubes ×${report.rivalry.factor} · Local ${fmtDelta(report.rivalry.delta)} / visitante ${fmtDelta(-report.rivalry.delta)} · Variación local sin clásico ${fmtDelta(report.rivalry.base)}`) : null),
    players: report.sides.map((side) => playerSheet(state, side)),
  } : null;
  return universeShell({ active: 'comps', content: [
    h('div', { class: 'match-detail match-center' }, hero, panels ? matchTabs(id, panels) : result ? qualityPanel(state, match) : previewPanel(state, match)),
  ] });
}
