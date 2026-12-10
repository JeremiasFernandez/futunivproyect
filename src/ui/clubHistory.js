import { shownTeamElo } from '../core/elo.js';
import { yearOf } from '../core/years.js';
import { clubCoachHistory } from './coachCareerView.js';
import { h, replace } from './dom.js';
import { crest, avatar, link, ROLE_SHORT, posClass } from './components.js';
import { icon } from './icons.js';
import { seasonLink } from './statsParts.js';
import { gradeColor } from './playerTimeline.js';
import { seriesChart } from './pointsChart.js';
import { seasonTitles, countedTitles } from '../core/titles.js';
import { orderedHonors } from '../core/prestige.js';
import { stars, gloryOf, titlesByLevel } from '../core/importance.js';
import { trophyCup, levelSummary } from './trophyParts.js';
import { positionColor } from '../core/deskMetrics.js';
import { seasonStandings } from '../core/compQueries.js';
import { historyIndex, groupHistory, playerTotals } from '../core/statistics.js';
import { isCoach, isPlayerRole } from '../core/constants.js';
import { clubLifeEnabled, CLUB_DNA, CLUB_ERAS } from '../core/clubTraits.js';

// ---------- Historia del club ----------
// Una sola pestaña con tres secciones: Leyenda (números, momentos, vitrina y cómo juega),
// Trayectoria (épocas, gráfico y temporada por temporada) e Ídolos (once histórico, líderes, plantel y DT).

