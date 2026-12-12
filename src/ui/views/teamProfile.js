import { clubPowerButton } from '../powersParts.js';
import { supporters, mediaOf } from '../../core/prestige.js';
import { mediaBadge } from '../components.js';
import { offerSolo } from '../soloTeam.js';
import { disableSolo } from '../../core/soloTeams.js';
import { favoriteButton } from '../teamOrganization.js';
import { clubCoaches } from './coaches.js';
import { derbies } from '../derbies.js';
import { h, confirmDialog, toast } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { crest, avatar, tierBadge, draftBadge, emptyState, link, personLink, teamLink, playerCard, eloBar, posClass, ROLE_SHORT, showElo, levelBadge } from '../components.js';
import { greatnessOf } from '../../core/greatness.js';
import { guard } from '../actions.js';
import { openTeamForm, openPersonForm, openBulkForm } from '../forms.js';
import { icon } from '../icons.js';
import { removeTeam } from '../../core/teams.js';
import { isPlayerRole } from '../../core/constants.js';
import { completeness, tierOf, rankOf, membersOf, membersByGroup, headCoachOf, transfersOfTeam, squadSize, squadFull, SQUAD_LIMIT } from '../../core/selectors.js';
import { generatePlayerForTeam } from '../../core/decisions.js';
import { teamCareerPanel } from '../careerParts.js';
import { fanChip, fansPanel } from '../fansParts.js';
import { moneyChip, economyPanel } from '../economyParts.js';
import { eraChip, derbyWeekStrip, identityPanel } from '../clubParts.js';
import { presidentPanel } from '../presidentParts.js';
import { economyEnabled, economyOf, money } from '../../core/economy.js';
import { teamYearMatches } from '../yearMatches.js';

const KIND_TEXT = { transfer: 'Transferencia', signing: 'Fichaje', release: 'Baja', loan: 'Préstamo', loanEnd: 'Vuelta de préstamo' };
const viewState = { mode: 'list' }; // 'list' | 'pitch'

