import { h } from './dom.js';
import { crest, link } from './components.js';
import { matchQuality, qualityText, rankMatches, QUALITY_LEVELS } from '../core/matchQuality.js';
import { statsEntityLink, seasonLink } from './statsParts.js';
import { blank, marquee } from './sportsDesk.js';

// Insignia con la calificación del partido (0 a 10, con coma).
export function qualityBadge(state, match, { size = 'sm', label = false } = {}) {
  const q = matchQuality(state, match);
  if (!q) return null;
  return h('span', { class: `quality-badge quality-${size} q-${q.level.id}`, title: `Calificación del partido: ${qualityText(q.score)} · ${q.level.label}` },
    h('b', null, qualityText(q.score)), label ? h('small', null, q.level.label) : null);
}

// Panel de la ficha del partido: número grande, categoría y por qué.
export function qualityPanel(state, match) {
  const q = matchQuality(state, match);
  if (!q) return null;
  return h('section', { class: `panel quality-panel q-${q.level.id}` },
    h('div', { class: 'quality-main' },
      h('span', { class: 'quality-number' }, qualityText(q.score)),
      h('div', null, h('p', { class: 'life-card-kicker' }, 'Calificación del partido'), h('strong', null, q.level.label),
        h('div', { class: 'quality-meter', 'aria-hidden': 'true' }, h('span', { style: `--pct:${q.score * 10}%` })))),
    q.reasons.length ? h('ul', { class: 'quality-reasons' }, q.reasons.map((r) => h('li', null, r))) : null);
}

function rankRow(state, row, i) {
  const match = row.match;
  const side = (id) => h('span', { class: 'score-team' }, crest(state, state.teams.get(id), 'sm'), statsEntityLink(state, id, 'teams'));
  return h('li', { class: 'quality-rank-row' },
    h('b', { class: 'quality-rank-pos' }, `${i + 1}.º`),
    qualityBadge(state, match, { size: 'md', label: true }),
    h('div', { class: 'quality-rank-body' },
      h('div', { class: 'quality-rank-score' }, side(match.homeId),
        h('a', { class: 'score-final', href: `#/u/${state.meta.id}/match/${match.id}` }, `${match.result.home} – ${match.result.away}`,
          match.result.pens ? h('small', null, ` (pen. ${match.result.pens.home}–${match.result.pens.away})`) : null),
        side(match.awayId)),
      h('small', { class: 'muted' }, seasonLink(state, row.season), ' · ', link(`#/u/${state.meta.id}/match/${match.id}`, `Fecha ${match.matchday}`),
        row.quality.reasons.length ? ' · ' + row.quality.reasons.slice(0, 3).join(', ') : '')));
}

// Pestaña "Partidos" de Estadísticas: ranking de los mejores y los peores, y reparto por categoría.
export function matchRankingPanel(state, entries) {
  if (!entries.length) return blank('Todavía no hay partidos calificados', 'La calificación aparece al jugar el primer partido.');
  const scored = entries.map((e) => matchQuality(state, e.match)).filter(Boolean);
  const average = scored.reduce((a, q) => a + q.score, 0) / scored.length;
  const counts = QUALITY_LEVELS.map((level) => [level, scored.filter((q) => q.level.id === level.id).length]);
  const best = rankMatches(state, entries, { limit: 20 });
  const worst = rankMatches(state, entries, { limit: 5, worst: true });
  let shown = 10;
  const list = h('ol', { class: 'quality-rank' });
  const more = h('button', { class: 'btn btn-small', type: 'button', onclick: () => { shown = shown === 10 ? 20 : 10; draw(); } });
  function draw() {
    list.replaceChildren(...best.slice(0, shown).map((row, i) => rankRow(state, row, i)));
    more.textContent = shown === 10 ? 'Ver los 20 mejores' : 'Ver menos';
    more.hidden = best.length <= 10;
  }
  draw();
  return [
    marquee('Ranking de partidos', 'Calificación del 0 al 10', [['Partidos', scored.length], ['Promedio', qualityText(average)],
      ['Legendarios', counts.find(([l]) => l.id === 'legendario')[1]]], 'ball'),
    h('section', { class: 'panel' }, h('h2', null, 'Los mejores partidos'), list, more),
    h('div', { class: 'two-col' },
      h('section', { class: 'panel' }, h('h2', null, 'Los más aburridos'), h('ol', { class: 'quality-rank' }, worst.map((row, i) => rankRow(state, row, i)))),
      h('section', { class: 'panel' }, h('h2', null, 'Cómo se reparten'), h('ul', { class: 'quality-bands' }, counts.map(([level, n]) =>
        h('li', { class: `q-${level.id}` }, h('span', null, level.label), h('div', { class: 'quality-meter' }, h('span', { style: `--pct:${scored.length ? 100 * n / scored.length : 0}%` })), h('b', null, n)))))),
  ];
}