const fmt = (n, d = 0) => (Number.isFinite(n) ? n.toLocaleString('es-AR', { maximumFractionDigits: d }) : '—');
const fixed = (n, d = 1) => (Number.isFinite(n) ? n.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const pct = (a, b) => (b ? (100 * a) / b : null);
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
const matchHref = (state, m) => `#/u/${state.meta.id}/match/${m.id}`;
const personHref = (state, id) => `#/u/${state.meta.id}/person/${id}`;
const RES = { win: ['G', 'is-win', 'Victoria'], draw: ['E', 'is-draw', 'Empate'], loss: ['P', 'is-loss', 'Derrota'] };
const VENUES = [['home', 'De local', '🏟️'], ['away', 'De visitante', '🚌'], ['neutral', 'Cancha neutral', '⚖️']];

function wdl(t, { big = false } = {}) {
  if (!t?.played) return h('div', { class: 'ch-wdl is-empty' });
  return h('div', { class: `ch-wdl${big ? ' is-big' : ''}`, title: `${t.won} G · ${t.drawn} E · ${t.lost} P` },
    [['won', t.won], ['drawn', t.drawn], ['lost', t.lost]].map(([k, v]) => h('i', { class: k, style: `flex:${v}` }, big && v ? h('span', null, v) : null)));
}

function grade(n) {
  return h('span', { class: `ch-grade grade-${gradeColor(n)}` }, Number.isFinite(n) ? fixed(n, 2) : '—');
}

const empty = (emoji, title, text) => h('div', { class: 'ch-empty' }, h('span', { 'aria-hidden': 'true' }, emoji), h('strong', null, title), text ? h('small', null, text) : null);

// ---------- Datos ----------
function buildData(state, id, career) {
  const team = state.teams.get(id);
  const comp = (s) => state.competitions.get(s.competitionId);
  const finalPlace = (s) => {
    if (s.status !== 'finished') return null;
    if (s.championId === id) return 1;
    if (comp(s)?.kind === 'league') return seasonStandings(state, s).find((r) => r.teamId === id)?.position ?? null;
    return career.seasons.find((r) => r.season === s)?.outcome === 'Subcampeón' ? 2 : null;
  };
  const chrono = career.evolution.slice().reverse(); // del primero al último
  const index = historyIndex(state);
  const playerLogs = chrono.flatMap((l) => (index.byMatch.get(l.match.id)?.players ?? []).filter((p) => p.teamId === id));
  const players = groupHistory(playerLogs, (l) => l.player.id, playerTotals).map((row) => {
    const roles = new Map();
    for (const l of row.logs) roles.set(l.player.role, (roles.get(l.player.role) ?? 0) + 1);
    return { ...row, role: [...roles].sort((a, b) => b[1] - a[1])[0]?.[0], seasons: new Set(row.logs.map((l) => l.season.id)).size,
      current: career.members.some((m) => m.personId === row.id && m.toSeq == null && isPlayerRole(m.role)) };
  });
  const elos = chrono.map((l) => l.side?.eloAfter).filter(Number.isFinite).map(shownTeamElo);
  const peakLog = chrono.reduce((best, l) => (Number.isFinite(l.side?.eloAfter) && (!best || l.side.eloAfter > best.side.eloAfter) ? l : best), null);
  const places = career.seasons.map((r) => finalPlace(r.season)).filter(Number.isFinite);
  return { team, comp, finalPlace, chrono, players, elos, peakLog, places, firstSeason: career.seasons.at(-1)?.season ?? null };
}

// ---------- Portada ----------
function hero(state, career, d) {
  const t = career.totals;
  const club = clubLifeEnabled(state) ? d.team.club : null;
  const era = club ? CLUB_ERAS[club.era] : null;
  const seasons = new Set(career.seasons.map((r) => yearOf(r.season))).size;
  const figures = [
    ['Partidos', fmt(t.played), t.played ? `${fmt(t.won)} G · ${fmt(t.drawn)} E · ${fmt(t.lost)} P` : 'todavía ninguno'],
    ['Efectividad', t.played ? `${fixed(pct(t.won * 3 + t.drawn, t.played * 3), 0)} %` : '—', t.played ? `${fixed(pct(t.won, t.played), 0)} % de victorias` : ''],
    ['Goles', fmt(t.gf), `${fmt(t.ga)} en contra · ${t.gd > 0 ? '+' : ''}${fmt(t.gd)}`],
    ['ELO', fmt(d.elos.at(-1) ?? shownTeamElo(d.team.elo)), d.peakLog ? `pico ${fmt(shownTeamElo(d.peakLog.side.eloAfter))}` : 'sin partidos'],
    ['Mejor puesto', d.places.length ? `${Math.min(...d.places)}.º` : '—', plural(seasons, 'temporada', 'temporadas')],
  ];
  return h('header', { class: 'ch-hero' },
    h('div', { class: 'ch-hero-crest', 'aria-hidden': 'true' }, crest(state, d.team, 'xl')),
    h('div', { class: 'ch-hero-main' },
      h('p', { class: 'ch-kicker' }, d.firstSeason ? `Historia desde el Año ${yearOf(d.firstSeason)} · ${state.competitions.get(d.firstSeason.competitionId)?.name ?? ''} ${d.firstSeason.label}` : 'Historia del club'),
      h('h2', null, d.team.name),
      h('div', { class: 'ch-tags' },
        era ? h('span', { class: `life-chip era-${club.era}`, title: era.text }, h('b', null, era.emoji), era.label) : null,
        (club?.dna ?? []).map((k) => h('span', { class: 'life-chip dna-chip', title: CLUB_DNA[k].text }, h('b', null, CLUB_DNA[k].emoji), CLUB_DNA[k].label))),
      career.titles.length ? levelSummary(titlesByLevel(state, career.titles)) : null),
    h('div', { class: `ch-trophy-count tier-${titlesByLevel(state, career.titles)[0]?.imp.level ?? 3}`, title: 'Títulos y gloria' },
      trophyCup(titlesByLevel(state, career.titles)[0]?.imp.level ?? 3, { size: 'md' }),
      h('strong', null, fmt(career.titles.length)), h('small', null, career.titles.length === 1 ? 'título' : 'títulos'),
      career.titles.length ? h('span', { class: 'ch-glory', title: 'Gloria: Menor 1, Común 2, Importante 4, Grande 8, Máxima 15' }, `${fmt(gloryOf(state, career.titles))} de gloria`) : null),
    h('dl', { class: 'ch-figures' }, figures.map(([k, v, s]) => h('div', null, h('dt', null, k), h('dd', null, v), h('small', null, s)))),
    wdl(t, { big: true }));
}

// ---------- Leyenda ----------
function moment(kicker, emoji, value, rest, foot) {
  return h('article', { class: 'ch-moment' }, h('span', { class: 'ch-moment-art', 'aria-hidden': 'true' }, emoji),
    h('small', null, kicker), h('strong', null, value), rest ? h('div', { class: 'ch-moment-line' }, rest) : null, foot ? h('div', { class: 'ch-moment-foot' }, foot) : null);
}

const vs = (state, log) => [crest(state, state.teams.get(log.opponentId), 'sm'), h('span', null, `vs ${state.teams.get(log.opponentId)?.name ?? '?'}`),
  h('a', { class: `ch-score ${RES[log.outcome][1]}`, href: matchHref(state, log.match) }, `${log.gf}–${log.ga}`)];

function moments(state, career, d) {
  const logs = d.chrono;
  if (!logs.length) return null;
  const best = logs.reduce((b, l) => (l.gf - l.ga > (b ? b.gf - b.ga : 0) ? l : b), null);
  const worst = logs.reduce((b, l) => (l.ga - l.gf > (b ? b.ga - b.gf : 0) ? l : b), null);
  const streak = (name) => career.records.find(([n]) => n === name)?.[1];
  const wins = streak('Racha de victorias'), unbeaten = streak('Racha invicta');
  // La mejor temporada se mide en ligas (en una copa corta un 100 % es fácil); si no hay, cualquier torneo.
  const done = career.seasons.filter((r) => r.season.status === 'finished' && r.totals.played >= 3);
  const leagues = done.filter((r) => d.comp(r.season)?.kind === 'league' && r.totals.played >= 6);
  const finished = leagues.length ? leagues : done;
  const top = finished.reduce((b, r) => {
    const v = pct(r.totals.won * 3 + r.totals.drawn, r.totals.played * 3);
    return !b || v > b.v ? { r, v } : b;
  }, null);
  const range = (arr) => (arr?.length ? seasonLink(state, arr.at(-1).season) : null);
  return h('div', { class: 'ch-moments' },
    best ? moment('La goleada más grande', '💥', `+${best.gf - best.ga}`, vs(state, best), seasonLink(state, best.season)) : null,
    worst ? moment('La noche más negra', '🌧️', `−${worst.ga - worst.gf}`, vs(state, worst), seasonLink(state, worst.season)) : null,
    Array.isArray(wins) && wins.length > 1 ? moment('Racha ganadora', '🔥', plural(wins.length, 'triunfo', 'triunfos'), h('span', null, 'seguidos'), range(wins)) : null,
    Array.isArray(unbeaten) && unbeaten.length > 1 ? moment('Racha invicta', '🛡️', plural(unbeaten.length, 'partido', 'partidos'), h('span', null, 'sin perder'), range(unbeaten)) : null,
    top ? moment('La mejor temporada', '⭐', `${fixed(top.v, 0)} %`, h('span', null, `${top.r.outcome} · ${top.r.totals.won} G ${top.r.totals.drawn} E ${top.r.totals.lost} P`), seasonLink(state, top.r.season)) : null,
    d.peakLog ? moment('Pico de ELO', '🚀', fmt(shownTeamElo(d.peakLog.side.eloAfter)), vs(state, d.peakLog), seasonLink(state, d.peakLog.season)) : null);
}

function cabinet(state, career, d) {
  const groups = new Map();
  for (const { season, importance: imp } of orderedHonors(state, career.titles)) {
    const key = season.competitionId + '|' + (season.tournament ?? '');
    if (!groups.has(key)) groups.set(key, { name: (d.comp(season)?.name ?? 'Copa') + (season.tournament ? ` · ${season.tournament}` : ''), imp, seasons: [] });
    groups.get(key).seasons.push(season);
  }
  const ups = career.movements;
  return h('section', { class: 'ch-panel ch-cabinet' },
    h('div', { class: 'ch-panel-head' }, h('h3', null, 'Vitrina'), h('small', null, `${plural(career.titles.length, 'título', 'títulos')} · ${fmt(gloryOf(state, career.titles))} de gloria`)),
    groups.size ? h('div', { class: 'ch-shelf' }, [...groups.values()].map((g) => h('article', { class: `ch-trophy tier-${g.imp.level}` },
      trophyCup(g.imp.level, { count: g.seasons.length, size: g.imp.level === 5 ? 'lg' : 'md' }),
      h('span', { class: 'tier-label' }, g.imp.label), h('strong', null, g.name), h('small', { class: 'imp-stars', title: g.imp.label }, stars(g.imp.level)),
      h('div', { class: 'ch-trophy-years' }, g.seasons.map((s) => link(`#/u/${state.meta.id}/season/${s.id}/stats`, `Año ${yearOf(s)}`))))))
      : empty('🫙', 'La vitrina espera su primera copa', 'Los títulos aparecen al cerrar cada torneo.'),
    ups.length ? h('div', { class: 'ch-moves' }, ups.map((m) => h('span', { class: `ch-move ${m.type === 'Ascenso' ? 'is-up' : 'is-down'}` },
      m.type === 'Ascenso' ? '⬆️' : '⬇️', ` ${m.type} · `, seasonLink(state, m.dest)))) : null);
}

function howItPlays(state, career, d) {
  const venues = VENUES.map(([k, label, emoji]) => [career.venues.find((v) => v.id === k), label, emoji]).filter(([v]) => v?.played);
  const comps = career.byCompetition.slice().sort((a, b) => b.played - a.played);
  const titlesBy = (cid) => career.titles.filter((s) => s.competitionId === cid).length;
  const recent = d.chrono.slice(-10);
  return h('div', { class: 'ch-split' },
    h('section', { class: 'ch-panel' }, h('div', { class: 'ch-panel-head' }, h('h3', null, 'Dónde se hace fuerte')),
      venues.length ? venues.map(([v, label, emoji]) => h('div', { class: 'ch-bar-row' },
        h('span', { class: 'ch-bar-label' }, h('span', null, h('b', { 'aria-hidden': 'true' }, emoji), label), h('small', null, `${v.played} PJ · ${v.gf}–${v.ga}`)),
        wdl(v), h('strong', null, `${fixed(pct(v.won, v.played), 0)} %`))) : empty('🏟️', 'Sin partidos todavía'),
      recent.length ? [h('h4', { class: 'ch-sub' }, 'Últimos 10 partidos'), h('div', { class: 'ch-form' }, recent.map((l) =>
        h('a', { class: `ch-form-chip ${RES[l.outcome][1]}`, href: matchHref(state, l.match), title: `${RES[l.outcome][2]} ${l.gf}–${l.ga} vs ${state.teams.get(l.opponentId)?.name ?? ''}` }, RES[l.outcome][0])))] : null),
    h('section', { class: 'ch-panel' }, h('div', { class: 'ch-panel-head' }, h('h3', null, 'Por competición')),
      comps.length ? comps.map((c) => h('div', { class: 'ch-bar-row' },
        h('span', { class: 'ch-bar-label' }, link(`#/u/${state.meta.id}/comp/${c.id}/stats`, state.competitions.get(c.id)?.name ?? 'Competición'),
          h('small', null, `${c.played} PJ · ${c.gf}–${c.ga}${titlesBy(c.id) ? ` · 🏆 ${titlesBy(c.id)}` : ''}`)),
        wdl(c), h('strong', null, `${fixed(pct(c.won, c.played), 0)} %`))) : empty('📋', 'Sin competiciones todavía')));
}

function legend(state, career, d) {
  if (!career.totals.played) return empty('⚽', 'La historia arranca con el primer partido', 'Simulá una fecha y esta página se empieza a llenar.');
  return [h('h3', { class: 'ch-title' }, 'Momentos que quedaron'), moments(state, career, d), cabinet(state, career, d), howItPlays(state, career, d)];
}

// ---------- Trayectoria ----------
function erasStrip(state, d) {
  const club = clubLifeEnabled(state) ? d.team.club : null;
  if (!club?.leagues) return null;
  const eras = [...(club.eras ?? []).filter((e) => e.to >= e.from), { id: club.era, from: club.eraSince ?? 0, to: club.leagues, now: true }];
  const total = Math.max(1, club.leagues);
  return h('section', { class: 'ch-panel ch-eras' },
    h('div', { class: 'ch-panel-head' }, h('h3', null, 'Épocas'), h('small', null, plural(club.leagues, 'temporada de liga', 'temporadas de liga'))),
    h('div', { class: 'ch-era-bar' }, eras.map((e) => {
      const era = CLUB_ERAS[e.id] ?? CLUB_ERAS.calma;
      const n = Math.max(1, e.to - e.from + (e.now ? 0 : 1));
      return h('div', { class: `ch-era era-${e.id}${e.now ? ' is-now' : ''}`, style: `flex:${n / total}`, title: `${era.label}: ${era.text}` },
        h('span', { 'aria-hidden': 'true' }, era.emoji), h('strong', null, era.label), h('small', null, e.now ? 'ahora' : plural(n, 'temp.', 'temp.')));
    })),
    club.log?.length ? h('details', { class: 'ch-chronicle' }, h('summary', null, `Crónica del club · ${club.log.length} hechos`),
      h('ul', null, club.log.map((l) => h('li', null, h('span', { 'aria-hidden': 'true' }, { dna: '🧬', era: '📜', election: '🗳️', stadium: '🏟️', event: '📰' }[l.kind] ?? '•'), l.text)))) : null);
}

function trendChart(state, id, career, d) {
  const metrics = [['elo', 'ELO'], ['position', 'Puesto final'], ['points', 'Puntos'], ['gf', 'Goles a favor'], ['won', 'Victorias']];
  const body = h('div', { class: 'ch-chart' });
  const buttons = metrics.map(([key, name]) => h('button', { type: 'button', class: 'ch-seg', onclick: () => draw(key) }, name));
  function draw(key) {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(metrics[i][0] === key)));
    const elo = key === 'elo';
    const seq = elo ? d.chrono : career.seasons.slice().reverse().filter((r) => key !== 'position' || d.comp(r.season)?.kind === 'league');
    const names = seq.map((r) => (elo ? `${r.season.label} · Fecha ${r.match.matchday} · vs ${state.teams.get(r.opponentId)?.name ?? ''}` : `Año ${yearOf(r.season)} · ${d.comp(r.season)?.name} · ${r.season.label}`));
    const values = new Map();
    seq.forEach((r, i) => {
      const v = elo ? (Number.isFinite(r.side?.eloAfter) ? shownTeamElo(r.side.eloAfter) : null) : key === 'position' ? d.finalPlace(r.season) : r.totals.played ? r.totals[key] : null;
      if (Number.isFinite(v)) values.set(i + 1, v);
    });
    const title = metrics.find((m) => m[0] === key)[1];
    replace(body, values.size ? seriesChart(state, 'club/' + id, { totalDates: seq.length, teams: new Map([[id, values]]), title, axis: title, unit: title.split(' ')[0],
      labels: names, xAxis: elo ? 'Partido' : 'Edición', reverse: key === 'position', select: false }) : empty('📈', 'Sin datos para este gráfico'));
  }
  draw('elo');
  return h('section', { class: 'ch-panel' }, h('div', { class: 'ch-panel-head' }, h('h3', null, 'Evolución'), h('div', { class: 'ch-segs', role: 'group', 'aria-label': 'Qué mirar' }, buttons)), body);
}

