import { h, formModal, toast } from './dom.js';
import { app } from './app-context.js';
import { teamLink } from './components.js';
import { guard } from './actions.js';
import { teamOf } from '../core/selectors.js';
import { powersEnabled } from '../core/powers.js';
import {
  traitCatalog, deckOf, scratchableTraits, scratchTrait, giftTrait, removeGiftedTrait, giftProblem,
  personLife, giftedTraitsOf, traitFamily, hasTraits, GIFT_SLOTS,
  scratchablePresidentTraits, scratchPresidentTrait, presidentGiftProblem, giftPresidentTrait, removePresidentTrait,
} from '../core/traitDeck.js';
import { clubLifeEnabled } from '../core/clubTraits.js';
import { TIERS, TIER_ORDER, tierOf } from '../core/traitRarity.js';
import { tierClass, tierTag, tierName, TIER_ICON } from './traitTier.js';
import { sfx } from './sound.js';
import { confetti } from './fx.js';
import { motion } from './settings.js';

// ---------- Rasgos desbloqueables (UI) ----------
// Rascas en el perfil de cada persona y la cuadrilla (álbum) en Poderes → Rasgos.

const SCRATCH_GOAL = 900; // píxeles de "raspado" para destapar arrastrando

// Tarjetas tapadas en el perfil: una por cada rasgo de la persona que todavía no está en la cuadrilla.
export function scratchCards(state, person) {
  const keys = scratchableTraits(state, person);
  if (!keys.length) return null;
  const catalog = traitCatalog();
  return h('div', { class: 'scratch-row' }, keys.map((key) => scratchCard(key, catalog[key], (s) => scratchTrait(s, person.id, key))));
}

// Lo mismo para los rasgos del presidente, en la ficha del club.
export function presidentScratchCards(state, team) {
  const keys = scratchablePresidentTraits(state, team);
  if (!keys.length) return null;
  const catalog = traitCatalog();
  return h('div', { class: 'scratch-row' }, keys.map((key) => scratchCard(key, catalog[key], (s) => scratchPresidentTrait(s, team.id, key))));
}

function scratchCard(key, def, doScratch) {
  let rubbed = 0, last = null, done = false;
  // La rareza se ve desde afuera: la tarjeta tapada ya tiene el color (bronce, plata, dorado o mítico).
  const tier = tierOf(def);
  const hidden = tier === 'normal' ? 'Rasgo escondido' : `¡Rasgo ${TIERS[tier].label.toLowerCase()}!`;
  const foil = h('span', { class: 'scratch-foil', 'aria-hidden': 'true' }, h('b', null, tier === 'normal' ? '🎟️' : TIER_ICON[tier]), h('span', null, hidden), h('small', null, 'Raspá para descubrirlo'));
  const prize = h('span', { class: 'scratch-prize' }, h('b', { 'aria-hidden': 'true' }, def.emoji), h('span', null, def.label), tierTag(def));
  const card = h('button', {
    type: 'button', class: `scratch-card${tierClass(def)}`, 'aria-label': `${hidden}: raspá o tocá para descubrirlo`,
    onpointerdown: (e) => { last = [e.clientX, e.clientY]; },
    onpointerup: () => { last = null; },
    onpointerleave: () => { last = null; },
    onpointermove: (e) => {
      if (!last || done) return;
      rubbed += Math.hypot(e.clientX - last[0], e.clientY - last[1]);
      last = [e.clientX, e.clientY];
      foil.style.opacity = String(Math.max(0, 1 - rubbed / SCRATCH_GOAL));
      if (rubbed >= SCRATCH_GOAL) reveal();
    },
    onclick: () => reveal(),
  }, prize, foil);

  async function reveal() {
    if (done) return;
    done = true;
    card.classList.add('is-revealed');
    foil.style.opacity = '0';
    card.setAttribute('aria-label', `Rasgo: ${def.label}`);
    const ok = await guard(() => app.session.run(doScratch));
    if (!ok) return;
    celebrate(tier);
    toast(tier === 'normal' ? `¡Encontraste ${def.label} ${def.emoji}! Ya está en tu cuadrilla.`
      : `${TIER_ICON[tier]} ¡${TIERS[tier].label}! Encontraste ${def.label} ${def.emoji}. Ya está en tu cuadrilla.`, 'ok');
    setTimeout(() => app.refresh(), tier === 'mitico' ? 3200 : tier === 'normal' ? 1400 : 2200);
  }
  return card;
}

// Cuanto más raro, más festejo: sonido, brillo y (desde legendario) papelitos.
function celebrate(tier) {
  if (tier === 'normal') return;
  sfx.play('reveal');
  setTimeout(() => sfx.play('achievement'), 220);
  if (tier === 'legendario' || tier === 'mitico') setTimeout(() => sfx.play('stadiumGoal'), 500);
  if (!motion()) return;
  if (tier === 'extraordinario') confetti(1200);
  if (tier === 'legendario') confetti(2200);
  if (tier === 'mitico') { confetti(3200); setTimeout(() => confetti(2600), 900); }
}

