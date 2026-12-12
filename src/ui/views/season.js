import { finishedSeasonBlocker, deleteFinishedSeason } from '../../core/seasonDelete.js';
import { seasonCoaches } from '../../core/coachRivals.js';
import { shownTeamElo } from '../../core/elo.js';
import { greatnessScoreOf } from '../../core/greatness.js';
import { yearOf, setSeasonYear } from '../../core/years.js';
import { matchingLabelTeams } from '../../core/labelPlaces.js';
import { QUALIFICATION_SCOPES, phaseRoutesFor } from '../../core/qualification.js';
import { seasonTitles } from '../../core/titles.js';
import { recentResults } from '../../core/standings.js';
import { h, confirmDialog, replace, field, formModal, toast } from '../dom.js';
import { placaFecha, placaTabla } from '../placas.js';
import { app } from '../app-context.js';
import { offerSolo } from '../soloTeam.js';
import { universeShell } from '../shell.js';
import { emptyState, crest, tierBadge, showElo, link } from '../components.js';
import { leagueDateContext } from '../../core/leagueDateContext.js';
import { compEmblem, standingsTable, matchCard, bracketView } from '../compParts.js';
import { openSeasonRulesForm } from '../compForms.js';
import { openDraw } from '../draw.js';
import { celebrate } from '../fx.js';
import { guard } from '../actions.js';
import { icon } from '../icons.js';
import { rulesSummary } from './competition.js';
import { activeTeams, completeness, tierOf } from '../../core/selectors.js';
import { marketCanComplete } from '../../core/freeAgentMarket.js';
import { activeCompetitions, openSeasonOf, seasonMatches, seasonTies, seasonStandings, currentMatchday, seasonHasResults, pointsOf } from '../../core/compQueries.js';
import { availableLeagueTeams, addRemainingLeagueTeams, setSeasonParticipants, startSeason, resetSeason, discardSeason, validateStart, suggestParticipants } from '../../core/seasons.js';
import { simulateMatch, simulateMatchday } from '../../core/simulation.js';
import { qualifiersPerGroup, roundInfo } from '../../core/fixtures.js';
import { runBroadcast } from '../broadcast.js';
import { yearStatus, calendarRule } from '../../core/calendar.js';
import { quickSimBar } from '../quickSim.js';
import { devMode } from '../settings.js';
import { labelsOf } from '../teamOrganization.js';
import { pinnedFixtureDate, pinFixtureDate } from '../fixtureDate.js';
import { statisticsPanel } from './statistics.js';
import { computeStandings, computeVenueStandings } from '../../core/standings.js';

const STATUS = { setup: 'En preparación', active: 'En curso', finished: 'Finalizada' };
const STATUS_CHIP = { setup: 'chip-transfer', active: 'chip-signing', finished: 'chip-now' };
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const viewState = { teamSearch: new Map(), roundSummary: new Map(), pickSort: 'name', pickLabel: '' };
let saveChain = Promise.resolve();

