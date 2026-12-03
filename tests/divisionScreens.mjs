import assert from 'node:assert/strict';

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
    const btn=name=>'[...document.querySelectorAll(".divisions-body button")].find(b=>b.textContent==='+JSON.stringify(name)+')';
    const click=async name=>{await wait('!!('+btn(name)+')');await evaluate('('+btn(name)+').click()')};
    await click('Vincular ligas');await click('Agregar nivel');
    await evaluate('document.querySelectorAll(".division-level input").forEach(i=>{i.value=2;i.dispatchEvent(new Event("input"))})');
    await click('Guardar niveles');await wait('document.querySelectorAll(".division-roster li").length===12');
    const options = () => evaluate("Array.from(document.querySelectorAll('.division-level select[aria-label^=Agregar]'),s=>Array.from(s.options,o=>o.textContent))");
    const empty = Array.from({length:3},()=>['Sin equipos disponibles']);
    assert.deepEqual(await options(),empty);
    const roster = () => evaluate("Array.from(document.querySelectorAll('.division-roster'),list=>Array.from(list.querySelectorAll('strong'),el=>el.textContent))");
    const original=await roster();
    await evaluate('document.querySelector(".division-level details summary").click()');
    await evaluate('document.querySelector(".division-level details button").click()');
    const moved=await roster();
    assert.equal(moved[0].length,5);
    assert.equal(moved.flat().length,new Set(moved.flat()).size);
    await click('Reiniciar');assert.deepEqual(await roster(),original);
    const removed=await evaluate('document.querySelector(".division-roster strong").textContent');
    await click('Quitar');
    assert.deepEqual(await options(),Array.from({length:3},()=>[removed]));
    const confirm='Confirmar participantes de todas las divisiones';
    assert.equal(await evaluate('('+btn(confirm)+').disabled'),false);
    await evaluate('[...document.querySelector(".division-level select").options].find(o=>o.textContent==='+JSON.stringify(removed)+').selected=true');
    await click('Agregar equipo');assert.deepEqual(await options(),empty);await click(confirm);
    await wait('document.querySelectorAll(".division-level a").length===3');
    await evaluate('document.querySelector(".division-level a").click()');
    await wait('document.querySelectorAll(".pick-tile.is-on").length===4');
    assert.ok(await evaluate('document.querySelector(".pick-teams").textContent.includes("Asciende desde")'));
    console.log('OK divisiones '+(mobile?'móvil':'escritorio'));
  }
}
