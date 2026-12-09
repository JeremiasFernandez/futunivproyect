import { h, field, formModal, toast } from './dom.js';
import { app } from './app-context.js';
import { universeShell } from './shell.js';
import { crest, teamLink, personLink } from './components.js';
import { CLUB_POWERS, DEBT_REASONS, useClubPower, powersLog, powersEnabled, clubScale, personPowersFor, usePersonPower, WHISPERS, SEVERITIES, REJUVENATE_MIN_AGE } from '../core/powers.js';
import { teamOf } from '../core/selectors.js';
import { isPlayerRole } from '../core/constants.js';
import { economyEnabled, money } from '../core/economy.js';
import { clubLifeEnabled } from '../core/clubTraits.js';
import { canUseSuperAyudin } from '../core/ayudin.js';
import { updateTeam } from '../core/teams.js';
import { guard } from './actions.js';
import { openPersonTraits, openPresidentTraits, canEditPresidentTraits, deckPanel, aidPanel } from './traitDeckParts.js';
import { hasTraits } from '../core/traitDeck.js';

// ---------- Poderes de dios (UI) ----------
// Botón ✨ en el perfil del club: elegís un poder, completás lo que pida y listo.
// El mundo nunca sabe que fuiste vos; acá (Eventos → Poderes) queda tu historial secreto.

const KIND = { help: ['Ayudar', 'pw-help'], punish: ['Castigar', 'pw-punish'], debt: ['Endeudar', 'pw-debt'], mixed: ['Ayudar o castigar', 'pw-debt'] };
const amountInput = (value) => h('input', { type: 'number', min: 1, step: 1000, value, required: true, inputmode: 'numeric' });

function available(state, team, def) {
  if (def.needs === 'economy') return economyEnabled(state) && !team.soloPlayerId;
  if (def.needs === 'club') return clubLifeEnabled(state) && !team.soloPlayerId;
  return true;
}

// Formulario de cada poder: devuelve { body, read } o null si no pide nada.
function paramsFor(state, team, power) {
  const scale = clubScale(state, team);
  if (power === 'rain') {
    const amount = amountInput(scale);
    return { body: [field('¿Cuánta plata le cae?', amount, `Referencia: una temporada de sueldos de ${team.name} es ${money(scale)}.`)], read: () => ({ amount: amount.value }) };
  }
  if (power === 'debt') {
    const amount = amountInput(scale);
    const reason = h('select', null, h('option', { value: '' }, 'Al azar'), DEBT_REASONS.map((r) => h('option', { value: r }, r)));
    return { body: [field('¿Cuánto le deben?', amount, `Referencia: una temporada de sueldos de ${team.name} es ${money(scale)}. Con una deuda de más de eso queda inhibido para fichar.`),
      field('¿Qué dicen las noticias?', reason)], read: () => ({ amount: amount.value, reason: reason.value }) };
  }
  if (power === 'patron') {
    const seasons = h('select', null, [1, 2, 3].map((n) => h('option', { value: n }, `${n} ${n === 1 ? 'temporada' : 'temporadas'}`)));
    return { body: [field('¿Cuánto tiempo se queda?', seasons, 'Mientras esté, los sponsors del club se duplican.')], read: () => ({ seasons: seasons.value }) };
  }
  if (power === 'afa') {
    const fine = h('input', { type: 'number', min: 0, step: 1000, value: economyEnabled(state) && !team.soloPlayerId ? Math.round(scale / 4) : 0, inputmode: 'numeric' });
    const points = h('input', { type: 'number', min: 0, max: 99, step: 1, value: 3, inputmode: 'numeric' });
    return { body: [economyEnabled(state) && !team.soloPlayerId ? field('Multa', fine, 'Poné 0 para no multar.') : null,
      field('Puntos que le quitan', points, 'Se descuentan en la liga que está jugando. Poné 0 para no quitar.')], read: () => ({ fine: fine.value, points: points.value }) };
  }
  if (power === 'fire') {
    const pct = h('select', null, [[0.25, 'Un cuarto de la cancha'], [0.5, 'La mitad'], [0.75, 'Tres cuartos']].map(([v, l]) => h('option', { value: v, selected: v === 0.5 ? true : null }, l)));
    const matches = h('input', { type: 'number', min: 1, max: 20, step: 1, value: 5, inputmode: 'numeric' });
    return { body: [field('¿Cuánto se quema?', pct), field('¿Por cuántos partidos de local?', matches)], read: () => ({ pct: pct.value, matches: matches.value }) };
  }
  if (power === 'stadium') {
    const cap = team.club?.stadium?.capacity ?? 20000;
    const seats = h('input', { type: 'number', min: 500, step: 500, value: Math.round(cap * 0.25 / 500) * 500 || 5000, inputmode: 'numeric' });
    return { body: [field('¿Cuántos lugares nuevos?', seats, `Hoy entran ${cap.toLocaleString('es-AR')} personas.`)], read: () => ({ seats: seats.value }) };
  }
  return null;
}