export function teamView(teamId, tab) {
  const state = app.session.state;
  const uid = state.meta.id;
  const team = state.teams.get(teamId);
  if (!team) {
    return universeShell({ active: 'teams', content: emptyState('Ese equipo no existe', 'Puede que lo hayas eliminado.', h('a', { class: 'btn btn-primary', href: `#/u/${uid}/teams` }, 'Volver a equipos'), 'teams') });
  }
  const current = team.archived || tab === 'history' ? 'history' : tab==='derbies'?'derbies':tab === 'members' ? 'members' : 'summary';
  const { rank, total } = rankOf(state, team.id);
  const tier = tierOf(state, team.id);
  const great = greatnessOf(state, team.id);
  const fmt1 = (n) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 });

  const captain=state.stints.get(team.captainStint);
  const captainLabel=captain && captain.toSeq==null ? h('p',null,'Capitán · ',personLink(state,captain.personId)) : null;
  const banner = h(
    'section',
    { class: `banner hero-club glow-${tier || 'none'}` },
    h('div', { class: 'banner-main' }, h('div', { class: 'crest-halo' }, crest(state, team, 'xl')), h('div', { class: 'banner-text' }, h('p', { class: 'crumb' }, link(`#/u/${uid}/teams`, '‹ Equipos')), h('h1', { class: 'banner-title' }, team.name), captainLabel, draftBadge(state, team.id))),
    h(
      'div',
      { class: 'banner-stats' },
      h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, 'Tier'), tierBadge(tier, 'lg')),
      h('div', { class: 'stat stat-great' }, h('span', { class: 'stat-label' }, 'Nivel'), levelBadge(great, 'lg'),
        great ? h('small', null, `${fmt1(great.score)} de grandeza · ${great.rank}.º de ${great.total}`) : h('small', null, 'Sin historia todavía')),
      h('div', { class: 'stat stat-elo' }, h('span', { class: 'stat-label' }, 'ELO'), eloBar(team.elo, { big: true, level: null })),
      h('div',{class:'stat supporters'},h('span',{class:'stat-label'},'Hinchada'),h('strong',null,supporters(state,team).toLocaleString('es-AR')),h('small',null,'seguidores'),team.archived?null:fanChip(team),team.archived?null:eraChip(team)),
      economyEnabled(state)&&!team.soloPlayerId&&!team.archived?h('div',{class:'stat stat-money'},h('span',{class:'stat-label'},'Caja'),h('strong',null,money(economyOf(state,team).money)),moneyChip(state,team)):null,
      rank === null ? null : h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, 'Puesto por ELO'), h('span', { class: 'stat-value' }, `${rank}º`, h('small', null, ` de ${total}`))),
    ),
    team.archived ? h('p', { class: 'muted' }, 'Equipo archivado') : h(
      'div',
      { class: 'banner-actions' }, favoriteButton(team), clubPowerButton(state, team),
      h('button',{class:'btn btn-small btn-on-dark',onclick:async()=>{
        const done=team.soloPlayerId ? await guard(()=>app.session.run(s=>disableSolo(s,team.id))) : await offerSolo(team);
        if(done) await app.refresh();
      }},team.soloPlayerId?'Jugador único · Volver a plantilla normal':'Activar jugador único'),
      generatePlayerButton(state, team),
      h('button', { class: 'btn btn-small btn-on-dark', type: 'button', onclick: () => openTeamForm({ team }).then((r) => r && app.refresh()) }, icon('edit', 16), 'Editar equipo'),
      h('button', { class: 'btn btn-small btn-on-dark', type: 'button', onclick: () => deleteTeam(team) }, icon('trash', 16), 'Eliminar equipo'),
    ),
  );

  const tabs = h(
    'div',
    { class: 'tabs', role: 'tablist' },
    team.archived ? null : h('a', { class: `tab${current === 'summary' ? ' is-active' : ''}`, role: 'tab', 'aria-selected': String(current === 'summary'), href: `#/u/${uid}/team/${team.id}` }, 'Resumen'),
    team.archived ? null : h('a', { class: `tab${current === 'members' ? ' is-active' : ''}`, role: 'tab', 'aria-selected': String(current === 'members'), href: `#/u/${uid}/team/${team.id}/members` }, 'Miembros'),
    team.archived?null:h('a',{class:'tab'+(current==='derbies'?' is-active':''),role:'tab','aria-selected':String(current==='derbies'),href:'#/u/'+uid+'/team/'+team.id+'/derbies'},'Clásicos'),
    h('a', { class: `tab${current === 'history' ? ' is-active' : ''}`, role: 'tab', 'aria-selected': String(current === 'history'), href: `#/u/${uid}/team/${team.id}/history` }, 'Historia'),
  );

  return universeShell({ active: 'teams', content: [banner, derbyWeekStrip(state, team), tabs, current === 'summary' && !team.soloPlayerId ? clubCoaches(state,team) : null, current === 'members' ? membersTab(state, team) :
    current==='derbies'?derbies(state,team):current === 'history' ? [teamCareerPanel(state, team.id), teamYearMatches(state, team)] : [identityPanel(state, team), presidentPanel(state, team), fansPanel(state, team), economyPanel(state, team), summaryTab(state, team)]] });
}

async function deleteTeam(team) {
  const state = app.session.state;
  const n = membersOf(state, team.id).length;
  const ok = await confirmDialog({
    title: `Eliminar a ${team.name}`,
    message: [
      n ? `Sus ${n} ${n === 1 ? 'miembro pasa' : 'miembros pasan'} a ser agentes libres.` : 'El equipo no tiene miembros.',
      'Si el equipo ya tuvo transferencias, se conserva archivado para no perder la historia de los jugadores.',
    ],
    confirmLabel: 'Eliminar equipo',
    danger: true,
  });
  if (!ok) return;
  if (await guard(() => app.session.run((s) => removeTeam(s, team.id)), 'Equipo eliminado.')) app.go(`#/u/${state.meta.id}/teams`);
}

function posChip(role, count) {
  return h('span', { class: `pos-chip ${posClass(role)}` }, h('b', null, ROLE_SHORT[role]), count);
}

