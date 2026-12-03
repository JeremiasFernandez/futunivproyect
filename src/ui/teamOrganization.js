import { refreshLabelPlaces } from '../core/labelPlaces.js';
import { h, field, formModal, confirmDialog } from './dom.js';
import { app } from './app-context.js';
import { newId } from '../core/ids.js';
import { updateTeam } from '../core/teams.js';

export const labelsOf = state => state.meta.config.clubLabels ?? [];
const button = (name, action) => h('button',{type:'button',class:'btn btn-small',onclick:action},name);

export function favoriteButton(team) {
  const toggle = button(team.favorite ? '★ Favorito' : '☆ Favorito', async () => {
    await app.session.run(state => updateTeam(state,team.id,{favorite:!team.favorite}));
    await app.refresh();
  });
  toggle.setAttribute('aria-pressed',String(!!team.favorite));
  return toggle;
}

export function labelFields(state,team) {
  const boxes=labelsOf(state).map(label=>{
    const input=h('input',{type:'checkbox',value:label.id,checked:team?.labelIds?.includes(label.id)});
    return {input,node:h('label',{class:'club-label',style:'--tag:'+label.color},input,label.name)};
  });
  return {node:boxes.length?h('fieldset',null,h('legend',null,'Etiquetas'),boxes.map(b=>b.node)):null,
    values:()=>boxes.filter(b=>b.input.checked).map(b=>b.input.value)};
}

export function labelChip(label) {
  return h('span',{class:'club-label',style:'--tag:'+label.color},label.name);
}

export function manageLabels(state) {
  async function edit(label) {
    const name=h('input',{value:label?.name??'',maxlength:60,required:true});
    const color=h('input',{type:'color',value:label?.color??'#ffc928'});
    const saved=await formModal({title:label?'Editar etiqueta':'Crear etiqueta',body:[field('Nombre',name),field('Color',color)],onSubmit:()=>app.session.run(s=>{
      const title=name.value.trim();
      if (!title) throw new Error('Escribí un nombre.');
      const labels=labelsOf(s);
      if(labels.some(l=>l.id!==label?.id && l.name.localeCompare(title,'es',{sensitivity:'base'})===0)) throw new Error('Ya existe una etiqueta con ese nombre.');
      const row={id:label?.id??newId('tag_'),name:title,color:color.value};
      s.meta.config.clubLabels=label?labels.map(l=>l.id===label.id?row:l):[...labels,row];
      s.touchMeta();return row;
    })});
    if(saved) await app.refresh();
  }
  async function remove(label){
    if(!await confirmDialog({title:'Eliminar '+label.name,message:['Se quitará esta etiqueta de todos los clubes.'],confirmLabel:'Eliminar',danger:true})) return;
    await app.session.run(s=>{
      s.meta.config.clubLabels=labelsOf(s).filter(l=>l.id!==label.id);s.touchMeta();
      for(const team of s.teams.values()) if(team.labelIds?.includes(label.id)){
        team.labelIds=team.labelIds.filter(id=>id!==label.id);s.put('teams',team);
      }
      refreshLabelPlaces(s);
    });
    await app.refresh();
  }
  return h('details',{class:'panel label-admin'},h('summary',null,'Administrar etiquetas'),button('Crear etiqueta',()=>edit(null)),
    labelsOf(state).map(l=>h('div',{class:'actions actions-wrap'},labelChip(l),[...state.teams.values()].filter(t=>!t.archived && t.labelIds?.includes(l.id)).length+' clubes',
      button('Editar',()=>edit(l)),button('Eliminar',()=>remove(l)))));
}

