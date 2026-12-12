import { mediaOf, mediaBand } from '../core/prestige.js';
import { automaticArt } from '../core/identityArt.js';
import { h } from './dom.js';
import { app } from './app-context.js';
import { icon } from './icons.js';
import { ROLES, isPlayerRole } from '../core/constants.js';
import { imageOf, completeness } from '../core/selectors.js';
import { eloLevel, shownTeamElo } from '../core/elo.js';

const HUES = ['#14804A', '#2F7CD6', '#7A5AC8', '#D9822B', '#C24B6B', '#2A8F9C', '#6B7788'];

export const ROLE_SHORT = {
  presidente: 'PRE', vicepresidente: 'VIC', delantero: 'DEL', mediocampista: 'MED', defensor: 'DEF', arquero: 'ARQ',
  dt: 'DT', ayudante_dt: 'AYU', cuerpo_tecnico: 'CT', ayudante_tecnico: 'AT', aguatero: 'AGU', otro: 'OTR',
};

export function posClass(role) {
  return {
    delantero: 'pos-fw', mediocampista: 'pos-mf', defensor: 'pos-df', arquero: 'pos-gk', presidente: 'pos-board', vicepresidente: 'pos-board',
  }[role] || 'pos-staff';
}

function hashStr(s) {
  let x = 0;
  for (const ch of s) x = (x * 31 + ch.codePointAt(0)) >>> 0;
  return x;
}

export function initials(name) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2);
  return letters.toUpperCase();
}

function placeholder(name, className) {
  return h('div', { class: className, style: `background:${HUES[hashStr(name) % HUES.length]}`, 'aria-hidden': 'true' }, initials(name));
}

export function entityImage(state,entity,isClub) {
  const fallback=automaticArt(entity,isClub);
  // lazy + async: el navegador decodifica la imagen recién cuando aparece en pantalla (listas largas, celulares).
  return h('img',{src:imageOf(state,entity) || fallback,alt:'',loading:'lazy',decoding:'async',referrerpolicy:'no-referrer',onerror:event=>{
    const img=event.currentTarget;
    if(img.getAttribute('src')!==fallback) img.src=fallback;
    else img.replaceWith(document.createTextNode(initials(entity.name)));
  }});
}
export function crest(state,team,size='md') {
  return h('div',{class:'crest crest-'+size},entityImage(state,team,true));
}
export function avatar(state,person,size='md') {
  return h('div',{class:'avatar avatar-'+size},entityImage(state,person,false));
}

// Medalla de tier. Sin tier (todos con el mismo ELO) se muestra una medalla apagada.
export function tierBadge(tier, size = 'md') {
  if (!tier) return h('span', { class: `tier tier-none tier-${size}`, title: 'El tier se asigna cuando hay diferencias de ELO entre los equipos' }, h('b', null, '–'));
  return h('span', { class: `tier tier-${tier} tier-${size}`, title: `Tier ${tier}` }, h('b', null, tier));
}

export const showElo = (elo) => String(Math.round(elo));

// Nivel del club por grandeza histórica (1 Chico … 5 Gigante). Sin historia todavía: guion.
export function levelBadge(g, size = 'md') {
  if (!g) return h('span', { class: `great-badge great-none great-${size}`, title: 'El nivel aparece cuando el universo tiene historia (temporadas terminadas)' }, h('b', null, '–'));
  return h('span', { class: `great-badge great-${g.level} great-${size}`, title: `Nivel ${g.level} · ${g.label}` + (g.total ? ` · ${String(g.score).replace('.', ',')} de grandeza (${g.rank}.º de ${g.total})` : '') },
    h('b', null, String(g.level)), size === 'sm' ? null : h('span', null, g.label));
}