function summaryTab(state, team) {
  const uid = state.meta.id;
  const c = completeness(state, team.id);
  const members = membersOf(state, team.id);
  const count = (role) => members.filter((p) => p.role === role).length;
  const dt = headCoachOf(state, team.id);
  const others = members.filter((p) => !isPlayerRole(p.role) || p.secondRole).length;

  const statusPanel = c.complete
    ? h('p', { class: 'callout callout-ok' }, icon('check', 18), team.soloPlayerId?'Jugador único · Habilitado para competir.':'Plantel completo: tiene al menos un arquero y un jugador de campo.')
    : h('p', { class: 'callout callout-warn' }, icon('whistle', 18), `Plantel incompleto: falta ${c.missing.join(' y ')}. Necesita al menos un arquero y un jugador de campo.`);

  const xs = transfersOfTeam(state, team.id).slice(0, 8);
  return h(
    'div',
    { class: 'two-col' },
    h(
      'section',
      { class: 'panel' },
      h('h2', null, 'Plantel'),
      statusPanel,
      h('div', { class: 'pos-chips', 'aria-label': 'Jugadores por posición' }, posChip('arquero', count('arquero')), posChip('defensor', count('defensor')), posChip('mediocampista', count('mediocampista')), posChip('delantero', count('delantero'))),
      h(
        'dl',
        { class: 'facts' },
        h('dt', null, 'Jugadores'), h('dd', null, c.players),
        h('dt', null, 'Directiva y cuerpo técnico'), h('dd', null, others),
        h('dt', null, 'Director técnico'), h('dd', null, dt ? personLink(state, dt.id) : h('span', { class: 'muted' }, 'Sin director técnico')),
      ),
      h('a', { class: 'btn btn-primary', href: `#/u/${uid}/team/${team.id}/members` }, 'Ver y editar miembros'),
    ),
    h(
      'section',
      { class: 'panel' },
      h('h2', null, 'Últimos movimientos'),
      xs.length
        ? h('ul', { class: 'list' }, xs.map((x) => h('li', null, h('span', { class: `chip chip-${x.kind}` }, KIND_TEXT[x.kind]), ' ', personLink(state, x.personId), ' ', h('span', { class: 'muted' }, x.fromTeamId === team.id ? '→ ' : '← '), x.fromTeamId === team.id ? teamLink(state, x.toTeamId) : teamLink(state, x.fromTeamId))))
        : h('p', { class: 'muted' }, 'Este equipo todavía no tuvo transferencias, fichajes ni bajas.'),
    ),
  );
}

function modeToggle() {
  const btn = (mode, ic, label) =>
    h('button', { class: `seg${viewState.mode === mode ? ' is-active' : ''}`, type: 'button', 'aria-pressed': viewState.mode === mode, onclick: () => { viewState.mode = mode; app.refresh(); } }, icon(ic, 16), label);
  return h('div', { class: 'segmented', role: 'group', 'aria-label': 'Vista de miembros' }, btn('list', 'list', 'Lista'), btn('pitch', 'pitch', 'Cancha'));
}

function groupSection(state, uid, g, offset = 0) {
  return h(
    'section',
    { class: 'group', 'aria-label': g.title },
    h('h3', { class: 'group-title' }, g.title, h('span', { class: 'group-count' }, g.members.length)),
    h('div', { class: 'grid grid-pcards' }, g.members.map((p, i) => playerCard(state, p, { i: i + offset }))),
  );
}

// Vista cancha: los jugadores ubicados por línea (delanteros arriba, arquero abajo).
function pitchView(state, uid, groups) {
  const lines = ['delantero', 'mediocampista', 'defensor', 'arquero'].map((role) => groups.find((g) => g.role === role));
  const anyPlayer = lines.some((g) => g.members.length);
  const pitch = h(
    'div',
    { class: 'pitch', role: 'group', 'aria-label': 'Jugadores en la cancha' },
    h('div', { class: 'pitch-marks', 'aria-hidden': 'true' }, h('i', { class: 'pm-half' }), h('i', { class: 'pm-circle' }), h('i', { class: 'pm-box pm-box-top' }), h('i', { class: 'pm-box pm-box-bottom' })),
    anyPlayer
      ? lines.map((g) =>
          h('div', { class: 'pitch-row', 'data-line': g.role }, g.members.map((p, i) =>
            h('a', { class: `token ${posClass(p.role)}${app.consumeFlash(p.id) ? ' is-new' : ''}`, href: `#/u/${uid}/person/${p.id}`, style: `--i:${Math.min(i, 14)}`, title: p.name },
              avatar(state, p, 'md'), h('span', { class: 'token-name' }, p.name), mediaBadge(mediaOf(state,p))))),
        )
      : h('p', { class: 'pitch-empty' }, 'Todavía no hay jugadores para ubicar en la cancha.'),
  );
  const staff = groups.filter((g) => !isPlayerRole(g.role) && g.members.length);
  return [pitch, staff.length ? h('h3', { class: 'subhead' }, 'Directiva y cuerpo técnico') : null, staff.map((g) => groupSection(state, uid, g))];
}