export function seasonView(seasonId, tab) {
  const state = app.session.state;
  const uid = state.meta.id;
  const season = state.seasons.get(seasonId);
  if (!season) return universeShell({ active: 'comps', content: emptyState('Esa temporada no existe', 'Puede que la hayas descartado.', h('a', { class: 'btn btn-primary', href: `#/u/${uid}/comps` }, 'Volver a competiciones'), 'trophy') });
  const comp = state.competitions.get(season.competitionId);
  const matches = seasonMatches(state, season.id);
  const played = matches.filter((m) => m.result).length;
  const total = expectedMatches(state, season, matches);
  const titles = seasonTitles(season);

  const origins = season.qualificationOrigins || [];
  const compName = id => state.competitions.get(id)?.name || 'Competición';
  const originLabel = a => a.scope === 'recopa'
    ? (a.via === 'champion' ? 'Campeón de ' + compName(a.sourceId) : 'Subcampeón de ' + compName(a.sourceId) + ' (el campeón también ganó ' + compName(a.freedBy) + ')') + ' · ' + (state.seasons.get(a.sourceSeasonId)?.label || '')
    : a.scope === 'cup'
    ? (a.via === 'champion' ? 'Campeón de ' + compName(a.sourceId)
      : a.via === 'runnerUp' ? 'Subcampeón de ' + compName(a.sourceId) + ' (el campeón ya estaba clasificado)'
      : a.via === 'third' ? 'Tercero de ' + compName(a.sourceId)
      : a.via === 'fourth' ? 'Cuarto de ' + compName(a.sourceId) + ' (el tercero ya estaba clasificado)'
      : a.leaguePosition + '.º de ' + compName(a.leagueId) + ' · cupo que liberó el campeón de ' + compName(a.sourceId)) + ' · ' + (state.seasons.get(a.sourceSeasonId)?.label || '')
    : a.position+'.º · '+QUALIFICATION_SCOPES[a.scope]+' · '+(state.competitions.get(a.sourceId)?.name || 'Liga')+' · '+(state.seasons.get(a.sourceSeasonId)?.label || '');
  const entrants = origins.filter(a=>season.participantIds.includes(a.teamId));
  const originPanel = entrants.length ? h('details',{class:'panel'},h('summary',null,'Origen de los clasificados'),
    entrants.map(a=>h('p',null,h('strong',null,state.teams.get(a.teamId)?.name),' · ',originLabel(a)))) : null;
  const awards = season.qualificationAwards || [];
  const slotsPanel = awards.length ? h('details',{class:'panel'},h('summary',null,'Plazas otorgadas'),
    awards.map(a=>h('p',null,h('strong',null,state.teams.get(a.teamId)?.name),' · ',a.position+'.º del '+QUALIFICATION_SCOPES[a.scope],
      ' → ',state.competitions.get(a.targetId)?.name || 'Competición eliminada',' · Temporada '+a.targetNumber))) : null;
  const banner = h(
    'section',
    { class: `banner hero-comp kind-${comp.kind}` },
    h('div', { class: 'banner-main' }, compEmblem(state, comp, 'xl'), h('div', { class: 'banner-text' }, h('p', { class: 'crumb' }, link(`#/u/${uid}/comp/${comp.id}`, `‹ ${comp.name}`)), h('h1', { class: 'banner-title' }, season.label), h('span', { class: `chip ${STATUS_CHIP[season.status]}` }, STATUS[season.status]),
      h('button', { type: 'button', class: 'chip chip-year', title: 'Año del universo en que se juega esta edición. Tocá para cambiarlo.', onclick: () => changeYear(season) }, `📅 Año ${yearOf(season)}`))),
    h(
      'div',
      { class: 'banner-stats' },
      h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, 'Equipos'), h('span', { class: 'stat-value' }, season.participantIds.length)),
      season.status !== 'setup' ? h('div', { class: 'stat stat-progress' }, h('span', { class: 'stat-label' }, 'Partidos jugados'), h('span', { class: 'stat-value' }, played, h('small', null, ` de ${total}`)), h('div', { class: 'elo-track' }, h('div', { class: 'elo-fill', style: `--pct:${total ? Math.max(3, Math.round((played / total) * 100)) : 3}%` }))) : null,
      titles.map(title => {
        const team = state.teams.get(title.championId);
        return h('div', {class:'stat'}, h('span',{class:'stat-label'},title.tournament || 'Campeón'),
          h('span',{class:'stat-champ'},icon('crown',22),crest(state,team,'sm'),h('b',null,team.name)));
      }),
    ),
    h('div', { class: 'rules-chips' }, rulesSummary(comp.kind, season.config).map((t) => h('span', { class: 'chip' }, t))),
  );

  if (season.status === 'setup') return universeShell({ active: 'comps', content: [banner, originPanel, setupSection(state, season, comp)] });

  const tabs = comp.kind === 'league' ? [['table', 'Tabla']] : season.config.groups > 0 ? [['groups', 'Grupos'], ['bracket', 'Cuadro']] : [['bracket', 'Cuadro']];
  tabs.push(['fixture', 'Fixture'], ['stats', 'Estadísticas']);
  const current = tabs.some(([k]) => k === tab) ? tab : tabs[0][0];
  const body = current === 'stats' ? statisticsPanel(state, comp, season)
    : { table: tableTab, fixture: fixtureTab, groups: groupsTab, bracket: bracketTab }[current](state, season, comp);
  const canReset = season.status === 'active' && !seasonHasResults(state, season.id);
  return universeShell({
    active: 'comps',
    content: [
      banner, season.status === 'finished' ? waitingPanel(state, comp) : null, originPanel, slotsPanel,
      h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([k, label]) => h('a', { class: `tab${current === k ? ' is-active' : ''}`, role: 'tab', 'aria-selected': current === k, href: `#/u/${uid}/season/${season.id}/${k}` }, label))),
      body,
      season.status==='active' && comp.kind==='league' ? remainingLeaguePanel(state,season,season.participantIds).panel : null,
      canReset ? h('div', { class: 'season-foot' }, h('button', { class: 'btn btn-small btn-danger-outline', type: 'button', onclick: () => resetIt(season, comp) }, 'Reiniciar temporada')) : null,
      season.status === 'active' ? h('div', {class:'season-foot'}, h('button', {
        class:'btn btn-small btn-danger-outline', type:'button', onclick: () => discardIt(season, comp)
      }, icon('trash', 16), 'Borrar temporada en curso')) : null,
      season.status === 'finished' ? finishedFoot(state, season, comp) : null,
    ],
  });
}

// ---------- Preparación ----------
function remainingLeaguePanel(state,season,selected) {
  const panel=h('details',{class:'panel'},h('summary',null,'Enviar equipos restantes a otra liga'));
  const targets=activeCompetitions(state).filter(c=>c.kind==='league' && c.id!==season.competitionId
    && openSeasonOf(state,c.id)?.status!=='active');
  const menu=h('select',{'aria-label':'Liga para los equipos restantes'}, targets.map(c=>h('option',{value:c.id},c.name)));
  const preview=h('p',{class:'muted'});
  const send=h('button',{class:'btn btn-small',type:'button',onclick:async()=>{
    send.disabled=true;
    await saveChain;
    let destination;
    const ok=await guard(async()=>{destination=await app.session.run(s=>addRemainingLeagueTeams(s,season.id,menu.value));});
    if(ok) app.go('#/u/'+state.meta.id+'/season/'+destination.id);
    else refresh();
  }},'Agregar a la liga elegida');
  function refresh(){
    const remaining=availableLeagueTeams(state,season.id,selected);
    preview.textContent=remaining.length ? remaining.length+' disponibles · '+remaining.map(t=>t.name).join(', ') : 'Todos los equipos ya están anotados en una liga.';
    send.disabled=!targets.length || !remaining.length;
  }
  panel.addEventListener('toggle',refresh);
  panel.append(preview);
  if (targets.length) panel.append(menu,send);
  else panel.append(h('p',{class:'muted'},'Creá la liga de destino o elegí una que todavía pueda recibir equipos.'));
  refresh();
  return {panel,refresh};
}

