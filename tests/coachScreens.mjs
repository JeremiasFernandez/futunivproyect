import assert from 'node:assert/strict';

export async function testCoachScreens({base,send,evaluate,wait,viewports}) {
  const click=async(label,scope='document')=>{
    const expr='[...'+scope+'.querySelectorAll("button,a,summary")].find(el=>el.textContent.trim()==='+JSON.stringify(label)+')';
    await wait('!!('+expr+')'); await evaluate('('+expr+').click()');
  };
  for(const mobile of viewports) {
    await send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1280,height:850,deviceScaleFactor:1,mobile});
    await send('Page.navigate',{url:base+'/index.html'}); await wait('!!document.querySelector(".app-home")');
    await evaluate('localStorage.setItem("tuligaza-settings-v1",JSON.stringify({motion:"off",sound:false}))');
    await send('Page.reload'); await wait('document.documentElement.dataset.motion==="off"');
    const ids=await evaluate(`(async()=>{
      const {Library}=await import('/src/storage/library.js');
      const {IdbBackend}=await import('/src/storage/idb.js');
      const {createTeam}=await import('/src/core/teams.js');
      const {createPerson}=await import('/src/core/people.js');
      const {createCompetition}=await import('/src/core/competitions.js');
      const {createSeason,startSeason,recordMatchResult}=await import('/src/core/seasons.js');
      const {seasonMatches}=await import('/src/core/compQueries.js');
      const lib=new Library(new IdbBackend()),u=await lib.create('Banco de pruebas'),session=await lib.open(u.id);
      const s=session.state;
      const teams=['Alba','Sur'].map(name=>{const t=createTeam(s,{name}); for(const role of ['arquero','delantero'])createPerson(s,{name,role,teamId:t.id});return t.id});
      const make=(kind,name,config)=>{const c=createCompetition(s,{kind,name,config});return startSeason(s,createSeason(s,c.id,{participantIds:teams}).id)};
      const league=make('league','Liga del Sur',{legs:2}),cup=make('knockout','Copa del Sur',{groups:0,format:'single',finalFormat:'single'});
      const [first,final]=seasonMatches(s,league.id);
      window.changeLeader=async()=>{const ses=await lib.open(u.id);const home=first.homeId===teams[1];await ses.run(st=>recordMatchResult(st,first.id,{home:home?3:0,away:home?0:3}));await ses.close()};
      await session.close();return {uid:u.id,league:league.id,cup:cup.id,final:final.id,cupFinal:seasonMatches(s,cup.id)[0].id,teams};
    })()`);
    const route=async(path)=>{await evaluate('location.hash='+JSON.stringify('#/u/'+ids.uid+'/'+path))};
    await route('teams'); await wait('!!document.querySelector(".nav-transfers")');
    await evaluate('document.querySelector(".nav-transfers summary").click()');
    await click('DT','document.querySelector(".nav-transfers-options")');
    await wait('document.querySelector("main h1")?.textContent==="Directores técnicos"');
    const create=async(name,elo,label='Crear DT')=>{
      await click(label); await wait('!!document.querySelector(".modal input[type=number]")');
      await evaluate("document.querySelector('.modal input[maxlength=\"80\"]').value="+JSON.stringify(name));
      await evaluate('document.querySelector(".modal input[type=number]").value='+elo+';document.querySelector(".modal form").requestSubmit()');
      await wait('!document.querySelector(".modal")');
    };
    await create('Técnica Norte',505); await create('Técnico Sur',470);
    await wait('document.querySelectorAll(".coach-card").length===2');
    assert.match(await evaluate('document.querySelector(".coach-card").textContent'),/505/);
    await evaluate('const searchDT=document.querySelector("input[type=search]");searchDT.value="Sur";searchDT.dispatchEvent(new Event("input"))');
    await wait('document.querySelectorAll(".coach-card").length===1');
    await click('Contratar'); await wait('!!document.querySelector(".modal select")');
    await evaluate('document.querySelector(".modal select").value='+JSON.stringify(ids.teams[0])+';document.querySelector(".modal form").requestSubmit()');await wait('!document.querySelector(".modal")');
    await evaluate('document.querySelector("select[aria-label=Estado]").value="signed";document.querySelector("select[aria-label=Estado]").dispatchEvent(new Event("change"))');
    await wait('document.querySelectorAll(".coach-card").length===1 && document.querySelector(".coach-card").textContent.includes("Empleado")');
    await route('team/'+ids.teams[1]); await wait('document.body.textContent.includes("Crear y contratar DT")');
    await create('Técnica del club',550,'Crear y contratar DT');
    await wait('document.body.textContent.includes("Técnica del club")'); await click('Técnica del club');
    await wait('document.body.textContent.includes("Contrato vigente") && document.body.textContent.includes("550")');
    await route('team/'+ids.teams[0]); await wait('document.querySelector(".coach-profile")===null && document.querySelector(".banner-title")?.textContent==="Alba"');
    await click('Técnico Sur'); await wait('!!document.querySelector(".coach-profile")');
    await click('Liberar');
    await wait('!document.querySelector(".modal") && document.body.textContent.includes("Liberado")');
    await route('team/'+ids.teams[0]); await click('Contratar DT libre');
    await wait('!!document.querySelector(".modal select")');
    await evaluate('const optionsDT=document.querySelector(".modal select"); optionsDT.value=[...optionsDT.options].find(o=>o.textContent.includes("Técnica Norte")).value; document.querySelector(".modal form").requestSubmit()');
    await wait('!document.querySelector(".modal") && document.querySelector(".panel")?.textContent.includes("Técnica Norte")');
    await route('season/'+ids.league); await wait('document.querySelector(".league-leader")?.textContent.includes("Alba")');
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".league-leader td")).borderTopWidth'),'2px');
    await evaluate('location.hash="#/"'); await wait('!!document.querySelector(".app-home")');
    await evaluate('window.changeLeader()');
    await route('season/'+ids.league);await wait('document.querySelector(".league-leader")?.textContent.includes("Sur")');
    assert.equal(await evaluate('document.querySelector(".leader-label").textContent'),'Líder provisional');
    for(const [match,competition] of [[ids.final,'Liga del Sur'],[ids.cupFinal,'Copa del Sur']]){
      await route('match/'+match); await wait('!!document.querySelector("main") && document.body.textContent.includes("Simular")');
      await evaluate('[...document.querySelectorAll("button")].find(el=>el.textContent.includes("Simular")).click()');
      await wait('!!document.querySelector(".championship")');
      assert.match(await evaluate('document.querySelector(".championship").textContent'),new RegExp(competition));
      await click('Continuar','document.querySelector(".championship")');await wait('!document.querySelector(".championship")');
      await send('Page.reload');await wait('window.__tuligazaBooted && !!document.querySelector(".universe-name")');
      assert.equal(await evaluate('document.querySelectorAll(".championship").length'),0);
    }
    await route('season/'+ids.league);await wait('document.querySelector(".leader-label")?.textContent==="Campeón definitivo"');
    console.log('OK · '+(mobile?'móvil':'escritorio')+' · directorio, contratos, líder, campeón de liga y copa, cierre y recarga');
  }
}

