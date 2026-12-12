import { h } from './dom.js';
import { tierClass, tierTitle } from './traitTier.js';
import { personLink, teamLink } from './components.js';
import { clubLifeEnabled, IDEALS, PRESIDENT_TRAITS } from '../core/clubTraits.js';
import { clubSummary } from '../core/clubLife.js';
import { mandateGrade, gradeBand } from '../core/presidents.js';
import { FAN_LEVELS } from '../core/fans.js';
import { money } from '../core/economy.js';
import { SIDE_TEXTS, EDGE_TEXT, END_REASONS, MANDATE_TEXTS } from '../core/presidentTexts.js';
import { presidentScratchCards } from './traitDeckParts.js';

// ---------- Presidencia (ficha del club y perfil de la persona) ----------

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function idealChip(id) {
  const ideal = IDEALS[id];
  return ideal ? h('span', { class: 'life-chip', title: ideal.text }, h('b', null, ideal.emoji), ideal.label) : null;
}

export function presidentTraitChips(traits = [], gifted = []) {
  if (!traits.length) return null;
  return h('ul', { class: 'trait-chips' }, traits.filter((k) => Object.hasOwn(PRESIDENT_TRAITS, k)).map((k) => {
    const def = PRESIDENT_TRAITS[k], g = gifted.includes(k);
    return h('li', { class: `trait-chip${g ? ' is-gifted' : ''}${tierClass(def)}`, title: tierTitle(def, g ? `${def.text} (regalado)` : def.text) }, h('b', null, def.emoji), def.label,
      g ? h('span', { class: 'gift-mark', 'aria-label': 'regalado' }, '✨') : null);
  }));
}

function gradeChip(grade) {
  const band = gradeBand(grade);
  return h('span', { class: `life-chip grade-chip grade-${band.label.toLowerCase()}` }, h('b', null, band.emoji), `${grade} · ${band.label}`);
}

function fact(label, value) {
  return h('div', { class: 'quick-fact' }, h('small', null, label), h('strong', null, value));
}

// Persona (o leyenda) del presidente como link; si no tiene perfil, solo el nombre.
function presName(state, p) {
  const id = p.personId ?? p.legendId ?? p.person?.id ?? p.legend?.id;
  return id && state.persons.get(id) ? personLink(state, id) : p.name;
}

function gradeFacts(g) {
  const fans = FAN_LEVELS[g.fanIdx];
  return h('div', { class: 'quick-facts' },
    fact('Mandato', plural(g.seasons, 'temporada', 'temporadas')),
    fact('Títulos', String(g.titles)),
    fact('Hinchas', `${fans.emoji} ${fans.label}`),
    fact('Deportivo', String(g.sport)),
    fact('Económico', g.eco == null ? '—' : String(g.eco)),
    fact('Nota', gradeChip(g.grade)));
}

function formula() {
  return h('details', { class: 'pres-formula' }, h('summary', null, '¿Cómo se calcula la nota?'),
    h('table', { class: 'table small' }, h('tbody', null, MANDATE_TEXTS.formula.map(([k, v]) => h('tr', null, h('th', null, k), h('td', null, v))))));
}

function electionBox(state, e) {
  if (!e) return null;
  return h('div', null, h('h3', { class: 'eco-sub' }, 'Últimas elecciones'),
    h('ul', { class: 'pres-election' }, [...e.candidates].sort((a, b) => b.votes - a.votes).map((c) => h('li', { class: c.side === e.winner ? 'is-winner' : '' },
      h('strong', null, c.legendId && state.persons.get(c.legendId) ? personLink(state, c.legendId) : c.name),
      h('small', { class: 'muted' }, ` ${SIDE_TEXTS[c.side]} · ${IDEALS[c.ideal]?.label ?? ''}`),
      h('span', { class: 'pres-votes' }, `${Math.round(c.votes * 100)} %`, c.side === e.winner ? ' ✅' : '')))));
}