function setupSection(state, season, comp) {
  const sel = new Set(season.participantIds);
  const guaranteed = new Set(matchingLabelTeams(state,season.config));
  const added = new Map([...state.teams.keys()].map((id, i) => [id, i]));
  // Un plantel incompleto que se puede completar con agentes libres cuenta como listo (ficha al empezar).
  const rosterOf = (id) => { const c = completeness(state, id); return { ...c, fillable: !c.complete && marketCanComplete(state, [id]) }; };
  const ready = (c) => c.complete || c.fillable;
  const teams = activeTeams(state).map((t) => ({ ...t, roster: rosterOf(t.id), addedAt: t.createdSeq ?? added.get(t.id) ?? 0 }));
  const SORTS = { name: ['Nombre', (a, b) => a.name.localeCompare(b.name, 'es')], elo: ['Mayor ELO', (a, b) => b.elo - a.elo || a.name.localeCompare(b.name, 'es')], level: ['Mayor nivel', (a, b) => greatnessScoreOf(state, b.id) - greatnessScoreOf(state, a.id) || b.elo - a.elo || a.name.localeCompare(b.name, 'es')], recent: ['Recién agregados', (a, b) => b.addedAt - a.addedAt] };
  const labels = labelsOf(state).filter((l) => teams.some((t) => t.labelIds?.includes(l.id)));
  if (!labels.some((l) => l.id === viewState.pickLabel)) viewState.pickLabel = '';
  const hasGroups = comp.kind === 'knockout' && season.config.groups > 0;
  const counter = h('strong', null, String(sel.size));
  const reason = h('p', { class: 'callout callout-warn', role: 'status' });
  const startBtn = h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => doStart(season, comp, saveChain) }, icon('play', 20), hasGroups ? 'Hacer el sorteo' : 'Iniciar temporada');
  const remaining = comp.kind==='league' ? remainingLeaguePanel(state,season,sel) : null;
  const grid = h('div', { class: 'pick-teams' });
  const search = h('input', { type: 'search', value: viewState.teamSearch.get(season.id) ?? '', placeholder: 'Buscar equipo', 'aria-label': 'Buscar equipo', oninput: () => {
    if (search.value) viewState.teamSearch.set(season.id, search.value);
    else viewState.teamSearch.delete(season.id);
    drawGrid();
  } });
  const review = h('button', {type:'button',class:'btn btn-small mobile-review','aria-pressed':'false',
    onclick:() => { review.setAttribute('aria-pressed', String(review.getAttribute('aria-pressed') !== 'true')); drawGrid(); }
  }, 'Solo elegidos');
  const tiles = new Map();
  const visible = (q = norm(search.value.trim())) => teams
    .filter((t) => (!q || norm(t.name).includes(q)) && (!viewState.pickLabel || t.labelIds?.includes(viewState.pickLabel)))
    .sort(SORTS[viewState.pickSort][1]);
  const sortSelect = h('select', { 'aria-label': 'Ordenar equipos', onchange: (e) => { viewState.pickSort = e.currentTarget.value; drawGrid(); } },
    Object.entries(SORTS).map(([k, [label]]) => h('option', { value: k, selected: viewState.pickSort === k }, label)));
  const labelSelect = labels.length ? h('select', { 'aria-label': 'Filtrar por etiqueta', onchange: (e) => { viewState.pickLabel = e.currentTarget.value; drawGrid(); } },
    h('option', { value: '' }, 'Todas las etiquetas'), labels.map((l) => h('option', { value: l.id, selected: viewState.pickLabel === l.id }, l.name))) : null;

  function status() {
    remaining?.refresh();
    counter.textContent = String(sel.size);
    try {
      validateStart(state, { ...season, participantIds: [...sel] });
      reason.hidden = true;
      startBtn.disabled = false;
    } catch (err) {
      reason.replaceChildren(icon('whistle', 18), err.message);
      reason.hidden = false;
      startBtn.disabled = true;
    }
  }
  function persist() {
    const ids = [...sel];
    saveChain = saveChain.then(() => guard(() => app.session.run((s) => setSeasonParticipants(s, season.id, ids))));
  }
  function syncTile(t) {
    const { button, check } = tiles.get(t.id);
    const on = sel.has(t.id);
    button.classList.toggle('is-on', on);
    button.setAttribute('aria-pressed', String(on));
    button.disabled = guaranteed.has(t.id) && ready(t.roster);
    check.replaceChildren(...(on ? [icon('check', 16)] : []));
  }
  function drawGrid() {
    const q = norm(search.value.trim());
    const list = visible(q).filter(t => review.getAttribute('aria-pressed') !== 'true' || sel.has(t.id));
    grid.replaceChildren(
      ...(list.length ? list.map((t) => {
        if (tiles.has(t.id)) return tiles.get(t.id).button;
        const c = t.roster;
        const check = h('span', { class: 'pick-check', 'aria-hidden': true });
        const button = h(
          'button',
          { class: 'pick-tile', type: 'button', title: c.complete ? '' : c.fillable ? `Falta ${c.missing.join(' y ')}: lo ficha entre los agentes libres` : `Falta ${c.missing.join(' y ')}`,
            onclick: async () => {
              if(guaranteed.has(t.id)) {
                if(!ready(t.roster) && await offerSolo(t)) { t.roster=rosterOf(t.id);syncTile(t);status(); }
                return;
              }
              if(!sel.has(t.id) && !ready(rosterOf(t.id))){
                if(!await offerSolo(t)) return;
                t.roster=rosterOf(t.id);
                button.title='Jugador único';button.querySelector('small').textContent='Jugador único';
              }
              if (sel.has(t.id)) sel.delete(t.id); else sel.add(t.id); syncTile(t); persist(); status(); if (review.getAttribute('aria-pressed') === 'true') drawGrid(); } },
          check,
          crest(state, t, 'md'),
          h('span', { class: 'pick-text' }, h('strong', null, t.name), h('small', null, c.complete ? `ELO ${showElo(shownTeamElo(t.elo))}` : c.fillable ? 'Ficha agentes libres' : 'Plantel incompleto'), guaranteed.has(t.id) ? h('small',null,'Clasifica por '+(state.meta.config.clubLabels || []).filter(l=>season.config.qualifyingLabelIds.includes(l.id) && t.labelIds.includes(l.id)).map(l=>l.name).join(', ')) : null, season.divisionReasons ? h('small', null, season.divisionReasons[t.id] ?? 'Selección manual') : null),
          tierBadge(tierOf(state, t.id)),
        );
        tiles.set(t.id, { button, check });
        syncTile(t);
        return button;
      }) : [h('p', { class: 'muted pick-empty' }, teams.length ? 'Ningún equipo coincide.' : 'Primero creá equipos y completá sus planteles.')]),
    );
  }
  const syncSelection = () => { teams.forEach((t) => tiles.has(t.id) && syncTile(t)); persist(); status(); drawGrid(); };
  // "Elegir todos" y "Quitar todos" actúan sobre lo que se ve (búsqueda y etiqueta incluidas).
  const all = () => { visible().forEach((t) => ready(t.roster) && sel.add(t.id)); syncSelection(); };
  const none = () => { visible().forEach((t) => !guaranteed.has(t.id) && sel.delete(t.id)); syncSelection(); };
  drawGrid();
  status();
  const notes = suggestParticipants(state, comp.id).notes;

  return h(
    'div',
    null,
    h(
      'section',
      { class: 'panel' },
      h('div', { class: 'page-head page-head-tight' }, h('h2', null, 'Equipos participantes'), h('p', { class: 'muted' }, counter, ' elegidos')),
      state.meta.divisions?.some(l=>l.id===comp.id) ? h('a',{class:'btn btn-small',href:'#/u/'+state.meta.id+'/year'},'Revisar divisiones y calendario') : null,
      notes.length ? h('div', { class: 'note' }, icon('star', 16), h('div', null, h('strong', null, 'Armado según la temporada anterior: '), notes.join(' '), ' Podés ajustarlo.')) : null,
      h('div', { class: 'toolbar picker-tools picker-filters' }, h('label', { class: 'picker-field' }, 'Ordenar', sortSelect), labelSelect ? h('label', { class: 'picker-field' }, 'Etiqueta', labelSelect) : null),
      h('div', { class: 'toolbar picker-tools' }, search, review, h('button', { class: 'btn btn-small', type: 'button', onclick: all }, 'Elegir todos'), h('button', { class: 'btn btn-small', type: 'button', onclick: none }, 'Quitar todos')),
      grid,
      remaining?.panel,
      reason,
    ),
    h(
      'section',
      { class: 'panel' },
      h('h2', null, 'Antes de empezar'),
      h('p', { class: 'muted' }, hasGroups ? 'Al empezar se sortean los grupos por bombos (según el tier de cada equipo) y se genera el fixture.' : comp.kind === 'league' ? 'Al empezar se genera el fixture completo de la temporada.' : 'Al empezar se arma el cuadro: los mejores sembrados se enfrentan a los más débiles y, si sobran lugares, pasan directo.'),
      h('div', { class: 'actions actions-wrap' }, startBtn, h('button', { class: 'btn', type: 'button', onclick: async () => { await saveChain; if (await openSeasonRulesForm(season)) app.refresh(); } }, icon('edit', 16), 'Editar reglas de la temporada'), h('button', { class: 'btn btn-danger-outline', type: 'button', onclick: () => discardIt(season, comp) }, icon('trash', 16), 'Descartar temporada')),
    ),
  );
}

