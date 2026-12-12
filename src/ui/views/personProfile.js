import { personPowerButton } from '../powersParts.js';
import { scratchCards } from '../traitDeckParts.js';
import { personPresidency } from '../presidentParts.js';
import { fanClubFact } from '../fanClubParts.js';
import { coachDerbies } from '../coachDerbies.js';
import { isCoach } from '../../core/constants.js';
import { coachProfile } from './coaches.js';
import { rumorsOfPerson, RUMOR_LEVELS } from '../../core/rumors.js';
import { valueChart } from '../valueChart.js';
import { h } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { deletePerson } from '../personDelete.js';
import { crest, emptyState, teamLink, roleLabel, playerCard, eloBar, posClass } from '../components.js';
import { guard, moveWithChecks } from '../actions.js';
import { openPersonForm, openMoveDialog } from '../forms.js';
import { icon } from '../icons.js';
import { isPlayerRole, ROLES } from '../../core/constants.js';
import { activeStintOf, teamOf, stintHistory, transfersOfPerson } from '../../core/selectors.js';
import { playerCareerPanel } from '../careerParts.js';
import { historyIndex } from '../../core/statistics.js';
import { lifeOf } from '../../core/lives.js';
import { settings } from '../settings.js';
import { valueText } from '../economyParts.js';
import { coachTraitChips, coachSummary, reputationText, coachMoodChip, philosophyText } from '../coachParts.js';
import { coachLifeOf } from '../../core/coachLife.js';
import { coachTrajectoryView, coachEvolutionView } from '../coachCareerView.js';
import { favoriteButton, moodChip, bondChip, traitChips, moodPanel, bondPanel, traitsPanel, ageText, milestoneList, relationsPanel, requestCard, injuryChip, injuryPanel } from '../lifeParts.js';
import { playerYearMatches, coachYearMatches } from '../yearMatches.js';
import { contractOf, contractText } from '../../core/playerContracts.js';
import { marketOn } from '../../core/transferMarket.js';
import { money } from '../../core/economy.js';

const KIND_TEXT = { transfer: 'Transferencia', signing: 'Fichaje', release: 'Baja', loan: 'Préstamo', loanEnd: 'Vuelta de préstamo' };
const START_TEXT = { created: 'Alta en el club', transfer: 'Transferencia', signing: 'Fichaje', role_change: 'Cambio de rol', loan: 'A préstamo', loanEnd: 'Vuelta de préstamo' };
const END_TEXT = { expired: 'Contrato finalizado', transfer: 'Transferido', release: 'Liberado', replaced: 'Reemplazado como DT', dismissed: 'Despedido', resigned: 'Renunció', removed: 'Eliminado', team_removed: 'El club se eliminó', role_change: 'Cambió de rol', retired: 'Se retiró', interim_end: 'Fin del interinato' };

// Pestañas del perfil: Resumen (estado actual), Carrera (estadísticas) e Historia (biografía, clubes y transferencias).
// "history" se mantiene como ruta de Carrera para no romper enlaces anteriores.
const TABS = [['', 'Resumen'], ['/history', 'Carrera'], ['/bio', 'Historia']];

function quickFact(label, value, wide = false) {
  return h('div', { class: `quick-fact${wide ? ' quick-fact-wide' : ''}` }, h('small', null, label), h('strong', null, value));
}