async function cast(team, power) {
  const state = app.session.state;
  const def = CLUB_POWERS[power];
  const params = paramsFor(state, team, power);
  const done = await formModal({
    title: `${def.emoji} ${def.label} · ${team.name}`, submitLabel: 'Usar poder', danger: def.kind !== 'help',
    body: [h('p', { class: 'muted' }, def.text), ...(params?.body ?? []), h('p', { class: 'muted small' }, '🤫 Nadie va a saber que fuiste vos.')],
    onSubmit: () => app.session.run((s) => useClubPower(s, team.id, power, params?.read() ?? {})),
  });
  if (done) { toast(`${def.emoji} ${done.text}`, 'ok'); await app.refresh(); }
}

// Ayudin y super ayudin: antes estaban en la ficha del club. La lógica sigue en core/ayudin.js y updateTeam.
function aidControls(state, team) {
  const aidBtn = h('button', { type: 'button', class: 'btn btn-small aid-toggle', 'aria-pressed': String(!!team.ayudin), title: 'Da una pequeña ventaja de suerte en los próximos partidos.' });
  const superBtn = h('button', { type: 'button', class: 'btn btn-small aid-toggle', title: 'Refuerza ligeramente el ayudin mientras el club esté en descenso.' });
  const paint = () => {
    const t = app.session.state.teams.get(team.id);
    aidBtn.setAttribute('aria-pressed', String(!!t.ayudin));
    aidBtn.textContent = t.ayudin ? '🍀 ayudin · activado' : '🍀 ayudin · desactivado';
    superBtn.hidden = !canUseSuperAyudin(app.session.state, team.id);
    superBtn.setAttribute('aria-pressed', String(!!t.superAyudin));
    superBtn.textContent = t.superAyudin ? '🍀🍀 super ayudin · activado' : '🍀🍀 super ayudin · desactivado';
  };
  aidBtn.onclick = async () => {
    const t = app.session.state.teams.get(team.id);
    if (await guard(() => app.session.run((s) => updateTeam(s, team.id, { ayudin: !t.ayudin })))) { paint(); app.refresh(); }
  };
  superBtn.onclick = async () => {
    const t = app.session.state.teams.get(team.id);
    if (await guard(() => app.session.run((s) => updateTeam(s, team.id, { superAyudin: !t.superAyudin })))) { paint(); app.refresh(); }
  };
  paint();
  return h('div', { class: 'aid-box' }, h('h3', { class: 'pw-sub' }, 'Ayudas'), h('div', { class: 'aid-buttons' }, aidBtn, superBtn),
    h('p', { class: 'muted small' }, 'El super ayudin aparece cuando el club ya jugó cinco partidos con ayudin y está en zona de descenso.'));
}