async function doStart(season, comp, pending) {
  await pending;
  const ok = await guard(() => app.session.run((s) => startSeason(s, season.id)));
  if (!ok) return;
  const st = app.session.state;
  const started = st.seasons.get(season.id);
  app.refresh();
  if (started.structure.groups && started.structure.groups.length) openDraw(st, started);
  else celebrate({ kicker: 'Temporada en marcha', title: started.label, subtitle: `${started.participantIds.length} equipos · ${comp.name}`, visual: compEmblem(st, comp, 'xl'), sound: 'newgame' });
}

function finishedFoot(state, season, comp) {
  const blocker = finishedSeasonBlocker(state, season.id);
  return h('div', { class: 'season-foot' },
    h('button', { class: 'btn btn-small btn-danger-outline', type: 'button', disabled: !!blocker, title: blocker ?? '', onclick: () => deleteFinishedIt(season, comp) }, icon('trash', 16), 'Borrar temporada finalizada'),
    blocker ? h('p', { class: 'muted small' }, blocker) : null);
}

async function deleteFinishedIt(season, comp) {
  const ok = await confirmDialog({
    title: 'Borrar ' + season.label + ' · ' + comp.name,
    message: ['Se borran la temporada, sus partidos y cuadros, el título y los premios, las estadísticas, historiales y clásicos de esos partidos, y sus noticias.',
      'También se descuenta el ELO que ganaron o perdieron equipos y jugadores en esos partidos, y los partidos, goles y títulos de cada jugador y DT.',
      'Se conservan pases, edades, plata, hinchadas, retiros y elecciones. No se puede deshacer.'],
    confirmLabel: 'Borrar temporada', danger: true,
    typeToConfirm: String(100 + Math.floor(Math.random() * 900))
  });
  if (!ok) return;
  if (await guard(() => app.session.run((s) => deleteFinishedSeason(s, season.id)), 'Temporada borrada.')) app.go(`#/u/${app.session.id}/comp/${comp.id}`);
}

