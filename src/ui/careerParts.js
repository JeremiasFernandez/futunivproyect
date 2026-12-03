import { orderedHonors } from '../core/prestige.js';
import { stars } from '../core/importance.js';
import { seasonCards,evolutionView } from './playerTimeline.js';
import { categories, picker, marquee, blank } from './sportsDesk.js';
import { settings } from './settings.js';
import { clubHistoryView } from './clubHistory.js';
import { careerView } from './careerView.js';
import { h } from './dom.js';
import { link } from './components.js';
import { icon } from './icons.js';
import { historyTable, metricTable, PLAYER_METRICS, TEAM_METRICS, statNumber, statsEntityLink, seasonLink } from './statsParts.js';
import { playerCareer, teamCareer } from '../core/history.js';
import { ROLES } from '../core/constants.js';

const venueNames = { home: 'Local', away: 'Visitante', neutral: 'Cancha neutral' };
const matchLink = (state, match) => link(`#/u/${state.meta.id}/match/${match.id}`, `Fecha ${match.matchday}`);
const compLink = (state, id) => link(`#/u/${state.meta.id}/comp/${id}/stats`, state.competitions.get(id)?.name ?? 'Competición');
const step = (log) => Number.isFinite(log?.eloBefore) && Number.isFinite(log?.eloAfter)
  ? `${statNumber(log.eloBefore)} → ${statNumber(log.eloAfter)}` : '—';
const section = (title, content) => h('section', { class: 'panel career-section' }, h('h2', null, title), content);
const noEntries = (text) => h('p', { class: 'muted' }, text);
const usedMetrics = (metrics, keys) => metrics.filter(([key]) => keys.includes(key));

function palmares(state, titles, showTeam) {
  return h('section', { class: 'panel career-honors' }, h('div', { class: 'career-honors-head' },
    icon('trophy', 26), h('h2', null, 'Palmarés'), h('strong', null, titles.length, titles.length === 1 ? ' título' : ' títulos')),
    titles.length ? h('ul', null, (showTeam?titles.map(season=>({season})):orderedHonors(state,titles)).map(({season,importance}) => h('li', null, showTeam?null:h('small',{class:'imp-stars',title:importance.label},stars(importance.level)+' · '), seasonLink(state, season),
      showTeam ? [' · ', statsEntityLink(state, season.championId, 'teams')] : null))) : noEntries('Todavía no hay títulos.'));
}

function evolutionTable(headers, rows) {
  const latest = (limit) => historyTable(headers, rows.slice(0, limit));
  if (!rows.length) return noEntries('Todavía no hay partidos registrados.');
  if (rows.length <= 20) return latest(rows.length);
  return [latest(20), h('details', { class: 'career-more', ontoggle: (event) => {
    const el = event.currentTarget;
    if (el.open && el.children.length === 1) el.append(historyTable(headers, rows.slice(20)));
  } }, h('summary', null, `Ver otros ${rows.length - 20} partidos`))];
}

export function playerCareerPanel(state, id) {
  if (settings.statistics !== 'compact') return careerView(state, id);
  const career = playerCareer(state, id);
  const bySeason = career.bySeason.map((row) => ({ ...row, season: row.logs[0].season }));
  const breakdown = PLAYER_METRICS.filter(([key])=>key!=='media');
  const totalCols = breakdown;
  return [
    palmares(state, career.titles, true),
    section('Estadísticas de carrera', [
      metricTable(career.totals.played ? [career.totals] : [], totalCols, () => 'Total'),
      career.totals.detailedMatches < career.totals.played ? noEntries('El xG y los tiros al arco individuales están disponibles desde la Etapa 4.') : null,
    ]),
    section('Rendimiento por club', metricTable(career.byTeam, breakdown, (row) => statsEntityLink(state, row.id, 'teams'), { label: 'Club' })),
    section('Temporadas',seasonCards(state,career)),
    section('Rendimiento por competición', metricTable(career.byCompetition, breakdown, (row) => compLink(state, row.id), { label: 'Competición' })),
    section('Evolución',evolutionView(state,career,id)),
  ];
}

export function teamCareerPanel(state, id) {
  const career = teamCareer(state, id);
  if (settings.statistics !== 'compact') return clubHistoryView(state, id, career);
  const venueColumns = usedMetrics(TEAM_METRICS, ['played', 'won', 'drawn', 'lost', 'gf', 'ga', 'gd', 'points', 'cleanSheets', 'possession']);
  const clubRecords = career.records.flatMap(([label, result]) => {
    const last = Array.isArray(result) ? result.at(-1) : result;
    if (!last) return [];
    return [[label, Array.isArray(result) ? `${result.length} partidos` : `${result.gf}–${result.ga}`, seasonLink(state, last.season), matchLink(state, last.match)]];
  });
  return [
    palmares(state, career.titles, false),
    section('Estadísticas históricas', metricTable(career.totals.played ? [career.totals] : [], TEAM_METRICS, () => 'Total')),
    section('Rendimiento por localía', metricTable(career.venues, venueColumns, (row) => venueNames[row.id], { label: 'Localía' })),
    section('Rendimiento por competición', metricTable(career.byCompetition, TEAM_METRICS, (row) => compLink(state, row.id), { label: 'Competición' })),
    section('Temporadas disputadas', career.seasons.length ? historyTable(['Edición', 'Resultado', ...TEAM_METRICS.map(([, label]) => label)],
      career.seasons.map(({ season, outcome, totals }) => [seasonLink(state, season), outcome, ...TEAM_METRICS.map(([key]) => statNumber(totals[key]))]))
      : noEntries('Todavía no disputó temporadas.')),
    section('Ascensos y descensos', career.movements.length ? historyTable(['Movimiento', 'Desde', 'Hacia'],
      career.movements.map((row) => [row.type, seasonLink(state, row.origin), seasonLink(state, row.dest)]))
      : noEntries('Los movimientos aparecen cuando el club disputa la nueva edición de la liga de destino.')),
    section('Récords del club', clubRecords.length ? historyTable(['Récord', 'Marca', 'Temporada', 'Partido'], clubRecords)
      : noEntries('Los primeros récords aparecen al jugar.')),
    section('Evolución de ELO e historial de partidos', evolutionTable(['Partido', 'Temporada', 'Rival', 'Localía', 'Marcador', 'ELO antes y después'],
      career.evolution.map((log) => [matchLink(state, log.match), seasonLink(state, log.season), statsEntityLink(state, log.opponentId, 'teams'),
        venueNames[log.location], `${log.gf}–${log.ga}`, step(log.side)]))),
    section('Jugadores y directores técnicos', career.members.length ? historyTable(['Integrante', 'Rol', 'PJ en esta etapa', 'Estado'],
      career.members.map((stint) => [statsEntityLink(state, stint.personId, 'players'), ROLES[stint.role].label, stint.appearances,
        stint.toSeq == null ? 'Actualmente en el club' : stint.endReason === 'dismissed' ? 'Despedido' : stint.endReason === 'resigned' ? 'Renunció' : 'Etapa finalizada']))
      : noEntries('Todavía no hay integrantes registrados.')),
  ];
}