function membersTab(state, team) {
  const uid = state.meta.id;
  const all = membersByGroup(state, team.id);
  const groups = all.filter((g) => g.members.length);
  return h(
    'section',
    null,
    h(
      'div',
      { class: 'page-head page-head-tight' },
      h('h2', null, 'Miembros'),
      h('div', { class: 'actions actions-wrap' }, groups.length ? modeToggle() : null, team.soloPlayerId?null:h('button', { class: 'btn btn-small', type: 'button', onclick: () => openBulkForm({ teamId: team.id }) }, 'Agregar varios integrantes'), team.soloPlayerId?null:h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openPersonForm({ teamId: team.id }).then((r) => r && app.refresh()) }, icon('plus', 18), 'Agregar miembro')),
    ),
    groups.length
      ? viewState.mode === 'pitch'
        ? pitchView(state, uid, all)
        : groups.map((g) => groupSection(state, uid, g))
      : emptyState('Este club todavía no tiene miembros', 'Sumá jugadores, un director técnico, directivos y a quien quieras. Para competir necesita al menos un arquero y un jugador de campo.', h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => openPersonForm({ teamId: team.id }).then((r) => r && app.refresh()) }, icon('plus', 20), 'Agregar el primer miembro'), 'free'),
    loanedOut(state, team),
  );
}

// Jugadores del club que están a préstamo en otros clubes (vuelven al terminar el año).
function loanedOut(state, team) {
  const away = [...state.stints.values()].filter((st) => st.toSeq == null && st.loan?.ownerId === team.id)
    .map((st) => ({ st, person: state.persons.get(st.personId) })).filter((x) => x.person && !x.person.archived);
  if (!away.length) return null;
  return h('section', { class: 'loaned-out' },
    h('h3', { class: 'group-title' }, '🔁 A préstamo en otros clubes', h('span', { class: 'group-count' }, away.length)),
    h('ul', { class: 'list' }, away.map(({ st, person }) => h('li', null, personLink(state, person.id), h('span', { class: 'muted' }, ' en '), teamLink(state, st.teamId),
      h('span', { class: 'muted small' }, ` · vuelve al terminar el Año ${st.loan.until}${st.loan.option ? ` · opción de compra ${money(st.loan.option)}` : ''}`)))));
}

// Botón "Generar jugador": un toque, un jugador (puesto y nombre automáticos). Con 25, queda deshabilitado.
function generatePlayerButton(state, team) {
  if (team.soloPlayerId) return null;
  const size = squadSize(state, team.id);
  const full = squadFull(state, team.id);
  const label = full ? (size > SQUAD_LIMIT ? `Plantel completo: ${size} de ${SQUAD_LIMIT}` : `Plantel completo: ${SQUAD_LIMIT} jugadores`) : 'Generar jugador';
  return h('button', {
    class: 'btn btn-small btn-on-dark', type: 'button', disabled: full ? true : null,
    title: full ? 'No entran más jugadores. Se libera lugar con salidas o retiros.' : `Crea un jugador con nombre y puesto automáticos (${size} de ${SQUAD_LIMIT}).`,
    onclick: async () => {
      let person = null;
      if (await guard(() => app.session.run((s) => { person = generatePlayerForTeam(s, team.id); }))) {
        toast(`Llegó ${person.name} (${ROLE_LABEL[person.role] ?? person.role}).`, 'ok');
        await app.refresh();
      }
    },
  }, icon('plus', 16), label);
}
const ROLE_LABEL = { arquero: 'arquero', defensor: 'defensor', mediocampista: 'mediocampista', delantero: 'delantero' };