async function discardIt(season, comp) {
  const active = season.status === 'active';
  const ok = await confirmDialog({
    title: (active ? 'Borrar ' : 'Descartar ') + season.label + ' · ' + comp.name,
    message: active ? ['Se eliminarán definitivamente esta temporada, sus partidos, resultados y cuadro.',
      'Los cambios ya aplicados al universo, como ELO, hinchadas, contratos y transferencias, se conservan.']
      : ['Se borra esta temporada en preparación.'],
    confirmLabel: active ? 'Borrar temporada' : 'Descartar', danger: true,
    typeToConfirm: active ? String(100 + Math.floor(Math.random() * 900)) : null
  });
  if (!ok) return;
  if (await guard(() => app.session.run((s) => discardSeason(s, season.id, { activeConfirmed: active })), 'Temporada descartada.')) app.go(`#/u/${app.session.id}/comp/${comp.id}`);
}

async function resetIt(season, comp) {
  const ok = await confirmDialog({
    title: `Reiniciar ${season.label}`,
    message: [comp.kind === 'knockout' && season.config.groups ? 'Se borra el sorteo y el fixture y volvés a la preparación. El próximo sorteo será distinto.' : 'Se borra el fixture y volvés a la preparación, donde podés cambiar equipos y reglas.'],
    confirmLabel: 'Reiniciar',
    danger: true,
  });
  if (!ok) return;
  if (await guard(() => app.session.run((s) => resetSeason(s, season.id)), 'Temporada reiniciada.')) app.refresh();
}

// ---------- Pestañas ----------
function previousPositions(state, season, matches, venue, group = null) {
  const latest = matches.at(-1)?.matchday;
  const earlier = matches.filter(match => match.matchday < latest);
  if (!earlier.length) return new Map();
  const ids = group ? group.teamIds : season.participantIds;
  const names = new Map(ids.map(id => [id, state.teams.get(id)?.name || id]));
  const points = pointsOf(season, group ? 'group' : 'league');
  const rows = venue === 'global' ? computeStandings(ids, earlier, points, names)
    : computeVenueStandings(ids, earlier, venue, points, names);
  return new Map(rows.map(row => [row.teamId, row.position]));
}

function tableLayoutControl(state, season, render) {
  const key = 'tuligaza:table-layout:' + state.meta.id + ':' + season.competitionId;
  const select = h('select', {onchange: () => {
    try { localStorage.setItem(key, select.value); } catch {}
    render();
  }}, [['classic','Clásica'],['compact','Compacta'],['dynamic','Dinámica'],['full','Completa']].map(([value,label]) => h('option',{value},label)));
  try {
    const saved = localStorage.getItem(key);
    if ([...select.options].some(option => option.value === saved)) select.value = saved;
  } catch {}
  // Nombres en la tabla: los clubes o sus DT (se recuerda por universo).
  const namesKey = 'tuligaza:table-names:' + state.meta.id;
  const names = h('select', {'aria-label':'Nombres en la tabla', onchange: () => {
    try { localStorage.setItem(namesKey, names.value); } catch {}
    render();
  }}, [['teams','Equipos'],['coaches','DT']].map(([value,label]) => h('option',{value},label)));
  try { if (localStorage.getItem(namesKey) === 'coaches') names.value = 'coaches'; } catch {}
  const coachNames = () => names.value === 'coaches' ? seasonCoaches(state, season) : null;
  return {select, names, coachNames, label:[h('label',{class:'standings-layout'},'Vista', select), h('label',{class:'standings-layout'},'Nombres', names)]};
}

function tableTab(state, season) {
  const c = season.config;
  let view='global';
  const playedMatches = seasonMatches(state,season.id).filter(m=>m.stage==='league' && m.result)
    .sort((a,b)=>a.matchday-b.matchday || a.playedSeq-b.playedSeq);
  const layout = tableLayoutControl(state, season, () => render());
  const phases = season.structure.phases || [];
  const day = currentMatchday(state, season);
  const current = phases.find(p => day >= p.first && day <= p.last);
  const phaseSelect = h('select', { 'aria-label':'Tabla del torneo', onchange:() => render() },
    phases.map(p => h('option', {value:p.id}, p.name)), h('option', {value:'annual'}, 'Acumulada'));
  phaseSelect.value = current && !(current.id === 'closing' && c.carryPoints) ? current.id : 'annual';
  const legend = h('div', { class: 'legend' }, c.qualifyCount ? h('span', { class: 'legend-item zone-q' }, state.competitions.get(c.qualifyTargetId)?.name || 'Clasificación principal') : null, c.secondaryEnabled ? h('span', {class:'legend-item zone-secondary'}, state.competitions.get(c.secondaryTargetId)?.name || 'Clasificación secundaria') : null, c.relegateCount ? h('span', { class: 'legend-item zone-r' }, 'Descienden') : null);
  const routeLegend=h('div',{class:'legend'});
  const table=h('div',{class:'quick-sim-table'});
  let lastRows = [];
  const render=()=>{
    const phase = phases.find(p => p.id === phaseSelect.value);
    const matches = phase ? playedMatches.filter(m => m.matchday >= phase.first && m.matchday <= phase.last) : playedMatches;
    const official = !phase && view === 'global';
    const scope = phase?.id || 'annual';
    const routes = view==='global' ? phaseRoutesFor(c,scope) : [];
    routeLegend.replaceChildren(...routes.map(r=>h('span',{class:'legend-item zone-q'},r.first+'.º–'+(r.first+r.count-1)+'.º · '+(state.competitions.get(r.targetId)?.name || 'Destino archivado'))));
    legend.hidden = !official;
    let rows;
    if(view==='global') rows=seasonStandings(state,season,null,phase?.id);
    else {

      rows=computeVenueStandings(season.participantIds,matches,view,pointsOf(season,'league'),new Map([...state.teams.values()].map(t=>[t.id,t.name])));
    }
    lastRows = rows;
    replace(table,standingsTable(state,rows,{routes, coachNames:layout.coachNames(), layout:layout.select.value, form:recentResults(matches,view), previous:previousPositions(state, season, matches, view), leagueLeader:!phase?.finalOrder && season.status!=='finished',qualify:official?c.qualifyCount:0,secondary:official&&c.secondaryEnabled?c.secondaryCount:0,relegate:official?c.relegateCount:0,championId:view==='global' ? (phase?.award?.teamId ?? (official ? season.championId : null)) : null}));
  };
  const controls=h('div',{class:'table-view-tabs','role':'group','aria-label':'Vista de tabla'},[['global','Global'],['home','Local'],['away','Visitante']].map(([id,label])=>h('button',{class:'btn btn-small',type:'button','aria-pressed':String(view===id),onclick:e=>{view=id;controls.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===e.currentTarget)));render();}},label)));
  render();
  return h(
    'section',
    { class: 'panel' },
    h('h2', null, 'Tabla de posiciones'),
    quickSimBar(state, season),
    phases.length ? h('label',{class:'standings-layout'},'Tabla del torneo', phaseSelect) : null,
    h('div',{class:'standings-toolbar'},controls,layout.label,
      shareButton('Compartir tabla', () => placaTabla(state, {
        kicker: `${state.competitions.get(season.competitionId)?.name ?? ''} · ${season.label}`,
        title: playedMatches.length ? `Tabla · Fecha ${playedMatches.at(-1).matchday}` : 'Tabla de posiciones',
        rows: lastRows,
      }))), table,
    legend, routeLegend,
  );
}