function seasonRows(state, id, career, d) {
  if (!career.seasons.length) return empty('📅', 'Todavía no jugó temporadas');
  const groups = new Map();
  // Se agrupa por año del universo: la "Temporada 1" de una copa nueva no se mezcla con la de la liga.
  for (const r of career.seasons) {
    const y = yearOf(r.season);
    if (!groups.has(y)) groups.set(y, []);
    groups.get(y).push(r);
  }
  const rows = [...groups].sort((a, b) => b[0] - a[0]).map(([year, list]) => {
    const tot = list.reduce((a, r) => ({ played: a.played + r.totals.played, won: a.won + r.totals.won, drawn: a.drawn + r.totals.drawn, lost: a.lost + r.totals.lost, gf: a.gf + r.totals.gf, ga: a.ga + r.totals.ga }),
      { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0 });
    const titles = list.flatMap((r) => countedTitles(state, r.season).filter((t) => t.championId === id));
    const moves = career.movements.filter((m) => list.some((r) => r.season.id === m.origin.id));
    return h('li', { class: `ch-season${titles.length ? ' has-title' : ''}` },
      h('div', { class: 'ch-season-num' }, h('small', null, 'Año'), h('strong', null, year)),
      h('div', { class: 'ch-season-comps' }, list.map((r) => {
        const place = d.finalPlace(r.season);
        const color = positionColor(place, r.season, d.comp(r.season)?.kind);
        const won = titles.some((t) => t.id === r.season.id || t.competitionId === r.season.competitionId);
        return h('a', { class: `ch-comp-pill place-${color}${won ? ' is-champ' : ''}`, href: `#/u/${state.meta.id}/season/${r.season.id}/stats` },
          h('small', { title: r.season.label }, `${d.comp(r.season)?.name ?? 'Competición'} · ${r.season.label.replace(/^Temporada\s*/i, 'T')}`), h('strong', null, won ? `🏆 ${r.season.championId === id ? 'Campeón' : r.outcome}` : r.outcome.replace('Puesto final · ', '').replace('Puesto actual · ', 'Va ')));
      }), moves.map((m) => h('span', { class: `ch-move ${m.type === 'Ascenso' ? 'is-up' : 'is-down'}` }, m.type === 'Ascenso' ? '⬆️ Ascenso' : '⬇️ Descenso'))),
      h('div', { class: 'ch-season-stats' }, wdl(tot), h('small', null, `${tot.played} PJ · ${tot.gf}–${tot.ga}`)));
  });
  const list = h('ol', { class: 'ch-seasons' }, rows.slice(0, 8));
  const more = rows.length > 8 ? h('button', { type: 'button', class: 'btn btn-small', onclick: () => { list.append(...rows.slice(8)); more.remove(); } }, `Ver ${rows.length - 8} temporadas más`) : null;
  return h('section', { class: 'ch-panel' }, h('div', { class: 'ch-panel-head' }, h('h3', null, 'Temporada por temporada'), h('small', null, 'de la más nueva a la más vieja')), list, more);
}