export function personView(personId, tab) {
  const state = app.session.state;
  const uid = state.meta.id;
  const person = state.persons.get(personId);
  if (!person) {
    return universeShell({ active: '', content: emptyState('Esa persona no existe', 'Puede que la hayas eliminado.', h('a', { class: 'btn btn-primary', href: `#/u/${uid}/teams` }, 'Volver a equipos'), 'free') });
  }
  const team = teamOf(state, person.id);
  const isPlayer = isPlayerRole(person.role);
  const history = stintHistory(state, person.id).slice().reverse();
  const moves = transfersOfPerson(state, person.id);
  const playedBefore = history.some((stint) => isPlayerRole(stint.role)) || historyIndex(state).byPlayer.has(personId);
  const canShowCareer = isPlayer || playedBefore;
  let life = canShowCareer ? lifeOf(state, person) : null;
  const coach = isCoach(person) || history.some((s) => isCoach(s));
  // DT puro (nunca jugó): perfil propio con Resumen, Trayectoria y Evolución.
  // Un ex jugador que hoy es DT también ve el perfil de DT, con una pestaña extra para su carrera de jugador.
  const exPlayer = coach && canShowCareer && isCoach(person) && !isPlayerRole(person.role) && !person.secondRole;
  const pureCoach = coach && (!canShowCareer || exPlayer);
  const playerLife = exPlayer ? life : null;
  if (exPlayer) life = null;
  const cl = pureCoach ? coachLifeOf(state, person) : null;
  const current = tab === 'player' && exPlayer ? 'player' : tab === 'history' && (canShowCareer || pureCoach) ? 'career' : tab === 'bio' ? 'bio' : tab === 'derbies' && coach ? 'derbies' : 'summary';

  const retiredText = person.role === 'presidente' ? 'Ex presidente' : 'Retirado';
  const status = person.archived ? 'Persona archivada' : person.retired ? retiredText : null;
  const banner = h(
    'section',
    { class: `banner banner-person profile-hero ${posClass(person.role)}${person.life?.traits?.includes('elegido') && !person.retired ? ' is-chosen' : ''}` },
    h('div', { class: 'person-card' }, playerCard(state, person, { size: 'xl', href: false })),
    h(
      'div',
      { class: 'person-info' },
      h('p', { class: 'crumb' }, team ? h('a', { href: `#/u/${uid}/team/${team.id}/members` }, `‹ ${team.name}`) : h('a', { href: `#/u/${uid}/free` }, '‹ Agentes libres')),
      h('div', { class: 'profile-title' }, h('h1', { class: 'banner-title' }, person.name), (life || cl) && !person.archived ? favoriteButton(state, person, { onDark: true }) : null),
      h('p', { class: 'banner-sub' }, roleLabel(person), status ? h('span', { class: 'chip chip-status' }, status) : null,
        life?.youth ? h('span', { class: 'chip chip-youth', title: `Surgió de las inferiores de ${state.teams.get(life.youth)?.name ?? 'su club'}` }, '🌱 De las inferiores') : null),
      h('div', { class: 'quick-facts' },
        quickFact('Club', team ? h('span', { class: 'stat-team' }, crest(state, team, 'sm'), teamLink(state, team.id)) : person.retired ? retiredText : 'Agente libre', true),
        life ? quickFact('Edad', ageText(state, person, life)) : null,
        life && valueText(state, person) ? quickFact('Valor', valueText(state, person)) : null,
        life && marketOn(state) && contractOf(state, person) ? quickFact('Contrato', contractFact(state, person)) : null,
        life && loanFact(state, person) ? quickFact('🔁 A préstamo', loanFact(state, person)) : null,
        marketOn(state) && rumorsOfPerson(state, person.id).length ? quickFact('🗞️ Rumores', rumorFact(state, person)) : null,
        life ? quickFact('Ánimo', [moodChip(life), life.request ? h('span', { class: 'life-chip chip-wants-out' }, h('b', null, '🧳'), 'Quiere irse') : null]) : null,
        life && injuryChip(life) ? quickFact('Físico', injuryChip(life)) : null,
        life && team ? quickFact('Con la hinchada', bondChip(life.bonds[team.id] ?? 0)) : null,
        life ? quickFact('PJ · Goles', `${life.apps} · ${life.goals}`) : null,
        cl ? quickFact('Edad', person.retired ? `${cl.age} años · retirado` : `${cl.age} años`) : null,
        cl ? quickFact('Reputación', reputationText(state, person)) : null,
        cl ? quickFact('Ánimo', coachMoodChip(cl)) : null,
        cl ? quickFact('Filosofía', philosophyText(state, person)) : null,
        cl && team ? quickFact('Con la hinchada', bondChip(cl.bonds[team.id] ?? 0)) : null,
        cl ? quickFact('PJ · Títulos', `${cl.played} · ${cl.titles}`) : null,
        fanClubFact(state, person, team?.id),
      ),
      life ? traitChips(life.traits, life.gifted) : cl ? coachTraitChips(cl.traits, cl.gifted) : null,
      person.archived ? null : scratchCards(state, person),
      person.archived ? null : h(
        'div',
        { class: 'banner-actions' },
        h('button', { class: 'btn btn-small btn-on-dark', type: 'button', onclick: () => openPersonForm({ person }).then((r) => r && app.refresh()) }, icon('edit', 16), 'Editar'),
        personPowerButton(state, person),
        person.retired || (team && isCoach(person)) ? null : h('button', { class: 'btn btn-small btn-on-dark', type: 'button', onclick: () => openMoveDialog({ person, onChoose: (teamId) => moveWithChecks(person.id, teamId) }) }, icon('transfer', 16), team ? 'Transferir' : 'Fichar'),
        team ? h('button', { class: 'btn btn-small btn-on-dark', type: 'button', onclick: () => moveWithChecks(person.id, null) }, 'Liberar') : null,
        h('button', { class: 'btn btn-small btn-on-dark', type: 'button', onclick: () => deletePerson(person) }, icon('trash', 16), 'Eliminar'),
      ),
    ),
  );

  const tabList = [...(pureCoach ? [['', 'Resumen'], ['/bio', 'Trayectoria'], ['/history', 'Evolución'], ...(exPlayer ? [['/player', 'Como jugador']] : [])] : TABS), ...(coach ? [['/derbies', 'Clásicos']] : [])];
  const tabs = h('div', { class: 'tabs profile-tabs', role: 'tablist' }, tabList.filter(([suffix]) => suffix !== '/history' || canShowCareer || pureCoach).map(([suffix, label]) => {
    const key = suffix === '/history' ? 'career' : suffix === '/bio' ? 'bio' : suffix === '/player' ? 'player' : suffix === '/derbies' ? 'derbies' : 'summary';
    const selected = current === key;
    return h('a', { class: `tab${selected ? ' is-active' : ''}`, role: 'tab', 'aria-selected': String(selected), href: `#/u/${uid}/person/${personId}${suffix}` }, label);
  }));

  let body;
  if (current === 'derbies') {
    body = coachDerbies(state, person);
  } else if (current === 'player') {
    body = [playerCareerPanel(state, personId), h('section', { class: 'panel' }, h('h2', null, 'Biografía como jugador'), milestoneList(state, playerLife.milestones, { empty: 'Sin hitos.' }))];
  } else if (pureCoach) {
    body = current === 'career' ? coachEvolutionView(state, person) : current === 'bio' ? [coachTrajectoryView(state, person), coachYearMatches(state, person)] : coachSummary(state, person);
  } else if (current === 'career') {
    body = [
      isPlayer && settings.statistics === 'compact' ? h('section', { class: 'panel profile-elo' }, h('h2', null, 'ELO del jugador'), eloBar(person.elo, { big: true })) : null,
      playerCareerPanel(state, personId),
    ];
  } else if (current === 'bio') {
    const stintRows = history.map((s) => {
      const t = state.teams.get(s.teamId);
      return h(
        'li',
        { class: s.toSeq == null ? 'is-now' : '' },
        t ? crest(state, t, 'sm') : null,
        h('div', { class: 'timeline-body' }, teamLink(state, s.teamId),
          h('span', { class: 'muted small' }, `${ROLES[s.role].label}${s.secondRole ? ' + ' + ROLES[s.secondRole].label : ''}${s.roleLabel ? ` (${s.roleLabel})` : ''}`),
          h('span', { class: 'timeline-tags' }, s.toSeq == null ? h('span', { class: 'chip chip-now' }, 'Actual') : h('span', { class: 'muted small' }, `${START_TEXT[s.reason] || ''} → ${END_TEXT[s.endReason] || ''}`),
            life && life.bonds[s.teamId] !== undefined ? bondChip(life.bonds[s.teamId]) : null)),
      );
    });
    const moveRows = moves.map((x) => h('li', null, h('span', { class: `chip chip-${x.kind}` }, KIND_TEXT[x.kind]), ' ', teamLink(state, x.fromTeamId), h('span', { class: 'muted' }, ' → '), teamLink(state, x.toTeamId)));
    body = [
      life ? h('section', { class: 'panel' }, h('h2', null, 'Biografía'), milestoneList(state, life.milestones, { empty: 'Su historia empieza con el primer partido.' })) : null,
      h('div', { class: 'two-col' },
        h('section', { class: 'panel' }, h('h2', null, 'Clubes'), stintRows.length ? h('ol', { class: 'timeline' }, stintRows) : h('p', { class: 'muted' }, 'Todavía no pasó por ningún club.')),
        h('section', { class: 'panel' }, h('h2', null, 'Transferencias'), moveRows.length ? h('ul', { class: 'list' }, moveRows) : h('p', { class: 'muted' }, 'Todavía no tiene transferencias, fichajes ni bajas.'))),
      isPlayer ? playerYearMatches(state, person) : coach ? coachYearMatches(state, person) : null,
    ];
  } else {
    body = [
      life ? injuryPanel(state, life) : null,
      life ? requestCard(state, person) : null,
      life ? h('div', { class: 'life-grid' }, moodPanel(life), bondPanel(state, person, life, team?.id), traitsPanel(state, person, life)) : null,
      life ? h('div', { class: 'two-col' },
        life ? h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, 'Últimos hitos'),
          life.milestones.length > 5 ? h('a', { class: 'text-link small', href: `#/u/${uid}/person/${personId}/bio` }, 'Ver biografía') : null),
          milestoneList(state, life.milestones.slice(0, 5), { empty: 'Su historia empieza con el primer partido.' })) : null,
        life ? relationsPanel(state, person) : null) : null,
      life && marketOn(state) ? valueChart(state, person) : null,
      person.description ? h('section', { class: 'panel' }, h('h2', null, 'Descripción'), h('p', { class: 'prose' }, person.description)) : null,
      coach ? coachProfile(state, person) : null,
      personPresidency(state, person),
      !life && !coach && !person.description && !personPresidency(state, person) ? h('section', { class: 'panel' }, h('p', { class: 'muted' }, 'Sin más datos por ahora. Mirá la pestaña Historia para ver sus clubes.')) : null,
    ];
  }

  return universeShell({ active: '', content: [banner, tabs, body] });
}

