import { h } from './dom.js';
import { tierClass, tierTitle, tierTag } from './traitTier.js';
import { crest, teamLink, personLink } from './components.js';
import { bondChip, bondPanel, moodPanel, milestoneList } from './lifeParts.js';
import { COACH_TRAITS, coachLifeOf, feticheOf, coachRivals, coachMoodLevel } from '../core/coachLife.js';
import { reputationOf, reputationLevel } from '../core/coachReputation.js';
import { coachCareers } from '../core/coachCareer.js';
import { confidenceLabel } from '../core/coachContracts.js';
import { winlessLimit } from '../core/coaches.js';
import { activeStintOf } from '../core/selectors.js';
import { isCoach } from '../core/constants.js';
import { money } from '../core/economy.js';
import { coachProfile } from './views/coaches.js';
import { PHILOSOPHIES, STYLES, philosophyOf } from '../core/coachStyle.js';

// ---------- Perfil vivo del DT ----------

export function coachTraitChips(traits, gifted = []) {
  return h('ul', { class: 'trait-chips' }, traits.map((k) => {
    const g = gifted.includes(k);
    return h('li', { class: `trait-chip${g ? ' is-gifted' : ''}${tierClass(COACH_TRAITS[k])}`, title: tierTitle(COACH_TRAITS[k], g ? `${COACH_TRAITS[k].text} (regalado)` : COACH_TRAITS[k].text) }, h('b', null, COACH_TRAITS[k].emoji), COACH_TRAITS[k].label, g ? h('span', { class: 'gift-mark', 'aria-label': 'regalado' }, '✨') : null);
  }));
}

export function reputationChip(state, person) {
  const rep = reputationOf(state, person), level = reputationLevel(rep);
  return h('span', { class: `life-chip rep-${level.id}`, title: `Reputación ${rep}` }, h('b', null, level.emoji), `${rep.toLocaleString('es-AR')} · ${level.label}`);
}

export function reputationText(state, person) {
  const rep = reputationOf(state, person), level = reputationLevel(rep);
  return h('span', { class: 'rep-text', title: `Reputación ${rep}` }, `${level.emoji} ${rep.toLocaleString('es-AR')}`, h('small', null, level.label));
}

export function coachMoodChip(life) {
  const level = coachMoodLevel(life.mood);
  return h('span', { class: `life-chip mood-${level.id}`, title: `Ánimo ${Math.round(life.mood)}/100` }, h('b', null, level.emoji), level.label);
}

export function philosophyText(state, person) {
  const p = PHILOSOPHIES[philosophyOf(state, person)];
  return `${p.emoji} ${p.label}`;
}

function philosophyPanel(state, person, life) {
  const key = philosophyOf(state, person), p = PHILOSOPHIES[key];
  const rec = life.styles ?? {};
  const row = (style, i) => {
    const r = rec[style];
    const pct = Math.round(p.mix[i] * 100);
    return h('div', { class: 'philo-row' }, h('span', null, `${STYLES[style].emoji} ${STYLES[style].label}`),
      h('div', { class: 'bar' }, h('span', { style: `--pct:${pct}%` })),
      h('small', { class: 'muted', title: r ? `${r[0]} G · ${r[1]} E · ${r[2]} P` : 'Sin partidos con este estilo' }, p.random ? 'azar' : pct ? `${pct} %` : '—'));
  };
  const used = Object.entries(rec).filter(([, r]) => r[0] + r[1] + r[2] > 0);
  return h('section', { class: 'panel life-card philo-card' }, h('p', { class: 'life-card-kicker' }, 'Filosofía'),
    h('div', { class: 'life-card-main' }, h('span', { class: 'life-emoji', 'aria-hidden': 'true' }, p.emoji), h('div', null, h('strong', null, p.label), h('small', null, p.text))),
    life.prodigy ? h('p', { class: 'small' }, '🧠 ', h('strong', null, 'Prodigio:'), ' 8 de cada 10 partidos elige el planteo que le gana al del rival, sin importar su filosofía.') : null,
    h('div', { class: 'philo-mix' }, ['def', 'bal', 'off'].map(row)),
    used.length ? h('p', { class: 'muted small' }, used.map(([st, r]) => `${STYLES[st].emoji} ${r[0]}G ${r[1]}E ${r[2]}P`).join(' · ')) : null,
    h('p', { class: 'muted small' }, p.random ? 'Elige el estilo al azar en cada partido.' : 'En cada partido elige el estilo: más ofensivo si es favorito o local, más defensivo si no.'));
}

function traitsPanel(life) {
  return h('section', { class: 'panel life-card' }, h('p', { class: 'life-card-kicker' }, 'Personalidad'),
    life.traits.length ? h('ul', { class: 'trait-list' }, life.traits.map((k) => { const g = (life.gifted ?? []).includes(k); return h('li', { class: `${g ? 'is-gifted' : ''}${tierClass(COACH_TRAITS[k])}`.trim() || null }, h('span', { class: 'life-emoji-sm', 'aria-hidden': 'true' }, COACH_TRAITS[k].emoji),
      h('div', null, h('strong', null, COACH_TRAITS[k].label, tierTag(COACH_TRAITS[k]), g ? h('span', { class: 'gift-tag' }, '✨ regalado') : null), h('small', null, COACH_TRAITS[k].text))); })) : h('p', { class: 'muted' }, 'Sin rasgos marcados.'),
    h('p', { class: 'muted small' }, 'Los rasgos de nacimiento no cambian. Los marcados con ✨ se los regalaste vos desde Poderes.'));
}

