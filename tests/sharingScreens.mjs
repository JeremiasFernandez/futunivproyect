import {cp,mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

export async function sharingScreens({base,send,evaluate,wait,viewports}){
  for(const mobile of viewports){
    await send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1280,height:850,deviceScaleFactor:1,mobile});
    await send('Page.navigate',{url:base+'/index.html'});await wait('!!document.querySelector(".app-home")');
    const click=async css=>{const el='document.querySelector('+JSON.stringify(css)+')';await wait('!!'+el);await evaluate(el+'.click()');};
    const action=async(name,selector='button')=>{
      const expr='[...document.querySelectorAll('+JSON.stringify(selector)+')].find(e=>e.textContent.trim()==='+JSON.stringify(name)+')';
      await wait('!!('+expr+')');await evaluate('('+expr+').click()');
    };
    await click('.title-more');
    await click('a[href="#/plantillas"]');
    await wait('document.querySelector(".template-card h2")?.textContent==="Horóscopo"');
    assert.ok(await evaluate('document.querySelectorAll(".template-card").length>=1'));
    await click('a[href="#/"]');
    await wait('!!document.querySelector("#newgame-name")');
    await evaluate('document.querySelector("#newgame-name").value="Federación prueba"');await click('.newgame button');
    await wait('!!document.querySelector(".hud")');await click('a[href="#/"]');
    await action('Compartir y backups');await action('Seed completa');
    await wait('document.querySelector("textarea[readonly]")?.value.startsWith("TLZ1.")');
    const seed=await evaluate('document.querySelector("textarea[readonly]").value');
    await action('Guardar backup local');await wait('document.body.innerText.includes("Backup guardado")');await click('.modal-head button');
    await action('Backups');await action('Restaurar copia');await wait('!!document.querySelector(".hud")');await click('a[href="#/"]');
    await click('.title-more');await evaluate('[...document.querySelectorAll(".more-tile")].find(e=>e.textContent.includes("Importar seed")).click()');await evaluate('document.querySelector("textarea").value='+JSON.stringify(seed));
    await action('Crear partida');await wait('!!document.querySelector(".hud")');await evaluate('location.hash="#/plantillas"');await wait('!!document.querySelector(".template-page")');
    // Populate a fixture only in the isolated browser test.
    await evaluate(`(async()=>{
      const {app}=await import('/src/ui/app-context.js'),{Library}=await import('/src/storage/library.js');
      const {IdbBackend}=await import('/src/storage/idb.js'),{templatesView}=await import('/src/ui/views/templates.js');
      app.library=new Library(new IdbBackend());
      const entry=(await app.library.list())[0],universe=await app.library.exportGame(entry.id);
      document.querySelector('#root').replaceChildren(await templatesView([{title:'Copa de prueba',description:'Plantel preparado',image:'/portrait.svg',universe}]));
    })()`);
    await action('Usar plantilla');await evaluate('document.querySelector(".modal input").value="Mi federación"');
    await action('Crear partida');await wait('document.querySelector(".universe-name")?.textContent==="Mi federación"');
    console.log('OK compartir, backups y catálogo '+(mobile?'móvil':'escritorio'));
  }
  const root=fileURLToPath(new URL('../',import.meta.url));
  await send('Page.navigate',{url:pathToFileURL(join(root,'index.html')).href+'#/plantillas'});
  await wait('document.querySelector(".template-card img")?.naturalWidth>0');
    await evaluate('document.querySelector(".template-card button").click()');
    await evaluate('document.querySelector(".modal input").value="Partida offline";document.querySelector(".modal form").requestSubmit()');
    await wait('document.querySelector(".universe-name")?.textContent==="Partida offline"');
    await send('Page.reload');await wait('document.querySelector(".universe-name")?.textContent==="Partida offline"');
    console.log('OK plantilla empaquetada y partida persistida en file://');


}
