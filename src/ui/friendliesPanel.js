import { h, field, formModal, replace, toast } from './dom.js';
import { app } from './app-context.js';
import { crest } from './components.js';
import { icon } from './icons.js';
import { runBroadcast } from './broadcast.js';
import { shownTeamEloDelta } from '../core/elo.js';
import { FRIENDLY_RULES, friendliesOf, playFriendly, checkFriendly, deleteFriendly, randomFriendlyPair } from '../core/friendlies.js';

// ---------- Amistosos ----------
// Un partido suelto entre dos clubes, que se ve en vivo como cualquier otro. Mueve el ELO de los clubes (a mitad de peso);
// no toca estadísticas, hinchas ni DT.

const teamName = (state, id) => state.teams.get(id)?.name ?? 'Club eliminado';

function outcomeText(f) {
  const r = f.result;
  if (r.pens) return `Se definió por penales (${r.pens.home}-${r.pens.away})`;
  if (r.golden) return `Gol de oro a los ${r.golden}′`;
  if (r.extraTime) return r.home === r.away ? 'Empate después de la prórroga' : 'Se definió en la prórroga';
  return r.home === r.away ? 'Empate' : 'En los 90′';
}

async function newFriendly(host, button) {
  const state = app.session.state;
  const teams = [...state.teams.values()].filter((t) => !t.archived).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  if (teams.length < 2) return;
  const pick = (selected) => h('select', { required: true }, teams.map((t) => h('option', { value: t.id, selected: t.id === selected ? true : null }, t.name)));
  const home = pick(teams[0].id), away = pick(teams[1].id);
  const rule = h('select', null, Object.entries(FRIENDLY_RULES).map(([k, v]) => h('option', { value: k, selected: k === 'extra_pens' ? true : null }, v)));
  const neutral = h('input', { type: 'checkbox' });
  const result = await formModal({
    title: 'Nuevo amistoso', submitLabel: 'Jugar',
    body: [
      field('Local', home), field('Visitante', away),
      field('Si empatan', rule, 'El gol de oro se juega en la prórroga: el primero que convierte gana.'),
      h('label', { class: 'check' }, neutral, h('span', null, 'Cancha neutral')),
      h('p', { class: 'muted small' }, 'Los amistosos mueven el ELO de los clubes, a mitad de peso que un partido oficial. No cuentan para estadísticas, hinchas ni DT.'),
    ],
    // Solo valida: el partido se juega en la transmisión, cuando se cierra el formulario.
    onSubmit: () => {
      const opts = { homeId: home.value, awayId: away.value, rule: rule.value, neutral: neutral.checked };
      checkFriendly(app.session.state, opts);
      return opts;
    },
  });
  if (!result) return;
  broadcastFriendly(host, button, result);
}

function broadcastFriendly(host, button, opts) {
  const state = app.session.state;
  const title = `Amistoso · ${teamName(state, opts.homeId)} vs ${teamName(state, opts.awayId)}`;
  runBroadcast({ host, button, title,
    execute: (s) => [playFriendly(s, opts).match],
    onFinish: () => app.refresh() });
}

// Aleatorio: dos clubes al azar, con prórroga y penales, en la cancha del primero.
function randomFriendly(host, button) {
  let pair;
  try { pair = randomFriendlyPair(app.session.state); } catch (err) { toast(err.message, 'error'); return; }
  broadcastFriendly(host, button, { ...pair, rule: 'extra_pens', neutral: false });
}

// Cuánto ELO movió (los amistosos viejos, de antes de que contaran, no tienen el dato).
function eloText(f) {
  if (!f.elo) return '';
  const fmt = (d) => { const v = Math.round(shownTeamEloDelta(d)); return v > 0 ? `+${v}` : v < 0 ? `${v}` : '±0'; };
  return ` · ELO ${fmt(f.elo[0])} / ${fmt(f.elo[1])}`;
}