export async function openClubPowers(team) {
  const state = app.session.state;
  let chosen = null;
  const on = powersEnabled(state);
  const presCard = canEditPresidentTraits(state, team)
    ? h('button', { type: 'button', class: 'pw-card pw-debt', title: `Regalale un rasgo de tu cuadrilla a ${team.club.president.name} o sacale uno regalado.`, onclick: (e) => { chosen = '$president'; e.currentTarget.closest('form')?.requestSubmit?.(); } },
      h('span', { class: 'pw-emoji', 'aria-hidden': 'true' }, '🎁'), h('strong', null, 'Rasgos del presidente'), h('small', null, 'Regalar o sacar'))
    : null;
  const grid = h('div', { class: 'pw-grid' }, presCard, Object.entries(CLUB_POWERS).map(([key, def]) => {
    const ok = available(state, team, def);
    return h('button', { type: 'button', class: `pw-card ${KIND[def.kind][1]}`, disabled: ok ? null : true,
      title: ok ? def.text : 'Necesita la economía o la vida de los clubes activadas', onclick: (e) => { chosen = key; e.currentTarget.closest('form')?.requestSubmit?.(); } },
      h('span', { class: 'pw-emoji', 'aria-hidden': 'true' }, def.emoji), h('strong', null, def.label), h('small', null, KIND[def.kind][0]));
  }));
  await formModal({ title: `✨ Poderes sobre ${team.name}`, submitLabel: 'Cerrar', body: [aidControls(state, team),
    on ? h('h3', { class: 'pw-sub' }, 'Poderes') : null,
    on ? h('p', { class: 'muted small' }, 'Gratis, directos y secretos. Elegí qué hacerle.') : h('p', { class: 'muted small' }, 'Los demás poderes están desactivados en Configuración.'),
    on ? grid : null], onSubmit: () => true });
  if (chosen === '$president') await openPresidentTraits(team);
  else if (chosen) await cast(team, chosen);
}

export function clubPowerButton(state, team) {
  if (team.archived) return null;
  return h('button', { class: 'btn btn-small btn-on-dark pw-button', type: 'button', title: 'Poderes de dios', onclick: () => openClubPowers(team) }, '✨ Poderes');
}

// ---------- Poderes sobre personas ----------
function personParams(state, person, power) {
  const num = (value, min, max) => h('input', { type: 'number', min, max, step: 1, value, inputmode: 'numeric' });
  if (power === 'bless' || power === 'curse' || power === 'shield') {
    const matches = num(power === 'shield' ? 10 : 5, 1, 38);
    return { body: [field('¿Por cuántos partidos?', matches)], read: () => ({ matches: matches.value }) };
  }
  if (power === 'bolt') {
    const sev = h('select', null, Object.entries(SEVERITIES).map(([k, v]) => h('option', { value: k, selected: k === 'media' ? true : null }, v)));
    return { body: [field('¿Qué tan grave?', sev)], read: () => ({ severity: sev.value }) };
  }
  if (power === 'miracle') {
    const injured = (person.life?.injury?.remaining ?? 0) > 0;
    const mode = h('select', null, [injured ? ['heal', `Curarlo (${person.life.injury.name.toLowerCase()})`] : null, ['young', 'Sacarle años']].filter(Boolean).map(([k, v]) => h('option', { value: k }, v)));
    const years = num(3, 1, 15);
    const yearsField = field('¿Cuántos años menos?', years, `Hoy tiene ${person.life?.age ?? '—'} años.`);
    const sync = () => { yearsField.hidden = mode.value !== 'young'; };
    mode.addEventListener('change', sync); sync();
    return { body: [field('¿Qué milagro?', mode), yearsField], read: () => ({ mode: mode.value, years: years.value }) };
  }
  if (power === 'rejuvenate') {
    const now = isPlayerRole(person.role) ? person.life?.age : person.coachLife?.age;
    const age = num(REJUVENATE_MIN_AGE, REJUVENATE_MIN_AGE, Math.max(REJUVENATE_MIN_AGE, (now ?? 99) - 1));
    const back = person.retired ? ` Está retirado: vuelve y queda libre para ${isPlayerRole(person.role) ? 'que lo fiche un club' : 'dirigir'}.` : '';
    return { body: [field('¿Hasta qué edad?', age, `Hoy tiene ${now ?? '—'} años. Mínimo ${REJUVENATE_MIN_AGE}.${back}`)], read: () => ({ age: age.value }) };
  }
  if (power === 'whisper') {
    const mode = h('select', null, Object.entries(WHISPERS).map(([k, v]) => h('option', { value: k }, v)));
    return { body: [field('¿Qué le susurrás?', mode)], read: () => ({ mode: mode.value }) };
  }
  if (power === 'pdebt') {
    const amount = h('input', { type: 'number', min: 1, step: 1000, value: 500000, inputmode: 'numeric' });
    return { body: [field('¿De cuánto es la deuda?', amount)], read: () => ({ amount: amount.value }) };
  }
  return null;
}