function groupsTab(state, season) {
  const st = season.structure;
  const counts = qualifiersPerGroup(season.config);
  const tables = h('div');
  const matches = seasonMatches(state,season.id).filter(m=>m.stage==='group' && m.result).sort((a,b)=>a.matchday-b.matchday || a.playedSeq-b.playedSeq);
  const layout = tableLayoutControl(state,season,() => render());
  const render = () => replace(tables,h('div', { class: 'grid grid-groups' }, st.groups.map((g, gi) => h('section', { class: 'panel group-panel', style: `--i:${gi}` }, h('h3', null, g.name), standingsTable(state, seasonStandings(state, season, gi), { qualify: counts[gi], compact: true, coachNames:layout.coachNames(), layout:layout.select.value, form:recentResults(matches.filter(m=>m.groupIndex===gi),'global'), previous:previousPositions(state, season, matches.filter(m=>m.groupIndex===gi), 'global', g) })))));
  render();
  return h(
    'div',
    null,
    h('div', { class: 'page-head page-head-tight' }, h('h2', null, 'Fase de grupos'), h('button', { class: 'btn btn-small', type: 'button', onclick: () => openDraw(state, season) }, icon('play', 16), 'Ver el sorteo')),
    layout.label, tables,
    h('div', { class: 'legend' }, h('span', { class: 'legend-item zone-q' }, season.config.groupAdvanceByGroup ? 'Clasifican al cuadro eliminatorio' : season.config.groupAdvance === 1 ? 'Clasifica el primero de cada grupo' : `Clasifican los ${season.config.groupAdvance} primeros de cada grupo`)),
  );
}