function trajectory(state, id, career, d) {
  return [erasStrip(state, d), career.totals.played ? trendChart(state, id, career, d) : null, seasonRows(state, id, career, d)];
}

// ---------- Ídolos ----------
const FORMATION = [['delantero', 3], ['mediocampista', 3], ['defensor', 4], ['arquero', 1]];

function dreamTeam(state, d) {
  const total = d.chrono.length;
  const minApps = Math.max(2, Math.round(total * 0.12));
  const score = (p) => (Number.isFinite(p.rating) ? p.rating : 5) + Math.min(1.2, p.played / Math.max(1, total) * 2);
  const taken = new Set();
  const lines = FORMATION.map(([role, n]) => {
    const pool = d.players.filter((p) => p.role === role && state.persons.get(p.id));
    const regulars = pool.filter((p) => p.played >= minApps).sort((a, b) => score(b) - score(a));
    const rest = pool.filter((p) => p.played < minApps).sort((a, b) => b.played - a.played);
    const pick = [...regulars, ...rest].filter((p) => !taken.has(p.id)).slice(0, n);
    pick.forEach((p) => taken.add(p.id));
    return [role, pick];
  });
  if (!taken.size) return null;
  return h('section', { class: 'ch-panel ch-dream' },
    h('div', { class: 'ch-panel-head' }, h('h3', null, 'El once histórico'), h('small', null, `4-3-3 · nota media con al menos ${minApps} partidos`)),
    h('div', { class: 'ch-pitch' }, h('div', { class: 'ch-pitch-lines', 'aria-hidden': 'true' }, h('i', { class: 'mid' }), h('i', { class: 'circle' }), h('i', { class: 'box top' }), h('i', { class: 'box bottom' })),
      lines.map(([role, pick]) => h('div', { class: `ch-line line-${role}` }, pick.length ? pick.map((p) => {
        const person = state.persons.get(p.id);
        return h('a', { class: `ch-spot ${posClass(role)}`, href: personHref(state, p.id), title: `${person.name}: ${p.played} PJ, ${p.goals} goles` },
          h('span', { class: 'ch-spot-face' }, avatar(state, person, 'md'), grade(p.rating)),
          h('strong', null, person.name), h('small', null, `${ROLE_SHORT[role]} · ${p.played} PJ${p.goals ? ` · ${p.goals} G` : ''}`));
      }) : h('span', { class: 'ch-spot is-empty' }, h('span', { class: 'ch-spot-face' }, '?'), h('small', null, ROLE_SHORT[role]))))));
}