async function castPerson(person, power, def) {
  const state = app.session.state;
  const params = personParams(state, person, power);
  const done = await formModal({
    title: `${def.emoji} ${def.label} · ${person.name}`, submitLabel: 'Usar poder', danger: def.kind === 'punish' || def.kind === 'debt',
    body: [h('p', { class: 'muted' }, def.text), ...(params?.body ?? []), h('p', { class: 'muted small' }, '🤫 Nadie va a saber que fuiste vos.')],
    onSubmit: () => app.session.run((s) => usePersonPower(s, person.id, power, params?.read() ?? {})),
  });
  if (done) { toast(`${def.emoji} ${done.text}`, 'ok'); await app.refresh(); }
}

export async function openPersonPowers(person) {
  const state = app.session.state;
  const powers = personPowersFor(state, person);
  let chosen = null;
  const traitsCard = h('button', { type: 'button', class: 'pw-card pw-debt', title: 'Regalale un rasgo de tu cuadrilla o sacale uno regalado.', onclick: (e) => { chosen = '$traits'; e.currentTarget.closest('form')?.requestSubmit?.(); } },
    h('span', { class: 'pw-emoji', 'aria-hidden': 'true' }, '🎁'), h('strong', null, 'Rasgos'), h('small', null, 'Regalar o sacar'));
  const grid = h('div', { class: 'pw-grid' }, hasTraits(person) ? traitsCard : null, Object.entries(powers).map(([key, def]) =>
    h('button', { type: 'button', class: `pw-card ${KIND[def.kind][1]}`, title: def.text, onclick: (e) => { chosen = key; e.currentTarget.closest('form')?.requestSubmit?.(); } },
      h('span', { class: 'pw-emoji', 'aria-hidden': 'true' }, def.emoji), h('strong', null, key === 'prodigy' && person.coachLife?.prodigy ? 'Sacarle el prodigio' : def.label), h('small', null, KIND[def.kind][0]))));
  await formModal({ title: `✨ Poderes sobre ${person.name}`, submitLabel: 'Cerrar', body: [h('p', { class: 'muted small' }, 'Gratis, directos y secretos. Elegí qué hacerle.'), grid], onSubmit: () => true });
  if (chosen === '$traits') await openPersonTraits(person);
  else if (chosen) await castPerson(person, chosen, powers[chosen]);
}

export function personPowerButton(state, person) {
  if (!powersEnabled(state) || person.archived || (!hasTraits(person) && !Object.keys(personPowersFor(state, person)).length)) return null;
  return h('button', { class: 'btn btn-small btn-on-dark pw-button', type: 'button', title: 'Poderes de dios', onclick: () => openPersonPowers(person) }, '✨ Poderes');
}

// Historial secreto: Eventos → Poderes.
export function powersView() {
  const state = app.session.state;
  const log = powersLog(state);
  const target = (e) => {
    if (e.target?.type === 'team') return [crest(state, state.teams.get(e.target.id), 'sm'), teamLink(state, e.target.id)];
    if (e.target?.type === 'person') return personLink(state, e.target.id);
    return null;
  };
  return universeShell({
    active: 'powers',
    content: [
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'kicker' }, 'Lo que solo vos sabés'), h('h1', null, `✨ Poderes (${log.length})`))),
      !powersEnabled(state) ? h('p', { class: 'callout callout-warn' }, 'Los poderes están desactivados en Configuración.') : null,
      aidPanel(state),
      deckPanel(state),
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, '📜 Historial')),
        h('p', { class: 'muted' }, 'Para usar un poder, entrá al perfil de un club, un jugador o un DT y tocá ✨ Poderes. El mundo no se entera: las noticias cuentan otra historia. Acá queda la verdad.'),
        log.length ? h('ol', { class: 'pw-log' }, log.map((e) => h('li', { class: KIND[e.kind]?.[1] ?? '' },
          h('span', { class: 'pw-emoji', 'aria-hidden': 'true' }, e.emoji),
          h('div', null, h('p', { class: 'pw-target' }, target(e)), h('strong', null, e.label), h('small', { class: 'muted' }, e.text)),
          h('small', { class: 'pw-n muted' }, `#${e.n}`))))
          : h('p', { class: 'muted' }, 'Todavía no usaste ningún poder.')),
    ],
  });
}