// Lista de personas para elegir a quién regalarle un rasgo.
function personPicker(state, key, onPick) {
  const catalog = traitCatalog();
  const def = catalog[key];
  const fits = (p) => !p.archived && hasTraits(p) && (traitFamily(p) === 'coach' ? def.coach : def.player);
  const people = [...state.persons.values()].filter(fits).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const list = h('ul', { class: 'trait-pick-list' });
  const search = h('input', { type: 'search', placeholder: 'Buscar por nombre…', 'aria-label': 'Buscar persona' });
  const paint = () => {
    const q = search.value.trim().toLowerCase();
    const shown = people.filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, 40);
    list.replaceChildren(...(shown.length ? shown.map((p) => {
      const problem = giftProblem(state, p, key);
      const team = teamOf(state, p.id);
      return h('li', null, h('button', { type: 'button', class: 'trait-pick', disabled: problem ? true : null, title: problem ?? `Regalarle ${def.label}`, onclick: () => onPick(p) },
        h('strong', null, p.name), h('small', { class: 'muted' }, [traitFamily(p) === 'coach' ? 'DT' : 'Jugador', team ? ` · ${team.name}` : ' · Sin club', problem ? ` · ${problem}` : ''].join(''))));
    }) : [h('li', { class: 'muted' }, 'No hay nadie con ese nombre.')]));
  };
  search.addEventListener('input', paint);
  paint();
  return [search, list];
}

// Lista de clubes con presidente, para regalarle un rasgo de presidente.
function clubPicker(state, key, onPick) {
  const def = traitCatalog()[key];
  const clubs = [...state.teams.values()].filter((t) => !t.archived && t.club?.president).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const list = h('ul', { class: 'trait-pick-list' });
  const search = h('input', { type: 'search', placeholder: 'Buscar club o presidente…', 'aria-label': 'Buscar club' });
  const paint = () => {
    const q = search.value.trim().toLowerCase();
    const shown = clubs.filter((t) => !q || t.name.toLowerCase().includes(q) || t.club.president.name.toLowerCase().includes(q)).slice(0, 40);
    list.replaceChildren(...(shown.length ? shown.map((t) => {
      const problem = presidentGiftProblem(state, t, key);
      return h('li', null, h('button', { type: 'button', class: 'trait-pick', disabled: problem ? true : null, title: problem ?? `Regalarle ${def.label}`, onclick: () => onPick(t) },
        h('strong', null, t.club.president.name), h('small', { class: 'muted' }, `Presidente de ${t.name}${problem ? ` · ${problem}` : ''}`)));
    }) : [h('li', { class: 'muted' }, clubs.length ? 'No hay ningún club con ese nombre.' : 'Todavía ningún club tiene presidente: se eligen al cerrar la primera liga.')]));
  };
  search.addEventListener('input', paint);
  paint();
  return [search, list];
}

async function openGiftPresidentTrait(key) {
  const state = app.session.state;
  const def = traitCatalog()[key];
  let chosen = null;
  const body = [
    h('p', { class: 'muted' }, def.text),
    h('p', { class: 'muted small' }, `Gratis. Cada presidente puede tener hasta ${GIFT_SLOTS} rasgos regalados además de los suyos.`),
    ...clubPicker(state, key, (t) => { chosen = t; body[0].closest('form')?.requestSubmit?.(); }),
  ];
  await formModal({ title: `${def.emoji} Regalar ${def.label}`, submitLabel: 'Cerrar', body, onSubmit: () => true });
  if (!chosen) return;
  if (await guard(() => app.session.run((s) => giftPresidentTrait(s, chosen.id, key)), `${def.emoji} ${chosen.club.president.name} ahora es ${def.label}.`)) await app.refresh();
}