function leaders(state, d) {
  const total = d.chrono.length;
  const minApps = Math.max(2, Math.round(total * 0.12));
  const top = (key, filter = () => true) => d.players.filter((p) => Number.isFinite(p[key]) && filter(p) && state.persons.get(p.id)).sort((a, b) => b[key] - a[key] || b.played - a.played)[0];
  const cards = [
    ['Máximo goleador', '⚽', top('goals'), (p) => fmt(p.goals), (p) => `${fixed(p.goals / p.played, 2)} por partido`],
    ['El que más jugó', '🎽', top('played'), (p) => fmt(p.played), (p) => plural(p.seasons, 'temporada', 'temporadas')],
    ['Máximo asistidor', '🎯', top('assists'), (p) => fmt(p.assists), (p) => `${fmt(p.played)} partidos`],
    ['Mejor nota', '⭐', top('rating', (p) => p.played >= minApps), (p) => fixed(p.rating, 2), (p) => `en ${fmt(p.played)} partidos`],
  ].filter(([, , p]) => p && (p.goals || p.played));
  if (!cards.length) return null;
  return h('div', { class: 'ch-leaders' }, cards.map(([title, emoji, p, value, sub]) => {
    const person = state.persons.get(p.id);
    return h('a', { class: 'ch-leader', href: personHref(state, p.id) },
      h('span', { class: 'ch-leader-art', 'aria-hidden': 'true' }, emoji),
      h('small', null, title), avatar(state, person, 'lg'), h('strong', null, person.name), h('b', null, value(p)), h('span', null, sub(p)));
  }));
}

