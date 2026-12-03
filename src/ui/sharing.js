import { h, field, formModal, openModal, toast } from './dom.js';
import { gameFileBlob, readGameFile } from '../storage/compact.js';
import { app } from './app-context.js';
import { guard } from './actions.js';

// Descarga el universo comprimido (.tuligaza). Si el navegador no puede comprimir, baja el JSON de siempre.
export async function downloadGame(file,name) {
  const {blob,ext}=await gameFileBlob(file);
  const url=URL.createObjectURL(blob);
  h('a',{href:url,download:name+ext}).click();
  setTimeout(()=>URL.revokeObjectURL(url),3000);
}
export async function importSeedDialog() {
  const input=h('textarea',{rows:5,spellcheck:false,placeholder:'TLZ1…'});
  const entry=await formModal({title:'Importar seed',submitLabel:'Crear partida',body:field('Seed del universo',input),
    onSubmit:()=>app.library.importSeed(input.value)});
  if(entry)app.go('#/u/'+entry.id+'/teams');
}
export async function shareDialog(entry) {
  const library=app.library;
  const output=h('textarea',{readonly:true,rows:4,spellcheck:false,'aria-label':'Seed para compartir'});
  const copy=h('button',{type:'button',class:'btn btn-primary',onclick:async()=>{
    try{await navigator.clipboard.writeText(output.value);toast('Seed copiada.','ok');}
    catch{output.focus();output.select();toast('Seleccioná Copiar para compartir la seed.');}
  }},'Copiar seed');
  const result=h('div',{class:'stack',hidden:true},output,copy);
  const buttons=[];
  const choices=[['initial','Seed inicial'],['full','Seed completa']];
  for(const [kind,label] of choices){
    buttons.push(h('button',{class:'btn',type:'button',onclick:async()=>{
      for(const b of buttons)b.disabled=true;
      result.hidden=true;
      try{await guard(async()=>{output.value=await library.shareSeed(entry.id,kind);result.hidden=false;});}
      finally{for(const b of buttons)b.disabled=false;}
    }},label));
  }
  openModal({title:'Compartir universo',content:h('div',{class:'stack'},
    h('strong',null,entry.name),h('p',null,'La seed inicial guarda el punto de partida. La completa incluye las temporadas, resultados y noticias hasta hoy.'),
    h('small',null,'En partidas antiguas ya iniciadas, la seed inicial usa los planteles y reglas actuales y reinicia el progreso.'),
    h('div',{class:'actions actions-wrap'},buttons),result,
    h('button',{class:'btn',type:'button',onclick:()=>guard(async()=>{
      await library.backup(entry.id);toast('Backup guardado. Podés recuperarlo desde Backups en el inicio.','ok');
    })},'Guardar backup local'))});
}
export async function backupsDialog() {
  const entries=await app.backend.listBackups();
  const modal=openModal({title:'Backups',content:h('div',{class:'stack'},
    h('label',{class:'btn'},'Restaurar archivo de backup',h('input',{class:'sr-only',type:'file',accept:'.tuligaza,.json,.gz,application/json,application/gzip,application/octet-stream',onchange:e=>guard(async()=>{
      const file=e.target.files[0];e.target.value='';if(!file)return;
      const entry=await app.library.importGame(await readGameFile(file));modal.close();app.go('#/u/'+entry.id+'/teams');
    })})),
    entries.length?entries.sort((a,b)=>b.date-a.date).map(b=>h('article',{class:'panel'},h('strong',null,b.name),h('p',null,new Date(b.date).toLocaleString('es-AR')),
      h('div',{class:'actions actions-wrap'},h('button',{class:'btn',type:'button',onclick:()=>guard(async()=>{
        const entry=await app.library.restoreBackup(b.id);modal.close();app.go('#/u/'+entry.id+'/teams');
      })},'Restaurar copia'),h('button',{class:'btn',type:'button',onclick:()=>guard(async()=>{
        await downloadGame(await app.backend.readBackup(b.id),b.name+'-backup-'+new Date(b.date).toISOString().slice(0,10));
      })},'Descargar backup')))):h('p',null,'Todavía no hay backups locales.'))});
}
