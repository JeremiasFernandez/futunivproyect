import assert from 'node:assert/strict';

// Panel "Próxima temporada": armar la pirámide, ver quién sube y baja, ajustar y confirmar.
export async function divisionScreens({base,send,evaluate,wait,viewports}) {
  for (const mobile of viewports) {
    await send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1280,height:850,deviceScaleFactor:1,mobile});
    await send('Page.navigate',{url:base+'/index.html'});
    await wait('!!document.querySelector(".app-home")');
    const route=await evaluate(`(async()=>{
      const {Library}=await import('/src/storage/library.js'),{IdbBackend}=await import('/src/storage/idb.js');
      const {createTeam}=await import('/src/core/teams.js'),{convertSolo}=await import('/src/core/soloTeams.js');
      const {createCompetition}=await import('/src/core/competitions.js');
      const {createSeason,startSeason,recordMatchResult}=await import('/src/core/seasons.js');
      const {seasonMatches}=await import('/src/core/compQueries.js');
      const lib=new Library(new IdbBackend()),u=await lib.create('Invictos'),ses=await lib.open(u.id),s=ses.state;
      for(const name of ['Primera','Segunda','Tercera']){
        const teams=[1,2,3,4].map(n=>{const t=createTeam(s,{name:name+n});convertSolo(s,t.id);return t.id});
        const comp=createCompetition(s,{name,kind:'league',config:{legs:1}});
        const season=startSeason(s,createSeason(s,comp.id,{participantIds:teams}).id);
        for(const m of seasonMatches(s,season.id))recordMatchResult(s,m.id,{home:0,away:0});
        season.celebrationPending=false;s.put('seasons',season);
      }
      await ses.close();return '#/u/'+u.id+'/comps/divisiones';
    })()`);
    await evaluate('location.hash='+JSON.stringify(route));
    const btn=name=>'[...document.querySelectorAll(".season-hub button")].find(b=>b.textContent.trim()==='+JSON.stringify(name)+')';
    const click=async name=>{await wait('!!('+btn(name)+')');await evaluate('('+btn(name)+').click()')};
    await click('Armar pirámide');await click('+ Agregar división');
    assert.equal(await evaluate('document.querySelectorAll(".pyramid-level").length'),3);
    await click('Guardar pirámide');await wait('document.querySelectorAll(".div-card").length===3');
    const sizes=()=>evaluate('Array.from(document.querySelectorAll(".div-card header small"),e=>e.textContent)');
    assert.deepEqual(await sizes(),['4 equipos','4 equipos','4 equipos']);
    assert.ok(await evaluate('document.querySelector(".div-card").textContent.includes("Llegan")'));
    await click('Ajustar equipos');
    await evaluate('document.querySelector(".roster-box summary").click()');
    await evaluate('(()=>{const s=document.querySelector(".roster-list select");s.value="1";s.dispatchEvent(new Event("change"))})()');
    assert.deepEqual(await sizes(),['3 equipos','5 equipos','4 equipos']);
    assert.ok(await evaluate('document.querySelector(".roster-box").open'));
    await click('Deshacer cambios');assert.deepEqual(await sizes(),['4 equipos','4 equipos','4 equipos']);
    await click('Confirmar próxima temporada');
    await wait('document.querySelectorAll(".level-state.is-ready").length===3');
    await evaluate('document.querySelector(".pyramid-view a").click()');
    await wait('document.querySelectorAll(".pick-tile.is-on").length===4');
    assert.ok(await evaluate('document.querySelector(".pick-teams").textContent.includes("Asciende desde")'));
    console.log('OK divisiones '+(mobile?'móvil':'escritorio'));
  }
}