function historyList(state, list) {
  if (!list.length) return null;
  return h('div', null, h('h3', { class: 'eco-sub' }, 'Presidentes anteriores'),
    h('ul', { class: 'club-log pres-history' }, list.slice(0, 5).map((p) => h('li', null,
      h('span', { 'aria-hidden': 'true' }, IDEALS[p.ideal]?.emoji ?? '🏛️'),
      h('span', null, presName(state, p), h('small', { class: 'muted' },
        ` · ${IDEALS[p.ideal]?.label ?? ''} · ${plural(Math.max(0, p.to - p.from), 'temporada', 'temporadas')} · ${plural(p.titles ?? 0, 'título', 'títulos')}${END_REASONS[p.reason] ? ` · ${END_REASONS[p.reason]}` : ''}`)),
      typeof p.grade === 'number' ? gradeChip(p.grade) : null))));
}

// Panel completo de la presidencia en la ficha del club.
export function presidentPanel(state, team) {
  if (!clubLifeEnabled(state) || team.soloPlayerId || team.archived) return null;
  const { president, grade, history, lastElection, nextElection, club } = clubSummary(state, team);
  if (!president) return null;
  const pres = club.president;
  return h('section', { class: 'panel pres-panel' },
    h('div', { class: 'panel-head' }, h('h2', null, '🏛️ Presidencia')),
    h('div', { class: 'pres-head' },
      h('div', null, h('p', { class: 'life-card-kicker' }, president.terms > 1 ? `Presidente · ${president.terms}.º mandato` : 'Presidente'),
        h('strong', { class: 'pres-name' }, presName(state, president)),
        h('small', { class: 'muted' }, nextElection === 0 ? ' · Elecciones al cerrar esta temporada' : ` · Elecciones en ${plural(nextElection, 'temporada', 'temporadas')}`)),
      h('div', { class: 'pres-chips' }, idealChip(president.idealId), presidentTraitChips(pres.traits, president.gifted))),
    president.edge ? h('p', { class: 'muted small' }, '⚠️ ', EDGE_TEXT) : null,
    presidentScratchCards(state, team),
    grade ? gradeFacts(grade) : null,
    grade?.stolen > 0 ? h('p', { class: 'muted small' }, `🕵️ Se llevó ${money(grade.stolen)} de la caja en este mandato.`) : null,
    grade?.eco == null ? h('p', { class: 'muted small' }, MANDATE_TEXTS.noEconomy) : null,
    formula(),
    electionBox(state, lastElection),
    historyList(state, history));
}

// En el perfil de la persona: sus presidencias (actual y pasadas), como presidente o como leyenda que ganó las elecciones.
export function personPresidency(state, person) {
  if (!clubLifeEnabled(state)) return null;
  const rows = [];
  for (const team of state.teams.values()) {
    const club = team.club;
    if (!club) continue;
    const now = club.president;
    if (now && (now.personId === person.id || now.legendId === person.id)) rows.push({ team, current: true, g: mandateGrade(state, team), ideal: now.ideal, traits: now.traits, gifted: now.gifted });
    for (const p of club.presidents ?? []) if (p.personId === person.id || p.legendId === person.id) rows.push({ team, current: false, p });
  }
  if (!rows.length) return null;
  return h('section', { class: 'panel pres-panel' }, h('h2', null, '🏛️ Presidencia'),
    rows.map((r) => h('div', { class: 'pres-row' },
      h('p', null, h('strong', null, teamLink(state, r.team.id)), h('small', { class: 'muted' }, r.current ? ' · Presidente actual' : ` · ${END_REASONS[r.p.reason] ?? 'Ex presidente'}`)),
      h('div', { class: 'pres-chips' }, idealChip(r.current ? r.ideal : r.p.ideal), presidentTraitChips(r.current ? r.traits : r.p.traits, r.current ? r.gifted : [])),
      r.current ? gradeFacts(r.g) : h('div', { class: 'quick-facts' },
        fact('Mandato', plural(Math.max(0, r.p.to - r.p.from), 'temporada', 'temporadas')),
        fact('Títulos', String(r.p.titles ?? 0)),
        fact('Deportivo', String(r.p.sport ?? '—')),
        fact('Económico', r.p.eco == null ? '—' : String(r.p.eco)),
        fact('Nota', typeof r.p.grade === 'number' ? gradeChip(r.p.grade) : '—')))),
    formula());
}
