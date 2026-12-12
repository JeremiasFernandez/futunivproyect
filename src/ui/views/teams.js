import { teamFanLevel } from '../../core/fans.js';
import { favoriteButton, labelsOf, labelChip, labelFields, manageLabels } from '../teamOrganization.js';
import { h, replace, formModal, toast } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell } from '../shell.js';
import { crest, tierBadge, draftBadge, emptyState, eloBar, levelBadge } from '../components.js';
import { greatnessOf, greatnessScoreOf, GREATNESS_LEVELS } from '../../core/greatness.js';
import { activeTeams, tierOf, membersOf } from '../../core/selectors.js';
import { isPlayerRole } from '../../core/constants.js';
import { openTeamForm } from '../forms.js';
import { createTeam, updateTeam } from '../../core/teams.js';
import { convertSolo } from '../../core/soloTeams.js';

import { celebrate, achievement } from '../fx.js';
import { icon } from '../icons.js';
import { newClubHint } from '../universeIntro.js';

const filters = new WeakMap();
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function teamsView() {
  const state = app.session.state, uid = state.meta.id;
  const viewState=filters.get(state) ?? {search:'',sort:'elo',favorite:false,labels:new Set(),mode:'grid',selected:new Set()};
  filters.set(state,viewState);
  const labels=labelsOf(state), all=activeTeams(state), list=h('div',{class:'grid grid-teams'});
  viewState.labels=new Set([...viewState.labels].filter(id=>labels.some(l=>l.id===id)));
  const newBtn = () => h('button', { class: 'btn btn-primary' + (newClubHint.on ? ' hint-pulse' : ''), type: 'button', onclick: () => { newClubHint.on = false; openTeamForm().then(afterCreate); } }, icon('plus', 18), 'Crear club');
  const bulkBtn=()=>h('button',{class:'btn',type:'button',onclick:bulkCreate},icon('plus',18),'Crear equipos');
  function filtered(){
    let teams=all.filter(t=>norm(t.name).includes(norm(viewState.search.trim())));
    teams=teams.filter(t=>(!viewState.favorite||t.favorite)&&(viewState.sort==='folders'||[...viewState.labels].every(id=>t.labelIds?.includes(id))));
    const great=viewState.sort==='level'||viewState.sort==='levels';
    return teams.sort((a,b)=>viewState.sort==='name'?a.name.localeCompare(b.name,'es'):great?greatnessScoreOf(state,b.id)-greatnessScoreOf(state,a.id)||b.elo-a.elo||a.name.localeCompare(b.name,'es'):b.elo-a.elo||a.name.localeCompare(b.name,'es'));
  }
  // "Jugador único" en vez de "1 jugador · 1 miembro"; los miembros solo se cuentan si hay más que jugadores.
  function squadLine(t,players,members){
    if(t.soloPlayerId) return 'Jugador único';
    const base=`${players} ${players===1?'jugador':'jugadores'}`;
    return members>players?`${base} · ${members} ${members===1?'miembro':'miembros'}`:base;
  }
  function card(t,i,compact=false){
    const m=membersOf(state,t.id),players=m.filter(p=>isPlayerRole(p.role)).length,tier=tierOf(state,t.id),great=greatnessOf(state,t.id);
    return h('article',{class:'organized-team'+(compact?' list-team':'') ,draggable:viewState.sort==='folders'?'true':'false',ondragstart:e=>{e.dataTransfer.setData('text/plain',t.id);e.dataTransfer.effectAllowed='copy';}},
      h('a',{class:`card team-card tile glow-${tier||'none'}`,href:`#/u/${uid}/team/${t.id}`,style:`--i:${Math.min(i,14)}`},
        h('div',{class:'tile-top'},tierBadge(tier),draftBadge(state,t.id),t.fans?h('span',{class:'tile-fans',title:'Hinchada '+teamFanLevel(t).label},teamFanLevel(t).emoji):null),crest(state,t,compact?'sm':'lg'),h('h3',{class:'team-card-name'},t.name),
        h('p',{class:'muted small'},squadLine(t,players,m.length)),eloBar(t.elo,{level:great})),
      h('div',{class:'club-actions'},favoriteButton(t),viewState.sort==='folders'?h('label',{class:'club-select'},h('input',{type:'checkbox',checked:viewState.selected.has(t.id),onchange:e=>{e.target.checked?viewState.selected.add(t.id):viewState.selected.delete(t.id);draw();}}),'Seleccionar'):null,
        viewState.sort==='folders'
          ? h('button',{type:'button',class:'btn btn-small',onclick:async()=>{
              if(await openTeamForm({team:t}))await app.refresh();
            }},'Editar equipo')
          : labelsOf(state).filter(l=>t.labelIds?.includes(l.id)).map(labelChip)));
  }
  async function assign(ids,label){
    if(!label||!ids.length)return;
    try{
      const count=await app.session.run(s=>{
        let added=0;
        for(const id of ids){
          const team=s.teams.get(id);
          if(!team||team.archived||team.labelIds?.includes(label.id))continue;
          updateTeam(s,id,{labelIds:[...(team.labelIds??[]),label.id]});
          added++;
        }
        return added;
      });
      viewState.selected.clear();
      await app.refresh();
      toast(count?'Etiqueta asignada: '+label.name:'El equipo ya pertenece a '+label.name);
    }catch(error){toast(error.message,'error');}
  }
  const selection=h('select',{'aria-label':'Agregar etiqueta a la selección',onchange:e=>{
    assign([...viewState.selected],labels.find(l=>l.id===e.target.value));
  }},h('option',{value:''},'Agregar etiqueta a la selección…'),labels.map(l=>h('option',{value:l.id},l.name)));
  function section(label,teams){
    const name=label?.name??'Sin clasificar';
    const group=h('section',{class:'club-category',style:'--category-color:'+(label?.color??'#8496a8')},
      h('header',null,h('i',{class:'folder-symbol','aria-hidden':'true'}),h('h2',null,name),h('small',null,String(teams.length))),
      teams.length?teams.map((team,i)=>card(team,i,viewState.mode==='list')):h('p',{class:'muted'},'Sin equipos'));
    if(label){
      group.addEventListener('dragover',e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';group.classList.add('drop-ready');});
      group.addEventListener('dragleave',e=>{if(!group.contains(e.relatedTarget))group.classList.remove('drop-ready');});
      group.addEventListener('drop',e=>{
        e.preventDefault();group.classList.remove('drop-ready');
        assign([e.dataTransfer.getData('text/plain')],label);
      });
    }
    return group;
  }
  function draw(){
    const grouped=viewState.sort==='folders',teams=filtered();
    toggles.classList.toggle('grouped-filters',grouped);
    selection.hidden=!grouped||!viewState.selected.size;
    selection.value='';
    if(grouped){
      list.className='club-categories';
      const groups=new Map(labels.map(l=>[l.id,[]])),unclassified=[];
      for(const team of teams){
        const categories=(team.labelIds??[]).filter(id=>groups.has(id));
        if(!categories.length)unclassified.push(team);
        for(const id of categories)groups.get(id).push(team);
      }
      replace(list,labels.map(l=>section(l,groups.get(l.id))),section(null,unclassified));
      return;
    }
    if(viewState.sort==='levels'){
      // Separar por nivel: una sección por nivel de grandeza, del más grande al más chico.
      list.className='club-categories club-levels';
      const byLevel=new Map([...GREATNESS_LEVELS].reverse().map(l=>[l.level,[]])),none=[];
      for(const team of teams){const g=greatnessOf(state,team.id);(g?byLevel.get(g.level):none).push(team);}
      const block=(title,badge,items,lvl)=>h('section',{class:'club-category level-category great-'+lvl},
        h('header',null,badge,h('h2',null,title),h('small',null,String(items.length))),
        items.length?items.map((team,i)=>card(team,i,viewState.mode==='list')):h('p',{class:'muted'},'Sin equipos'));
      replace(list,[...byLevel].filter(([,items])=>items.length||!none.length).map(([lvl,items])=>{
        const l=GREATNESS_LEVELS[lvl-1];return block('Nivel '+lvl+' · '+l.label,levelBadge({level:lvl,label:l.label,score:0,rank:0,total:0},'sm'),items,lvl);
      }),none.length?block('Sin nivel todavía',levelBadge(null,'sm'),none,'none'):null,
      none.length&&none.length===teams.length?h('p',{class:'muted'},'El nivel sale de la historia: aparece cuando termina la primera temporada.'):null);
      return;
    }
    list.className=viewState.mode==='list'?'team-list':'grid grid-teams';
    replace(list,teams.length?teams.map((t,i)=>card(t,i,viewState.mode==='list')):emptyState('Sin equipos para mostrar','Creá un club o ajustá los filtros.',all.length?null:newBtn(),'teams'));
  }
  const layout=h('div',{class:'club-directory'},selection,list);
  const search=h('input',{type:'search',value:viewState.search,placeholder:'Buscar equipo','aria-label':'Buscar equipo',oninput:()=>{viewState.search=search.value;draw();}});
  const sort=h('select',{'aria-label':'Organizar por',onchange:e=>{viewState.sort=e.target.value;viewState.selected.clear();draw();}},
    [['elo','Mayor ELO'],['level','Mayor nivel'],['levels','Separar por nivel'],['name','Nombre'],['folders','Carpetas']].map(([value,name])=>h('option',{value,selected:value===viewState.sort},name)));
  const modes=h('div',{class:'team-view-tabs',role:'group','aria-label':'Visualización'},
    [['grid','Tarjetas'],['list','Lista']].map(([key,name])=>h('button',{class:'btn btn-small',type:'button','aria-pressed':String(viewState.mode===key),
      onclick:e=>{viewState.mode=key;for(const b of modes.children)b.setAttribute('aria-pressed',String(b===e.currentTarget));draw();}},name)));
  const toggles=h('div',{class:'actions actions-wrap club-filters'});
  function drawFilters(){replace(toggles,h('button',{type:'button',class:'btn btn-small','aria-pressed':String(viewState.favorite),onclick:()=>{viewState.favorite=!viewState.favorite;drawFilters();draw();}},'★ Favoritos'),labels.map(l=>h('button',{type:'button',class:'btn btn-small','aria-pressed':String(viewState.labels.has(l.id)),onclick:()=>{viewState.labels.has(l.id)?viewState.labels.delete(l.id):viewState.labels.add(l.id);drawFilters();draw();}},l.name)));}
  drawFilters();draw();
  return universeShell({active:'teams',content:[
    h('div',{class:'page-head'},h('div',null,h('p',{class:'kicker'},'Tu universo'),h('h1',null,'Equipos ('+all.length+')')),h('div',{class:'actions'},newBtn(),bulkBtn())),
    h('div',{class:'toolbar club-controls'},search,h('label',null,'Organizar por ',sort),modes),
    manageLabels(state),toggles,layout]});
}

async function bulkCreate(){
  const session=app.session;
  const count=h('output',{class:'intake-count'},'0 equipos');
  const names=h('textarea',{
    id:'club-intake-names',rows:7,spellcheck:false,
    placeholder:'Atlético Los Álamos\nDeportivo Puerto Viejo\nSportivo Las Colinas',
    oninput:()=>{
      const total=names.value.split(/\r?\n/).filter(line=>line.trim()).length;
      count.textContent=total+(total===1?' equipo':' equipos');
    }
  });
  const solo=h('input',{type:'radio',name:'club-mode',value:'solo'});
  const mode=h('fieldset',{class:'intake-modes'},h('legend',null,'Modalidad del lote'),
    h('label',null,h('input',{type:'radio',name:'club-mode',checked:true}),h('span',null,h('strong',null,'Compuesto'),h('small',null,'Plantilla de jugadores'))),
    h('label',null,solo,h('span',null,h('strong',null,'Un solo jugador'),h('small',null,'Con el nombre del equipo'))));
  const tags=labelFields(session.state);
  const created=await formModal({
    title:'Crear equipos',submitLabel:'Crear equipos',
    body:h('div',{class:'club-intake'},
      h('div',{class:'intake-sheet'},h('header',null,h('label',{htmlFor:names.id},'Un equipo por línea'),count),names),
      mode,tags.node?h('details',{class:'intake-tags'},h('summary',null,'Etiquetas para todos (opcional)'),tags.node):null),
    onSubmit:()=>session.run(state=>{
      const lines=names.value.split(/\r?\n/);
      const existing=new Set(activeTeams(state).map(team=>norm(team.name)));
      const batch=[];
      lines.forEach((line,index)=>{
        const name=line.trim().replace(/\s+/g,' ');
        if(!name)return;
        if(name.length>60)throw new Error('Línea '+(index+1)+': el máximo es de 60 caracteres.');
        if(existing.has(norm(name)))throw new Error('Línea '+(index+1)+': «'+name+'» ya existe o está repetido en la lista.');
        existing.add(norm(name));
        batch.push(name);
      });
      if(!batch.length)throw new Error('Escribí al menos un equipo.');
      const labelIds=tags.values();
      for(const name of batch){
        const team=createTeam(state,{name,labelIds});
        if(solo.checked)convertSolo(state,team.id);
      }
      return batch.length;
    })
  });
  if(created){
    toast(created===1?'Equipo creado.':created+' equipos creados.','ok');
    await app.refresh();
  }
}

function afterCreate(team){if(!team)return;const st=app.session.state;celebrate({kicker:'Nuevo club',title:team.name,subtitle:'Ya es parte de tu universo',visual:crest(st,team,'xl'),sound:'create'});app.go(`#/u/${st.meta.id}/team/${team.id}/members`);if(activeTeams(st).length===1)setTimeout(()=>achievement({title:'¡Primer club!',text:'Tu universo empieza a tomar forma.'}),1000);}