function bracketTab(state, season) {
  const host = h('div', { class: 'broadcast-host' });
  const simulate = (match, button) => {
    pinFixtureDate(state.meta.id, season.id, match.matchday);
    runBroadcast({ host, button, title: dateTitle(season, match.matchday), compact: true,
      execute: (s) => [simulateMatch(s, match.id)],
      onFinish: async () => {
        await app.refresh();
        document.getElementById('bracket-title')?.focus();
      },
    });
    host.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  return h('section', { class: 'panel' }, h('h2', { id: 'bracket-title', tabindex: '-1' }, 'Cuadro'), host,
    bracketView(state, season, seasonTies(state, season.id), simulate, currentMatchday(state, season)));
}

// Botón para compartir una placa. Avisa qué pasó y deja el botón listo de nuevo.
function shareButton(label, build) {
  const button = h('button', { class: 'btn btn-small', type: 'button', onclick: async () => {
    button.disabled = true;
    try {
      const how = await build();
      if (how === 'descargada') toast('Imagen descargada.', 'ok');
      else if (how === 'compartida') toast('Imagen compartida.', 'ok');
    } catch (err) {
      toast(err?.message || 'No se pudo generar la imagen.', 'error');
    } finally {
      button.disabled = false;
    }
  } }, icon('share', 16), label);
  return button;
}

function dateTitle(season, md) {
  const st = season.structure;
  const phase = st.phases?.find(p => md >= p.first && md <= p.last);
  if (phase) return phase.name + ' · Fecha ' + (md - phase.first + 1);
  if (st.kind === 'league') return `Fecha ${md}`;
  if (md <= st.groupMatchdays) return `Fecha ${md} · Fase de grupos`;
  if (st.third?.baseMatchday === md) return '🥉 Tercer puesto';
  const rd = st.rounds.find((r) => md >= r.baseMatchday && md < r.baseMatchday + r.legs + Number(!!r.playoff));
  return rd ? `${rd.name}${rd.legs === 2 ? ` · ${['Ida', 'Vuelta', 'Desempate neutral'][md - rd.baseMatchday]}` : ''}` : `Fecha ${md}`;
}

function fixtureTab(state, season) {
  const st = season.structure;
  const total = st.kind === 'league' ? st.matchdays : st.totalMatchdays;
  const cur = currentMatchday(state, season);
  const matches = seasonMatches(state, season.id);
  const sel = Math.min(total, Math.max(1, pinnedFixtureDate(state.meta.id, season.id) ?? cur ?? matches.at(-1)?.matchday ?? total));
  const byDay = new Map();
  for (const match of matches) {
    if (!byDay.has(match.matchday)) byDay.set(match.matchday, []);
    byDay.get(match.matchday).push(match);
  }
  const go = async (n) => {
    pinFixtureDate(state.meta.id, season.id, Math.min(total, Math.max(1, n)));
    await app.refresh();
    const heading = document.getElementById(`fixture-date-${n}`);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  };
  const list = byDay.get(sel) ?? [];
  const context = leagueDateContext(state, season, sel);
  const canPlay = cur === sel && list.some((m) => !m.result);
  const host = h('div', { class: 'broadcast-host' });
  // Al seguir, el fixture se abre directo en la fecha que viene (no en la que ya se jugó).
  const restore = async (opts = {}) => {
    const s = app.session.state, fresh = s.seasons.get(season.id);
    const upcoming = fresh && fresh.status === 'active' ? currentMatchday(s, fresh) : null;
    if (upcoming && viewState.roundSummary.get(season.id)?.date !== sel) pinFixtureDate(state.meta.id, season.id, upcoming);
    await app.refresh();
    const day = upcoming ?? sel;
    const heading = document.getElementById(`fixture-date-${day}`);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'start', behavior: 'instant' });
    if (opts.next && upcoming) document.querySelector(`#fixture-content-${upcoming} .fixture-actions .btn-primary`)?.click();
  };
  const play = ({ button, wholeRound = false, match = null }) => {
    pinFixtureDate(state.meta.id, season.id, sel);
    runBroadcast({ host, button, title: wholeRound ? roundInfo(st, list[0].round).name : dateTitle(season, sel), compact: true,
      execute: (s) => match ? [simulateMatch(s, match.id)] : simulateMatchday(s, season.id, { wholeRound }),
      summaryMatches: match ? null : (s) => seasonMatches(s, season.id).filter((m) => m.result && (wholeRound
        ? m.stage === 'knockout' && m.round === list[0].round
        : m.matchday === sel)),
      hasNext: (s) => !match && !wholeRound && s.seasons.get(season.id)?.status === 'active' && currentMatchday(s, s.seasons.get(season.id)) !== null,
      onFinish: (_played, opts) => {
        if (wholeRound) viewState.roundSummary.set(season.id, { date: sel, round: list[0].round });
        return restore(opts);
      },
    });
  };
  const playDay = h('button', { class: 'btn btn-primary', type: 'button', onclick: (e) => play({ button: e.currentTarget }) }, icon('play', 18), 'Simular fecha');
  const roundButton = h('button', { class: 'btn', type: 'button', onclick: (e) => play({ button: e.currentTarget, wholeRound: true }) }, 'Simular ronda completa');
  const playoff = st.rounds?.find((r) => r.playoff && sel === r.baseMatchday + 2);
  const summary = viewState.roundSummary.get(season.id);
  const round = summary?.date === sel ? summary.round : null;
  const played = list.filter((match) => match.result).length;
  // "Simular ronda completa" solo cuando la ronda tiene más de una fecha (ida y vuelta, desempate); si no, es lo mismo que la fecha.
  const knockout = list[0]?.stage === 'knockout';
  const roundInfoNow = knockout ? st.rounds?.[list[0].round] : null;
  const longRound = knockout && (new Set(matches.filter((m) => m.stage === 'knockout' && m.round === list[0].round).map((m) => m.matchday)).size > 1 || (roundInfoNow?.legs ?? 1) > 1 || roundInfoNow?.playoff);
  const toEnd = st.kind === 'knockout' && devMode() ? h('button', { class: 'btn', type: 'button', title: 'Modo desarrollador: juega fecha por fecha hasta que termine la copa', onclick: (e) => playToEnd(season.id, e.currentTarget) }, '⏩ Hasta el final') : null;
  const controls = canPlay ? h('div', { class: 'actions actions-wrap fixture-actions' }, playDay, longRound ? roundButton : null, toEnd) : null;
  // El resto de la ronda (las otras vueltas). Con una sola vuelta no hay nada más que mostrar.
  const roundRest = round !== null ? matches.filter((m) => m.stage === 'knockout' && m.round === round && m.matchday !== sel) : [];
  const content = h('div', { class: 'fixture-content', id: `fixture-content-${sel}` },
    host, h('div', { class: 'fixture-games' },
      controls,
      played ? h('div', { class: 'fixture-results-head' },
        h('h3', { class: 'fixture-results-title' }, played === list.length ? 'Resultados de la fecha' : `${played} de ${list.length} partidos finalizados`),
        shareButton('Compartir fecha', () => placaFecha(state, {
          kicker: `${state.competitions.get(season.competitionId)?.name ?? ''} · ${season.label}`,
          title: dateTitle(season, sel),
          matches: list,
        }))) : null,
      list.length ? h('div', { class: 'matches' }, list.map((m) => matchCard(state, season, m, canPlay ? (match, button) => play({ match, button }) : null, context?.cards.get(m.id)))) : playoff
        ? emptyState('Fecha de desempate', (cur === null || cur > sel) ? 'La ronda se resolvió sin desempates.' : 'Solo se juega si alguna serie de la ronda termina empatada en el global.', null, 'pitch')
        : emptyState('Todavía no se conocen estos partidos', 'Se definen cuando terminen los cruces anteriores.', null, 'pitch'),
      context?.rows ? h('details', null, h('summary', null, context.tableTitle), context.summary, standingsTable(state, context.rows, {layout:'dynamic', form:context.form, previous:context.previous, routes:context.routes, qualify:context.showZones ? season.config.qualifyCount : 0, secondary:context.showZones && season.config.secondaryEnabled ? season.config.secondaryCount : 0, relegate:context.showZones ? season.config.relegateCount : 0})) : null,
      roundRest.length ? h('section', { class: 'fixture-round-summary' }, h('h3', null, `Resultados completos · ${roundInfo(st, round).name}`),
        h('div', { class: 'matches' }, roundRest.map((m) => matchCard(state, season, m)))) : null,
    ));
  return h(
    'section',
    { class: 'panel' },
    h(
      'div',
      { class: 'matchnav' },
      h('button', { class: 'btn btn-small', type: 'button', disabled: sel <= 1, 'aria-label': 'Fecha anterior', onclick: () => go(sel - 1) }, icon('back', 16), 'Anterior'),
      h('div', { class: 'matchnav-mid' }, h('h2', null, 'Fixture')),
      h('button', { class: 'btn btn-small', type: 'button', disabled: sel >= total, 'aria-label': 'Fecha siguiente', onclick: () => go(sel + 1) }, 'Siguiente', icon('chevron', 16)),
    ),
    cur && cur !== sel ? h('button', { class: 'btn btn-small btn-block fixture-current-jump', type: 'button', onclick: () => go(cur) }, `Ir a la fecha actual (${dateTitle(season, cur)})`) : null,
    h('ol', { class: 'fixture-dates', 'aria-label': 'Fechas del fixture' },
      Array.from({ length: total }, (_, i) => {
        const day = i + 1;
        const games = byDay.get(day) ?? [];
        const done = games.length > 0 && games.every((m) => m.result);
        return h('li', { class: `fixture-date${day === cur ? ' is-current' : ''}${day === sel ? ' is-open' : ''}` },
          h('h3', { class: 'fixture-date-heading' }, h('button', { type: 'button', id: `fixture-date-${day}`, 'aria-expanded': String(day === sel),
            'aria-controls': day === sel ? `fixture-content-${day}` : null, onclick: () => day !== sel && go(day) },
            h('span', null, dateTitle(season, day)), day === cur ? h('span', { class: 'fixture-day-status' }, 'Actual') :
              done ? h('span', { class: 'fixture-day-status' }, 'Finalizada') : null, icon('chevron', 16))),
          day === sel ? content : null);
      })),
  );
}