function friendlyRow(state, f, fresh) {
  const r = f.result;
  const winner = r.home > r.away ? 0 : r.away > r.home ? 1 : r.pens ? (r.pens.home > r.pens.away ? 0 : 1) : null;
  const side = (id, i) => h('span', { class: `fr-team${winner === i ? ' is-winner' : ''}${i ? ' is-away' : ''}` },
    i ? null : crest(state, state.teams.get(id), 'sm'), h('span', null, teamName(state, id)), i ? crest(state, state.teams.get(id), 'sm') : null);
  const goals = (t) => f.goals.filter((g) => g.t === t).map((g) => h('li', null, h('b', null, `${g.m}′`), ` ${g.name}${g.pen ? ' (penal)' : ''}`));
  return h('li', { class: `fr-item${fresh ? ' is-fresh' : ''}` },
    h('details', null,
      h('summary', null,
        h('div', { class: 'fr-line' }, side(f.homeId, 0),
          h('span', { class: 'fr-score' }, `${r.home} - ${r.away}`, r.pens ? h('small', null, `(${r.pens.home}-${r.pens.away} pen.)`) : null),
          side(f.awayId, 1)),
        h('small', { class: 'fr-sub' }, `Amistoso #${f.n} · ${outcomeText(f)}${f.neutral ? ' · cancha neutral' : ''}`)),
      h('div', { class: 'fr-detail' },
        h('div', { class: 'fr-goals' },
          h('div', null, h('small', null, teamName(state, f.homeId)), f.goals.some((g) => g.t === 0) ? h('ul', null, goals(0)) : h('p', { class: 'muted small' }, 'Sin goles')),
          h('div', null, h('small', null, teamName(state, f.awayId)), f.goals.some((g) => g.t === 1) ? h('ul', null, goals(1)) : h('p', { class: 'muted small' }, 'Sin goles'))),
        f.reds.length ? h('p', { class: 'small' }, '🟥 ', f.reds.map((x) => `${x.name} (${x.m}′)`).join(' · ')) : null,
        h('p', { class: 'muted small' }, `Tiros al arco: ${f.stats[0].onTarget} - ${f.stats[1].onTarget}`,
          f.coaches.some(Boolean) ? ` · DT: ${f.coaches[0] ?? '—'} y ${f.coaches[1] ?? '—'}` : '', ` · ${FRIENDLY_RULES[f.rule]}`, eloText(f)),
        h('button', { class: 'btn btn-small btn-ghost', type: 'button', onclick: async () => { await app.session.run((s) => deleteFriendly(s, f.id)); app.refresh(); } }, icon('trash', 14), 'Borrar'))));
}

export function friendliesPanel(state) {
  const all = friendliesOf(state);
  const list = h('ol', { class: 'fr-list' });
  const more = h('button', { class: 'btn btn-small btn-ghost', type: 'button', hidden: all.length <= 5 });
  let open = false;
  const draw = () => {
    replace(list, all.slice(0, open ? all.length : 5).map((f, i) => friendlyRow(state, f, i === 0 && f.n === state.meta.friendlyCount && f.seq === state.meta.seq)));
    more.textContent = open ? 'Ver menos' : `Ver los ${all.length}`;
  };
  more.onclick = () => { open = !open; draw(); };
  draw();
  const host = h('div', { class: 'broadcast-host' });
  const few = state.teams.size < 2 ? true : null;
  const play = h('button', { class: 'btn btn-primary btn-small', type: 'button', disabled: few, onclick: () => newFriendly(host, play) }, icon('play', 16), 'Nuevo amistoso');
  const random = h('button', { class: 'btn btn-small', type: 'button', disabled: few, title: 'Juegan dos clubes al azar',
    onclick: () => randomFriendly(host, random) }, '🎲 Aleatorio');
  return h('section', { class: 'panel fr-panel' },
    h('div', { class: 'panel-head' }, h('h2', null, '🤝 Amistosos'), h('div', { class: 'fr-actions' }, random, play)),
    host,
    all.length ? [list, more] : h('p', { class: 'muted' }, 'Elegí dos clubes y hacelos jugar un partido suelto, en vivo: con prórroga, penales o gol de oro. Mueve el ELO de los clubes a mitad de peso.'));
}
