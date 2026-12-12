import { derbyBadge } from '../derbies.js';
import { competitionDesk } from '../competitionDesk.js';
import { settings } from '../settings.js';
import { h } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { link, crest } from '../components.js';
import { icon } from '../icons.js';
import { blank } from '../sportsDesk.js';
import { trophyStandings } from '../../core/deskMetrics.js';
import { importanceOf, gloryOf, titlesByLevel, stars, titleImportance } from '../../core/importance.js';
import { trophyCup, levelSummary } from '../trophyParts.js';
import { statNumber, statsEntityLink, seasonLink } from '../statsParts.js';
import { seasonsOf } from '../../core/compQueries.js';
import { labelsOf } from '../teamOrganization.js';

import { universeRecords } from '../../core/records.js';
import { scopedHistory } from '../../core/statistics.js';
import { qualityBadge, matchRankingPanel } from '../qualityParts.js';
import { marketPanel } from '../economyParts.js';
import { awardsPanel } from '../awardsParts.js';

function matchLink(state, match) {
  return link(`#/u/${state.meta.id}/match/${match.id}`, `Fecha ${match.matchday}`);
}

function recordHolder(state, kind, row, unit) {
  return h('li', null, h('strong', null, statsEntityLink(state, row.id, kind)), h('b',{class:'record-mark'},row.score ?? statNumber(row.value)),
    unit && !row.score ? ` ${unit}` : '', row.season ? h('small', null, seasonLink(state, row.season),
      row.match ? [' · ', matchLink(state, row.match)] : null) : null,
    row.from && row.from.match.id !== row.match.id ? h('small', null, 'Desde ', seasonLink(state, row.from.season), ' · ', matchLink(state, row.from.match)) : null);
}

function recordsPanel(state, records) {
  return records.length ? h('div', { class: 'stats-records' }, records.map((record) => h('article', { class: 'panel stats-record' },
    h('h3', null, icon('crown',20),record.name),
    h('ul', null, record.holders.map((row) => recordHolder(state, record.kind, row, record.unit))),
    record.changes?.length > 1 ? h('details', null, h('summary', null, 'Evolución del récord'),
      h('ol', null, record.changes.map((row) => recordHolder(state, record.kind, row, record.unit)))) : null))) :
    h('p', { class: 'muted' }, 'Los primeros récords aparecen al jugar partidos.');
}

function matchLog(state, entries) {
  if (!entries.length) return h('p', { class: 'muted' }, 'Todavía no hay partidos disputados.');
  const tables = [];
  const newest = entries.slice().reverse();
  let limit = 25;
  const host = h('div');
  const more = h('button', { class: 'btn btn-small', type: 'button', onclick: () => { limit += 25; draw(); } }, 'Ver más partidos');
  function draw() {
    for (const {match,season} of newest.slice(limit-25,limit)) {
      const side=id=>h('span',{class:'score-team'},crest(state,state.teams.get(id),'sm'),statsEntityLink(state,id,'teams'));
      tables.push(h('article',{class:'score-ticket'},h('small',null,derbyBadge(state,match),seasonLink(state,season),' · ',matchLink(state,match),' ',qualityBadge(state,match)),
        h('div',null,side(match.homeId),h('a',{class:'score-final',href:`#/u/${state.meta.id}/match/${match.id}`},
          match.result.home+' – '+match.result.away),side(match.awayId)),
        match.result.pens?h('small',null,'Penales '+match.result.pens.home+' – '+match.result.pens.away):null));
    }
    host.replaceChildren(...tables, ...(limit < newest.length ? [more] : []));
  }
  draw();
  return host;
}