// Desde ✨ Poderes del club: rasgos del presidente.
export async function openPresidentTraits(team) {
  const state = app.session.state;
  const catalog = traitCatalog();
  const pres = team.club?.president;
  if (!pres) return;
  const gifted = (pres.gifted ?? []).filter((k) => (pres.traits ?? []).includes(k));
  const unlocked = Object.keys(deckOf(state).unlocked).filter((k) => catalog[k]?.president);
  let action = null;
  const submit = (e) => e.currentTarget.closest('form')?.requestSubmit?.();
  const body = [
    h('p', { class: 'muted small' }, `Regalados: ${gifted.length} de ${GIFT_SLOTS}. Los rasgos propios del presidente no se pueden sacar.`),
    gifted.length ? h('div', null, h('h3', { class: 'pw-sub' }, 'Sacar un rasgo regalado'),
      h('div', { class: 'pw-grid' }, gifted.map((k) => h('button', { type: 'button', class: 'pw-card trait-gifted', onclick: (e) => { action = ['remove', k]; submit(e); } },
        h('span', { class: 'pw-emoji', 'aria-hidden': 'true' }, catalog[k].emoji), h('strong', null, catalog[k].label), h('small', null, 'Sacar'))))) : null,
    h('h3', { class: 'pw-sub' }, 'Regalar de tu cuadrilla'),
    unlocked.length ? h('div', { class: 'pw-grid' }, unlocked.map((k) => {
      const problem = presidentGiftProblem(state, team, k);
      return h('button', { type: 'button', class: `pw-card${tierClass(catalog[k])}`, disabled: problem ? true : null, title: problem ?? catalog[k].text, onclick: (e) => { action = ['gift', k]; submit(e); } },
        h('span', { class: 'pw-emoji', 'aria-hidden': 'true' }, catalog[k].emoji), h('strong', null, catalog[k].label), h('small', null, problem ? 'No se puede' : 'Regalar'));
    })) : h('p', { class: 'muted' }, 'Todavía no desbloqueaste rasgos de presidente. Rascalos en la ficha de los clubes.'),
  ];
  await formModal({ title: `🎁 Rasgos de ${pres.name} (presidente de ${team.name})`, submitLabel: 'Cerrar', body, onSubmit: () => true });
  if (!action) return;
  const [what, k] = action;
  const ok = await guard(() => app.session.run((s) => (what === 'gift' ? giftPresidentTrait(s, team.id, k) : removePresidentTrait(s, team.id, k))),
    what === 'gift' ? `${catalog[k].emoji} ${pres.name} ahora es ${catalog[k].label}.` : `Le sacaste ${catalog[k].label} a ${pres.name}.`);
  if (ok) await app.refresh();
}
export const canEditPresidentTraits = (state, team) => clubLifeEnabled(state) && !!team.club?.president && !team.soloPlayerId;

export async function openGiftTrait(key) {
  const state = app.session.state;
  const def = traitCatalog()[key];
  if (def.president) return openGiftPresidentTrait(key);
  let chosen = null;
  const body = [
    h('p', { class: 'muted' }, def.text),
    h('p', { class: 'muted small' }, `Gratis. Cada persona puede tener hasta ${GIFT_SLOTS} rasgos regalados además de los de nacimiento.`),
    ...personPicker(state, key, (p) => { chosen = p; body[0].closest('form')?.requestSubmit?.(); }),
  ];
  await formModal({ title: `${def.emoji} Regalar ${def.label}`, submitLabel: 'Cerrar', body, onSubmit: () => true });
  if (!chosen) return;
  if (await guard(() => app.session.run((s) => giftTrait(s, chosen.id, key)), `${def.emoji} ${chosen.name} ahora es ${def.label}.`)) await app.refresh();
}

// Desde el perfil (✨ Poderes de la persona): regalar uno de la cuadrilla o sacar uno regalado.
export async function openPersonTraits(person) {
  const state = app.session.state;
  const catalog = traitCatalog();
  const life = personLife(state, person);
  const gifted = giftedTraitsOf(life);
  const unlocked = Object.keys(deckOf(state).unlocked).filter((k) => catalog[k] && (traitFamily(person) === 'coach' ? catalog[k].coach : catalog[k].player));
  let action = null;
  const submit = (e) => e.currentTarget.closest('form')?.requestSubmit?.();
  const body = [
    h('p', { class: 'muted small' }, `Regalados: ${gifted.length} de ${GIFT_SLOTS}. Los rasgos de nacimiento no se pueden sacar.`),
    gifted.length ? h('div', null, h('h3', { class: 'pw-sub' }, 'Sacar un rasgo regalado'),
      h('div', { class: 'pw-grid' }, gifted.map((k) => h('button', { type: 'button', class: 'pw-card trait-gifted', onclick: (e) => { action = ['remove', k]; submit(e); } },
        h('span', { class: 'pw-emoji', 'aria-hidden': 'true' }, catalog[k].emoji), h('strong', null, catalog[k].label), h('small', null, 'Sacar'))))) : null,
    h('h3', { class: 'pw-sub' }, 'Regalar de tu cuadrilla'),
    unlocked.length ? h('div', { class: 'pw-grid' }, unlocked.map((k) => {
      const problem = giftProblem(state, person, k);
      return h('button', { type: 'button', class: `pw-card${tierClass(catalog[k])}`, disabled: problem ? true : null, title: problem ?? catalog[k].text, onclick: (e) => { action = ['gift', k]; submit(e); } },
        h('span', { class: 'pw-emoji', 'aria-hidden': 'true' }, catalog[k].emoji), h('strong', null, catalog[k].label), h('small', null, problem ? 'No se puede' : 'Regalar'));
    })) : h('p', { class: 'muted' }, 'Tu cuadrilla está vacía. Rascá rasgos en los perfiles de otras personas para desbloquearlos.'),
  ];
  await formModal({ title: `🎁 Rasgos de ${person.name}`, submitLabel: 'Cerrar', body, onSubmit: () => true });
  if (!action) return;
  const [what, k] = action;
  const ok = await guard(() => app.session.run((s) => (what === 'gift' ? giftTrait(s, person.id, k) : removeGiftedTrait(s, person.id, k))),
    what === 'gift' ? `${catalog[k].emoji} ${person.name} ahora es ${catalog[k].label}.` : `Le sacaste ${catalog[k].label} a ${person.name}.`);
  if (ok) await app.refresh();
}

