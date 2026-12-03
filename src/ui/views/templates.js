import { h, field, formModal } from '../dom.js';
import { app } from '../app-context.js';
import { loadTemplates } from '../../templateCatalog.js';

export async function templatesView(catalog = null) {
  catalog ??= await loadTemplates();
  async function use(item){
    const name=h('input',{type:'text',maxlength:60,required:true,value:item.title});
    const entry=await formModal({title:'Usar plantilla',submitLabel:'Crear partida',
      body:field('Nombre de la nueva partida',name),onSubmit:async()=>app.library.useTemplate(item.universe ?? await item.loadUniverse(),name.value)});
    if(entry)app.go('#/u/'+entry.id+'/teams');
  }
  return h('div',{class:'app app-home'},h('main',{class:'main saves template-page'},
    h('a',{href:'#/',class:'btn btn-small'},'‹ Menú principal'),
    h('h1',{class:'section-title'},'Plantillas de universos'),
    catalog.length?h('div',{class:'grid grid-universes'},catalog.map(item=>
      h('article',{class:'card template-card'},h('img',{src:item.image,alt:'',loading:'lazy'}),
        h('div',{class:'stack'},h('h2',null,item.title),h('p',null,item.description),
          h('button',{type:'button',class:'btn btn-primary',onclick:()=>use(item)},'Usar plantilla'))))):
      h('p',{class:'empty'},'Todavía no hay plantillas disponibles')));
}