export function statisticsPanel(state, competition = null, season = null) {
  const seasons = season ? [season] : competition ? seasonsOf(state, competition.id) : [...state.seasons.values()];
  const entries = scopedHistory(state, { competitionId: competition?.id, seasonId: season?.id });
  const chooseSeason = !season && competition && seasons.length > 0 ? h('label', { class: 'field statistics-season' }, 'Consultar una temporada',
    h('select', { 'aria-label': 'Consultar una temporada', onchange: (event) => {
      if (event.currentTarget.value) app.go(`#/u/${state.meta.id}/season/${event.currentTarget.value}/stats`);
    } }, h('option', { value: '' }, 'Todas las temporadas'), seasons.slice().reverse().map((s) => h('option', { value: s.id }, s.label)))) : null;
  const compact=settings.statistics==='compact';
  let records;
  const recordSection=kind=>{
    records ??= universeRecords(state,entries,seasons);
    return recordsPanel(state,records.filter(r=>r.kind===kind));
  };
  function trophies() {
    if (season) return null;
    // En el palmarés de todo el universo se ordena por gloria: una Libertadores vale más que varias copas chicas.
    const byGlory=!competition;
    const clubs=trophyStandings(seasons,state).map(c=>({...c,glory:gloryOf(state,c.wins),top:titlesByLevel(state,c.wins)[0]?.imp.level??1}))
      .sort((a,b)=>byGlory?(b.glory-a.glory||b.wins.length-a.wins.length):0);
    const labels=clubs.length?labelsOf(state):[];
    const score=c=>byGlory?c.glory:c.wins.length;
    const list=h('div',{class:'honor-list'});
    const draw=(labelId)=>{
      const shown=labelId?clubs.filter(c=>state.teams.get(c.id)?.labelIds?.includes(labelId)):clubs;
      let rank=0;
      list.replaceChildren(...(shown.length?shown.map((c,i)=>{
        const {id,wins}=c;
        if (!i || score(shown[i-1])!==score(c)) rank=i+1;
        const groups=new Map();
        for(const win of wins){const key=win.competitionId+(win.third?'|third':'');if(!groups.has(key)) groups.set(key,[]);groups.get(key).push(win);}
        const ordered=[...groups].sort((a,b)=>titleImportance(state,b[1][0]).level-titleImportance(state,a[1][0]).level);
        return h('details',{class:(rank<=3?'podium-place ':'')+'tier-'+c.top},h('summary',null,h('b',null,rank+'.º'),crest(state,state.teams.get(id),'md'),
          h('strong',null,state.teams.get(id).name),
          byGlory?h('span',{class:'honor-glory'},trophyCup(c.top,{size:'sm'}),h('b',null,c.glory),' de gloria',h('small',null,' · '+wins.length+(wins.length===1?' título':' títulos'))):h('span',null,wins.length,wins.length===1?' título':' títulos')),
          byGlory?levelSummary(titlesByLevel(state,wins)):null,
          ordered.map(([key,editions])=>{const cid=editions[0].competitionId;const imp=titleImportance(state,editions[0]);return h('section',{class:'tier-'+imp.level},h('h3',null,trophyCup(imp.level,{size:'sm'}),' '+state.competitions.get(cid).name+(editions[0].third?' · Tercer puesto':'')+' · '+editions.length,h('small',{class:'imp-stars'},' '+stars(imp.level))),h('ul',null,editions.map(s=>h('li',null,seasonLink(state,s)))));}));
      }):[blank(clubs.length?'Ningún club con esa etiqueta ganó un título':'La vitrina espera su primer campeón','Los títulos aparecen al finalizar una edición.')]));
    };
    draw('');
    const filter=labels.length?h('label',{class:'field honor-filter'},'Filtrar por etiqueta',h('select',{'aria-label':'Filtrar por etiqueta',onchange:e=>draw(e.currentTarget.value)},
      h('option',{value:''},'Todos los clubes'),labels.map(l=>h('option',{value:l.id},l.name)))):null;
    return h('section',{class:'honor-roll'},h('h2',null,icon('trophy',28),competition ? ' Más campeones de '+competition.name : ' Palmarés histórico'),
      byGlory&&clubs.length?h('p',{class:'muted small honor-note'},'Ordenado por gloria: Menor 1 · Común 2 · Importante 4 · Grande 8 · Máxima 15 por título.'):null,
      filter,list);
  }
  const desk=competitionDesk(state,competition,seasons,entries,{compact,recordSection,trophies:season ? null : trophies,matches:()=>matchLog(state,entries),matchRanking:()=>matchRankingPanel(state,entries)});
  if (compact) desk.classList.add('desk-compact');
  return [chooseSeason,desk];
}

export function universeStatisticsView() {
  const state = app.session.state;
  return universeShell({ active: 'stats', content: [
    h('div', { class: 'page-head' }, h('h1', null, 'Estadísticas del universo')),
    statisticsPanel(state),
    awardsPanel(state),
    marketPanel(state),
  ] });
}