function roster(state, d) {
  if (!d.players.length) return null;
  const cols = [['played', 'PJ'], ['goals', 'G'], ['assists', 'A'], ['rating', 'Nota'], ['seasons', 'Temp.']];
  let sortKey = 'played', expanded = false;
  const body = h('tbody');
  const more = h('button', { type: 'button', class: 'btn btn-small', onclick: () => { expanded = !expanded; draw(); } });
  const heads = cols.map(([k, label]) => h('th', { scope: 'col' }, h('button', { type: 'button', class: 'ch-sort', onclick: () => { sortKey = k; draw(); } }, label)));
  function draw() {
    const rows = d.players.filter((p) => state.persons.get(p.id)).sort((a, b) => (b[sortKey] ?? -1) - (a[sortKey] ?? -1) || b.played - a.played);
    heads.forEach((th, i) => th.setAttribute('aria-sort', cols[i][0] === sortKey ? 'descending' : 'none'));
    replace(body, rows.slice(0, expanded ? rows.length : 12).map((p, i) => {
      const person = state.persons.get(p.id);
      return h('tr', null, h('td', { class: 'ch-rank' }, i + 1),
        h('td', null, h('a', { class: 'ch-who', href: personHref(state, p.id) }, avatar(state, person, 'sm'), h('span', null, person.name,
          h('small', { class: posClass(p.role) }, ROLE_SHORT[p.role] ?? ''), p.current ? h('em', null, 'en el club') : null))),
        cols.map(([k]) => h('td', { class: k === sortKey ? 'is-sorted' : '' }, k === 'rating' ? grade(p.rating) : fmt(p[k]))));
    }));
    more.hidden = rows.length <= 12;
    more.textContent = expanded ? 'Mostrar menos' : `Ver los ${rows.length}`;
  }
  draw();
  return h('section', { class: 'ch-panel' }, h('div', { class: 'ch-panel-head' }, h('h3', null, 'Todos los que vistieron la camiseta'), h('small', null, 'tocá una columna para ordenar')),
    h('div', { class: 'ch-table-wrap' }, h('table', { class: 'ch-table' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, '#'), h('th', { scope: 'col' }, 'Jugador'), heads)), body)), more);
}