// Contrato del jugador: hasta cuándo y cuánto cobra (y si se va libre o espera una oferta).
function contractFact(state, person) {
  const { contract, stint } = contractOf(state, person);
  const offer = person.life?.offer;
  const to = offer && state.teams.get(offer.toTeamId);
  return [h('span', null, contractText(state, contract)), h('small', { class: 'muted' }, ` · ${money(contract.salary)}/año`),

    contract.renewal ? h('span', { class: 'life-chip chip-wants-out' }, h('b', null, '✍️'), 'Negociando renovación') : null,
    to ? h('span', { class: 'life-chip chip-wants-out' }, h('b', null, offer.kind === 'loan' ? '🔁' : '💼'), offer.kind === 'loan' ? `Lo pide a préstamo ${to.name}` : `Lo quiere ${to.name}`) : null];
}

// Si está a préstamo: de qué club es, cuándo vuelve y si hay opción de compra.
function loanFact(state, person) {
  const st = contractOf(state, person)?.stint;
  const owner = st?.loan && state.teams.get(st.loan.ownerId);
  if (!owner) return null;
  return [h('span', null, 'Es de ', teamLink(state, owner.id)), h('small', { class: 'muted' },
    ` · vuelve al terminar el Año ${st.loan.until}${st.loan.option ? ` · opción de compra ${money(st.loan.option)}` : ''}`)];
}

// Clubes que lo quieren, con el nivel del rumor (1 se lo nombra … 4 casi confirmado).
function rumorFact(state, person) {
  const list = rumorsOfPerson(state, person.id).sort((a, b) => b.level - a.level).slice(0, 3);
  return [list.map((r, i) => h('span', null, i ? ', ' : '', teamLink(state, r.teamId), h('small', { class: 'muted' }, ` (${RUMOR_LEVELS[r.level].short.toLowerCase()})`))),
    h('div', null, h('a', { class: 'text-link small', href: `#/u/${state.meta.id}/rumors` }, 'Ver tablero'))];
}