function contractPanel(state, person) {
  const stint = activeStintOf(state, person.id);
  const c = stint?.contract;
  if (!stint || !c) return null;
  const stability = state.meta.config.coachStability ?? 'normal';
  const limit = c.hotSeat && stability !== 'off' ? 2 : winlessLimit(state, stint.teamId, stability, person);
  const rows = [
    c.interim ? ['Interino', `${c.interim.played} de 5 partidos de prueba · ${c.interim.pts} puntos (necesita 1,5 por partido para quedarse)`]
      : ['Contrato', `${Math.max(0, c.remaining)} de ${c.duration} temporadas${c.renewals ? ` · renovó ${c.renewals} ${c.renewals === 1 ? 'vez' : 'veces'}` : ''}`],
    c.salary ? ['Sueldo', `${money(c.salary)} por temporada`] : null,
    ['Directiva', `${confidenceLabel(c.confidence)} (${Math.round(c.confidence)}/100)`],
    limit != null && !person.secondRole && !c.interim ? ['Sin ganar', `${c.winless ?? 0} de ${limit} partidos que aguanta la directiva`] : null,
    c.renewal ? ['Renovación', 'Esperando tu decisión en Pedidos'] : null,
    c.hotSeat ? ['Situación', '🪓 En la cuerda floja: le exigen salir campeón'] : null,
    c.shield ? ['Respaldo', `🔒 No lo pueden echar por ${c.shield} ${c.shield === 1 ? 'partido' : 'partidos'} más`] : null,
  ].filter(Boolean);
  return h('section', { class: 'panel coach-contract' }, h('h2', null, 'En ', teamLink(state, stint.teamId)),
    h('dl', { class: 'coach-dl' }, rows.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])));
}

function relationsPanel(state, person) {
  const f = feticheOf(state, person);
  const { nemesis, victim } = coachRivals(state, person);
  const rec = (r) => ` · ganó ${r.won}, empató ${r.drawn}, perdió ${r.lost}`;
  const rows = [];
  if (f) rows.push(['⭐', 'Jugador fetiche', [personLink(state, f.id), ` · ${f.n} partidos con él`]]);
  if (nemesis) rows.push(['😈', 'Bestia negra', [personLink(state, nemesis.id), rec(nemesis)]]);
  if (victim) rows.push(['🎯', 'Víctima favorita', [personLink(state, victim.id), rec(victim)]]);
  return h('section', { class: 'panel' }, h('h2', null, 'Relaciones'),
    rows.length ? h('ul', { class: 'relation-list' }, rows.map(([e, label, value]) => h('li', null, h('span', { class: 'life-emoji-sm', 'aria-hidden': 'true' }, e), h('div', null, h('small', null, label), h('p', null, value)))))
      : h('p', { class: 'muted' }, 'Con más partidos aparecen su jugador fetiche y su bestia negra.'));
}

function bondsPanel(state, person, life) {
  const current = activeStintOf(state, person.id)?.teamId;
  const rows = Object.entries(life.bonds).filter(([id]) => state.teams.get(id)).sort((a, b) => (b[0] === current) - (a[0] === current) || b[1] - a[1]);
  return h('section', { class: 'panel' }, h('h2', null, 'Hinchadas'),
    rows.length ? h('ul', { class: 'coach-bonds' }, rows.map(([id, score]) => h('li', null, crest(state, state.teams.get(id), 'sm'), teamLink(state, id), bondChip(score), id === current ? h('span', { class: 'chip chip-now' }, 'Actual') : null)))
      : h('p', { class: 'muted' }, 'Todavía no dirigió.'),
    h('p', { class: 'muted small' }, 'Al DT se le exige todo: cada resultado mueve a la hinchada mucho más que con un jugador.'));
}

export function coachSummary(state, person) {
  const life = coachLifeOf(state, person);
  const team = activeStintOf(state, person.id)?.teamId;
  return [
    h('div', { class: 'life-grid' }, moodPanel({ ...life, notes: life.notes ?? [] }), bondPanel(state, person, life, team), traitsPanel(life)),
    h('div', { class: 'two-col' }, philosophyPanel(state, person, life), relationsPanel(state, person)),
    h('div', { class: 'two-col' }, contractPanel(state, person) ?? bondsPanel(state, person, life), contractPanel(state, person) ? bondsPanel(state, person, life) : null),
    h('div', { class: 'two-col' },
      h('section', { class: 'panel' }, h('h2', null, 'Últimos hitos'), milestoneList(state, life.milestones.slice(0, 6), { empty: 'Su historia como DT empieza con el primer partido.' }))),
  ];
}

export const isPureCoach = (state, person, canShowCareer) => !canShowCareer && (isCoach(person) || (state.index().stintsByPerson.get(person.id) ?? []).some((s) => isCoach(s)));