// Poderes → Rasgos: el álbum, por rareza. Desbloqueados a color, bloqueados tapados (con el color de su rareza).
export function deckPanel(state) {
  const catalog = traitCatalog();
  const { unlocked } = deckOf(state);
  const keys = Object.keys(catalog);
  const have = keys.filter((k) => unlocked[k]).length;
  const on = powersEnabled(state);
  const card = (k) => {
    const def = catalog[k];
    const got = unlocked[k];
    const who = got ? [def.player ? 'Jugadores' : null, def.coach ? 'DT' : null, def.president ? 'Presidentes' : null].filter(Boolean).join(' y ') : null;
    return got
      ? h('button', { type: 'button', class: `pw-card trait-unlocked${tierClass(def)}`, disabled: on ? null : true, title: def.text, onclick: () => openGiftTrait(k) },
        h('span', { class: 'pw-emoji', 'aria-hidden': 'true' }, def.emoji), h('strong', null, def.label), h('small', null, who),
        got.personId && state.persons.get(got.personId) ? h('span', { class: 'trait-found muted' }, 'Rascado en ', state.persons.get(got.personId).name)
          : got.name ? h('span', { class: 'trait-found muted' }, 'Rascado en ', got.name, state.teams.get(got.teamId) ? ` (${state.teams.get(got.teamId).name})` : '') : null)
      : h('div', { class: `pw-card trait-locked${tierClass(def)}`, title: 'Todavía no lo encontraste' },
        h('span', { class: 'pw-emoji', 'aria-hidden': 'true' }, '❔'), h('strong', null, 'Sin descubrir'), h('small', null, def.tier ? tierName(def) : 'Bloqueado'));
  };
  const sections = TIER_ORDER.map((tier) => {
    const list = keys.filter((k) => tierOf(catalog[k]) === tier);
    if (!list.length) return null;
    const got = list.filter((k) => unlocked[k]).length;
    const head = tier === 'normal' ? 'Normales' : `${TIER_ICON[tier]} ${TIERS[tier].label}${tier === 'mitico' ? '' : 's'}`;
    const odds = tier === 'normal' ? 'Los tiene cualquiera' : `${String(TIERS[tier].odds * 100).replace('.', ',')} % de chance al nacer`;
    return h('div', { class: `trait-tier-block tier-block-${tier}` },
      h('h3', { class: 'pw-sub' }, `${head} · ${got}/${list.length}`, h('small', { class: 'muted' }, ` · ${odds}`)),
      h('div', { class: 'pw-grid trait-album' }, list.map(card)));
  });
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', null, `🎴 Rasgos · tu cuadrilla (${have} de ${keys.length})`)),
    h('p', { class: 'muted' }, 'Los rasgos arrancan bloqueados. Cuando veas una tarjeta 🎟️ en el perfil de un jugador o un DT, o en el presidente de un club, raspala: el rasgo pasa a tu cuadrilla. Después tocalo acá para regalárselo a quien quieras. Es gratis, y cada persona puede tener hasta ', String(GIFT_SLOTS), ' rasgos regalados.'),
    h('p', { class: 'muted small' }, 'Además de sus rasgos normales, cada persona tiene una chance al nacer de traer uno especial: 🥉 raro, 🥈 extraordinario, 🥇 legendario o 🌟 mítico. Del mítico hay uno solo y lo puede tener una sola persona a la vez.'),
    ...sections);
}

// Ayudin activo: lista corta para la página de Poderes.
export function aidPanel(state) {
  const teams = [...state.teams.values()].filter((t) => !t.archived && t.ayudin);
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', null, '🍀 Ayudas')),
    h('p', { class: 'muted' }, 'El ayudin y el super ayudin se prenden desde ✨ Poderes en el perfil de cada club.'),
    teams.length ? h('ul', { class: 'aid-list' }, teams.map((t) => h('li', null, teamLink(state, t.id), h('small', { class: 'muted' }, t.superAyudin ? ' · super ayudin' : ' · ayudin'))))
      : h('p', { class: 'muted' }, 'Ningún club tiene ayudin activo.'));
}
