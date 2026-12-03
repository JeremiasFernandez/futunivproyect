import { h } from './dom.js';
import { app } from './app-context.js';
import { guard } from './actions.js';
import { divisionLevels, divisionPreview, saveDivisions, selectionIssues } from '../core/divisions.js';
import { confirmDivisions, syncPreparingSeasons } from '../core/seasons.js';
import { seasonsOf, activeCompetitions } from '../core/compQueries.js';

export function divisionsPanel(session) {
  const state = session.state;
  const leagues = activeCompetitions(state).filter(c => c.kind === 'league');
  const panel = h('details',{class:'panel divisions'});
  const body = h('div',{class:'divisions-body'});
  const button = (label,action) => h('button',{type:'button',class:'btn btn-small',onclick:action},label);
  const title = h('summary',null,'Sistema de divisiones');
  panel.append(title,body);
  function edit() {
    const levels = divisionLevels(state).map(l=>({...l}));
    if (!levels.length) levels.push(...leagues.slice(0,2).map(l=>({id:l.id,up:1,down:1})));
    function draw() {
      const cards = levels.map((l,i) => {
        const select = h('select',{'aria-label':'Liga del nivel '+(i+1),onchange:e=>{l.id=e.target.value;l.number=undefined;draw();}},
          leagues.map(c=>h('option',{value:c.id,selected:c.id===l.id},c.name)));
        const editions=seasonsOf(state,l.id);
        const lastPlayed=editions.filter(s=>s.status!=='setup').at(-1);
        const choices=editions.filter(s=>s.number >= (lastPlayed?.number ?? 1));
        const cycle=h('label',null,'Temporada que aporta la tabla',h('select',{
          onchange:e=>{l.number=Number(e.target.value);}
        },choices.map(s=>h('option',{value:s.number,selected:s.number===(l.number??lastPlayed?.number??1)},
          s.label+' · '+({active:'en juego',setup:'en preparación',finished:'cerrada'}[s.status])))));
        function move(by) {
          [levels[i], levels[i+by]] = [levels[i+by], levels[i]];
          draw();
        }
        const quota = (key,label) => h('label',null,label,h('input',{type:'number',min:0,step:1,value:l[key],
          oninput:e=>{l[key]=e.target.valueAsNumber;}}));
        return h('div',{class:'division-level'},h('strong',null,'Nivel '+(i+1)),select,choices.length?cycle:null,
          i>0?quota('up','Ascienden al nivel superior'):null,
          i<levels.length-1?quota('down','Descienden al nivel inferior'):null,
          i ? button('Subir nivel',()=>move(-1)) : null,
          i<levels.length-1 ? button('Bajar nivel',()=>move(1)) : null,
          button('Quitar',()=>{levels.splice(i,1);draw();}));
      });
      const free = leagues.find(c=>!levels.some(l=>l.id===c.id));
      body.replaceChildren(...cards,h('div',{class:'actions actions-wrap'},
        free?button('Agregar nivel',()=>{levels.push({id:free.id,up:1,down:0});draw();}):null,
        button('Guardar niveles',async()=>{
          if (await guard(()=>session.run(s=>{saveDivisions(s,levels);syncPreparingSeasons(s);}))) show();
        }),button('Cancelar',()=>show())));
    }
    draw();
  }
  function show(fromTables = false) {
    const {rows,pending,errors} = divisionPreview(state);
    body.replaceChildren(h('div',{class:'actions actions-wrap'},button(rows.length?'Editar niveles':'Vincular ligas',edit)));
    if (!rows.length) return;
    const selections = rows.map(r=>[...(!fromTables && r.draft?.divisionReasons ? r.draft.participantIds : r.ids)]);
    if (!pending.length) body.append(button('Reiniciar',()=>show()),button('Recalcular desde las tablas finales',()=>show(true)),
      h('small',null,'Reiniciar recupera las listas que tenías al abrir este panel. Los cambios se guardan al confirmar.'));
    const notices = h('div',{'aria-live':'polite'});
    const confirm = button('Confirmar participantes de todas las divisiones',async()=>{
      if (await guard(()=>session.run(s=>confirmDivisions(s,selections,rows.map(r=>r.source.id))),'Temporadas preparadas')) {
        app.go('#/u/'+state.meta.id+'/comps/divisiones');
      }
    });
    const feedback = h('p', {role:'status',class:'muted small'});
    const pickers = [];
    const teams = [...state.teams.values()].filter(t=>!t.archived).sort((a,b)=>a.name.localeCompare(b.name,'es'));
    function refreshOptions(select, action, options, empty) {
      const previous = select.value;
      select.replaceChildren(...options.map(([id,label])=>h('option',{value:id,selected:id===previous},label)));
      if (!options.length) select.append(h('option',{value:''},empty));
      select.disabled = action.disabled = !options.length;
    }
    function validate() {
      const issues = [...errors,...selectionIssues(state,rows,selections)];
      const selected = new Set(selections.flat());
      const available = teams.filter(t=>!selected.has(t.id)).map(t=>[t.id,t.name]);
      for (const [i,controls] of pickers.entries()) {
        refreshOptions(controls.picker,controls.add,available,'Sin equipos disponibles');
        const assigned = teams.filter(t=>selected.has(t.id) && !selections[i].includes(t.id));
        refreshOptions(controls.transfer,controls.move,assigned.map(t=>[t.id,t.name+' · '+rows.filter((_,j)=>selections[j].includes(t.id)).map(r=>r.name).join(', ')]),'Sin equipos para mover');
      }
      const missing = [...new Set(rows.flatMap(r=>r.source.participantIds))].filter(id=>!selected.has(id) && !state.teams.get(id)?.archived);
      const sourceOwners = new Map();
      for (const row of rows) for (const id of row.source.participantIds) {
        if (!sourceOwners.has(id)) sourceOwners.set(id,[]);
        sourceOwners.get(id).push(row.name);
      }
      const overlaps = [...sourceOwners].filter(([,names])=>names.length>1).map(([id])=>state.teams.get(id)?.name);

      notices.replaceChildren(...issues.map(msg=>h('p',{class:'callout callout-warn'},msg)));
      if(issues.length && overlaps.length) notices.append(h('p',{class:'note'},'Figuraron en más de una tabla de origen: '+overlaps.join(', ')+'. Revisá las temporadas en Editar niveles o ajustá los participantes.'));
      if(issues.length && missing.length) notices.append(h('p',{class:'note'},'Participaron y quedaron sin asignar: '+missing.map(id=>state.teams.get(id)?.name??id).join(', ')));
      confirm.disabled = issues.length>0;
    }
    if (pending.length) body.append(h('p',{class:'note'},'Falta cerrar: '+pending.join(', ')));
    rows.forEach((r,i)=>{
      const card=h('section',{class:'division-level'},h('h3',null,(i+1)+'. '+r.name),
        h('small',null,'Cierre de '+(r.source?.label??('Temporada '+r.number))+' ('+({finished:'finalizada',active:'en juego',setup:'en preparación'}[r.source?.status]??'sin iniciar')+') → Temporada '+(r.number+1)+' · '+r.up+' ascienden · '+r.down+' descienden'));
      body.append(card);
      if(pending.length) {
        if(r.source) card.append(h('a',{class:'btn btn-small',href:'#/u/'+state.meta.id+'/season/'+r.source.id},r.source.status==='setup'?'Revisar participantes':'Ver temporada'));
        return;
      }
      const ids=selections[i];
      const list=h('ul',{class:'division-roster'});
      const picker=h('select',{'aria-label':'Agregar equipo a '+r.name});
      const count=h('small',null);
      function draw() {
        count.textContent=ids.length+' seleccionados · '+r.capacity+' en la temporada anterior';
        list.replaceChildren(...ids.map(id=>h('li',null,h('span',null,h('strong',null,state.teams.get(id)?.name??id),
          h('small',null,r.reasons[id]??'Selección manual')),button('Quitar',()=>{ids.splice(ids.indexOf(id),1);draw();validate();
            const other = rows.filter((_,j)=>selections[j].includes(id)).map(row=>row.name);
            feedback.textContent = state.teams.get(id).name + (other.length ? ' sigue en '+other.join(', ')+'. Podés moverlo desde la división de destino.' : ' quedó libre para agregar en cualquier división.');}))));
      }
      draw();
      const add = button('Agregar equipo',()=>{
        if(picker.value){const id=picker.value;ids.push(id);draw();validate();feedback.textContent=state.teams.get(id).name+' agregado a '+r.name+'.';}
      });
      const transfer = h('select',{'aria-label':'Mover equipo a '+r.name});
      const move = button('Mover a '+r.name,()=>{
        const id = transfer.value;
        if (!id || ids.includes(id)) return;
        for (const roster of selections) {
          const pos = roster.indexOf(id);
          if (pos !== -1) roster.splice(pos,1);
        }
        ids.push(id);
        for(const controls of pickers) controls.draw();
        validate();
        feedback.textContent = state.teams.get(id).name + ' pasó a '+r.name+'.';
      });
      pickers.push({picker,add,transfer,move,draw});
      card.append(count,list,h('div',{class:'actions actions-wrap'},picker,add),h('details',null,h('summary',null,'Mover desde otra división'),transfer,move));
    });
    if(!pending.length){validate();body.append(feedback,notices,confirm);}
  }
  panel.addEventListener('toggle',()=>{if(panel.open)show();});
  if (location.hash.endsWith('/comps/divisiones')) panel.open = true;
  return panel;
}