// El año del universo de una edición: se calcula solo al crearla, pero se puede corregir (también en temporadas terminadas).
async function changeYear(season) {
  const input = h('input', { type: 'number', min: 1, max: 9999, step: 1, value: yearOf(season), required: true });
  const ok = await formModal({
    title: `Año de ${season.label}`, submitLabel: 'Guardar',
    body: [field('Año del universo', input, 'Cada competición numera sus temporadas, pero el universo tiene su propio calendario. El historial de los clubes agrupa por año: si llevás 6 años y creás una copa nueva, su Temporada 1 es del Año 7.')],
    onSubmit: () => app.session.run((s) => setSeasonYear(s, season.id, input.value)),
  });
  if (ok) app.refresh();
}

// Partidos que tendrá la temporada. En las copas, los cruces de rondas futuras todavía no tienen partidos:
// se cuentan por sus vueltas (los pases directos no suman). Un desempate extra no se puede saber de antemano.
function expectedMatches(state, season, matches) {
  if (season.structure?.kind !== 'knockout') return matches.length;
  let total = matches.filter((m) => !m.tieId).length;
  const groups = season.config?.groups > 0;
  for (const tie of state.ties.values()) {
    if (tie.seasonId !== season.id) continue;
    const created = matches.filter((m) => m.tieId === tie.id).length;
    if (created) total += created;
    else if (!(tie.bye || (tie.round === 0 && !groups && (!tie.a || !tie.b)))) total += tie.legs ?? 1;
  }
  return Math.max(total, matches.length);
}

// Al terminar una temporada: qué sigue. Lo que está en el calendario arranca solo (se muestra el año);
// lo que está "a mano" y ya quedó armado se avisa con su botón, para que nadie se lo pierda.
function waitingPanel(state, comp) {
  const uid = state.meta.id;
  const year = yearStatus(state);
  const pending = year.rows.filter((r) => r.comp.id !== comp.id && ['waiting', 'ready', 'active', 'blocked'].includes(r.status));
  const manual = activeCompetitions(state).filter((c) => c.id !== comp.id && calendarRule(state, c).start === 'manual')
    .map((c) => ({ c, s: openSeasonOf(state, c.id) })).filter(({ s }) => s?.status === 'setup');
  if (!pending.length && !manual.length) return null;
  return h('section', { class: 'callout callout-ok waiting-comps', role: 'status' },
    pending.length ? [h('strong', null, `📅 El Año ${year.year} sigue`),
      h('p', null, 'Todavía falta: ' + pending.map((r) => r.comp.name).join(', ') + '. Lo que espera arranca solo según el calendario.'),
      h('div', { class: 'actions actions-wrap' }, h('a', { class: 'btn btn-small btn-primary', href: `#/u/${uid}/comps` }, icon('play', 16), 'Ver el año'))] : null,
    manual.length ? [h('strong', null, manual.length === 1 ? `🏆 ${manual[0].c.name} te espera` : '🏆 Hay competiciones esperando'),
      h('div', { class: 'actions actions-wrap' }, manual.map(({ c, s }) =>
        h('a', { class: 'btn btn-small', href: `#/u/${uid}/season/${s.id}` }, `Ir a ${c.name}`)))] : null);
}

// Copas: "Hasta el final", como en las ligas. Juega fecha por fecha sin transmisión.
async function playToEnd(seasonId, button) {
  button.disabled = true;
  const session = app.session, hash = location.hash;
  try {
    for (let i = 0; i < 200; i++) {
      const played = await session.run((s) => simulateMatchday(s, seasonId));
      const s = session.state, fresh = s.seasons.get(seasonId);
      if (!played.length || fresh?.status !== 'active' || app.session !== session || location.hash !== hash) break;
      button.textContent = `⏩ Fecha ${currentMatchday(s, fresh) ?? ''}…`;
    }
  } catch (error) { toast(error.message || 'No se pudo simular.', 'error'); }
  if (app.session === session && location.hash === hash) app.refresh();
}