// Barra de ELO: la barra avanza de a 100 puntos. Solo presentación; el ELO se mueve únicamente por partidos.
// En los jugadores se muestra "NIV" (ELO ÷ 100). En los equipos el nivel es otra cosa (la grandeza
// histórica, ver core/greatness.js): se pasa en `level` y la barra muestra ese nivel, o nada si es null.
export function eloBar(elo, { big = false, level } = {}) {
  const team = level !== undefined;
  if (team) elo = shownTeamElo(elo);
  const lv = eloLevel(elo);
  const levelText = team ? (level ? h('span', { class: `elo-level great-${level.level}`, title: `Nivel ${level.level} · ${level.label} (grandeza histórica)` }, `NIV ${level.level}`) : null)
    : h('span', { class: 'elo-level' }, `NIV ${lv.level}`);
  return h(
    'div',
    { class: `elo${big ? ' elo-big' : ''}`, title: team ? `ELO ${showElo(elo)}` : `ELO ${showElo(elo)} · faltan ${Math.max(0, lv.size - lv.into)} para el nivel ${lv.level + 1}` },
    h('div', { class: 'elo-top' }, h('span', { class: 'elo-label' }, 'ELO'), h('span', { class: 'elo-num' }, showElo(elo)), levelText),
    h('div', { class: 'elo-track' }, h('div', { class: 'elo-fill', style: `--pct:${Math.max(4, lv.pct)}%` })),
  );
}

export function roleLabel(person) {
  const base = ROLES[person.role].label;
  return [person.roleLabel ? base+' · '+person.roleLabel : base,ROLES[person.secondRole]?.label].filter(Boolean).join(' + ');
}

export function draftBadge(state, teamId) {
  const c = completeness(state, teamId);
  if (c.complete) return null;
  return h('span', { class: 'badge badge-draft', title: `Falta ${c.missing.join(' y ')}` }, 'Borrador');
}

export function link(href, text, className = '') {
  return h('a', { href, class: className }, text);
}

export function emptyState(title, text, action = null, art = 'ball') {
  return h('div', { class: 'empty' }, h('div', { class: 'empty-art' }, icon(art, 40)), h('h3', null, title), text ? h('p', null, text) : null, action);
}

export function teamLink(state, teamId) {
  if (!teamId) return h('span', { class: 'muted' }, 'Agente libre');
  const t = state.teams.get(teamId);
  if (!t) return h('span', { class: 'muted' }, 'Equipo desconocido');
  if (t.archived) return h('span', { class: 'muted' }, `${t.name} (eliminado)`);
  return link(`#/u/${state.meta.id}/team/${t.id}`, t.name, 'text-link');
}

export function personLink(state, personId) {
  const p = state.persons.get(personId);
  if (!p) return h('span', { class: 'muted' }, 'Persona desconocida');
  if (p.archived) return h('span', { class: 'muted' }, `${p.name} (eliminado)`);
  return link(`#/u/${state.meta.id}/person/${p.id}`, p.name, 'text-link');
}

// Figurita coleccionable de una persona. size: 'md' | 'xl'. Los jugadores muestran su ELO.
export function mediaBadge(value) {
  return h('span',{class:'media-badge media-'+mediaBand(value),title:'Media del jugador'},h('b',null,value),h('small',null,'Media'));
}
export function playerCard(state, p, { size = 'md', i = 0, href = null, tilt = true } = {}) {
  const player = isPlayerRole(p.role);
  const elite = player && p.elo >= 800;
  const classes = ['pcard', 'member-card', posClass(p.role), size === 'xl' ? 'pcard-xl' : '', elite ? 'is-elite' : '', tilt ? 'tilt' : '', app.consumeFlash(p.id) ? 'is-new' : ''].filter(Boolean).join(' ');
  return h(
    href === false ? 'div' : 'a',
    { class: classes, href: href === false ? null : href || `#/u/${state.meta.id}/person/${p.id}`, style: `--i:${Math.min(i, 14)}` },
    h('span', { class: 'pcard-shine', 'aria-hidden': 'true' }),
    h('div', { class: 'pcard-head' }, player ? mediaBadge(mediaOf(state,p)) : h('span'), h('span', { class: 'pcard-pos' }, ROLE_SHORT[p.role])),
    (state.meta.favorites ?? []).includes(p.id) ? h('span', { class: 'pcard-fav', title: 'Lo seguís', 'aria-label': 'Favorito' }, '★') : null,
    p.life?.injury?.remaining > 0 ? h('span', { class: 'pcard-injury', title: `${p.life.injury.name} · ${p.life.injury.remaining} partidos afuera`, 'aria-label': 'Lesionado' }, '🤕') : null,
    h('div', { class: 'pcard-art' }, entityImage(state,p,false)),
    h('div', { class: 'pcard-name' }, p.name),
    h('div', { class: 'pcard-role' }, roleLabel(p)),
  );
}