function idols(state, id, career, d) {
  if (!d.players.length) return empty('🎽', 'Todavía no hay ídolos', 'Los jugadores aparecen acá cuando juegan con esta camiseta.');
  return [leaders(state, d), dreamTeam(state, d), roster(state, d)];
}

// ---------- Vista ----------
export function clubHistoryView(state, id, career) {
  const d = buildData(state, id, career);
  const sections = [
    ['Leyenda', 'trophy', () => legend(state, career, d)],
    ['Trayectoria', 'chart', () => trajectory(state, id, career, d)],
    ['Ídolos', 'star', () => idols(state, id, career, d)],
    ['Técnicos', 'whistle', () => clubCoachHistory(state, state.teams.get(id)) ?? empty('📋', 'Todavía no tuvo DT', 'Cuando el club tenga su primer entrenador, acá vas a ver todos los ciclos y cómo los recuerda la hinchada.')],
  ];
  const body = h('div', { class: 'ch-body' });
  const tabs = sections.map(([name, art], i) => h('button', { type: 'button', role: 'tab', class: 'ch-tab', onclick: () => open(i) }, icon(art, 18), name));
  function open(i) {
    tabs.forEach((b, n) => b.setAttribute('aria-selected', String(i === n)));
    replace(body, sections[i][2]());
  }
  open(0);
  return h('div', { class: 'ch' }, hero(state, career, d), h('nav', { class: 'ch-nav', role: 'tablist', 'aria-label': 'Historia del club' }, tabs), body);
}
