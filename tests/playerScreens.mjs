import assert from 'node:assert/strict';

export async function playerScreens({base,send,evaluate,wait,viewports}){
  const click=async label=>{
    const expr='[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==='+JSON.stringify(label)+')';
    await wait('!!('+expr+')');await evaluate('('+expr+').click()');
  };
  for(const mobile of viewports){
    await send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1280,height:850,deviceScaleFactor:1,mobile});
    await send('Page.navigate',{url:base+'/index.html'});await wait('!!document.querySelector(".app-home")');
    const ids=await evaluate(`(async()=>{
      const {Library}=await import('/src/storage/library.js'),{IdbBackend}=await import('/src/storage/idb.js');
      const {createTeam}=await import('/src/core/teams.js'),{convertSolo}=await import('/src/core/soloTeams.js');
      const {createCompetition}=await import('/src/core/competitions.js'),{createSeason,startSeason}=await import('/src/core/seasons.js');
      const {simulateMatchday}=await import('/src/core/simulation.js');
      const lib=new Library(new IdbBackend()),u=await lib.create('Prueba de jugadores'),ses=await lib.open(u.id),s=ses.state;
      const teams=['Norte','Sur','Alba','Paz'].map(name=>createTeam(s,{name}));
      const c=createCompetition(s,{name:'Liga',kind:'league',config:{legs:2}});
      for(const t of teams.slice(2))convertSolo(s,t.id);
      const played=startSeason(s,createSeason(s,c.id,{participantIds:teams.slice(2).map(t=>t.id)}).id);
      while(played.status==='active')simulateMatchday(s,played.id);
      const draft=createSeason(s,c.id);
      await ses.close();return {uid:u.id,team:teams[0].id,season:draft.id,player:teams[2].soloPlayerId};
    })()`);
    const route=async path=>evaluate('location.hash='+JSON.stringify('#/u/'+ids.uid+'/'+path));
    await route('team/'+ids.team);await click('Activar jugador único');await click('Convertir a jugador único');
    await wait('document.body.textContent.includes("Volver a plantilla normal")');
    await route('season/'+ids.season);
    const tile='[...document.querySelectorAll(".pick-tile")].find(b=>b.querySelector("strong").textContent==="Sur")';
    await wait('!!('+tile+')');await evaluate('('+tile+').click()');await click('Cancelar');
    assert.equal(await evaluate('('+tile+').getAttribute("aria-pressed")'),'false');
    await evaluate('('+tile+').click()');await click('Convertir a jugador único');await wait('('+tile+').getAttribute("aria-pressed")==="true"');
    await route('person/'+ids.player+'/history');await click('Temporadas');await wait('!!document.querySelector(".career-periods .grade-square")');
    await click('Evolución');await wait('document.querySelectorAll(".trend-panel svg").length===2');
    await evaluate('const sl=document.querySelector(".career-trends input");sl.value=0;sl.dispatchEvent(new Event("input"))');
    assert.match(await evaluate('document.querySelector(".match-snapshot").textContent'),/Fecha 1/);
    const colors=await evaluate(`(async()=>{const {gradeColor}=await import('/src/ui/playerTimeline.js');return [1,4.5,5,5.5,6.5,7,8.5,9.99,10,null].map(gradeColor)})()`);
    assert.deepEqual(colors,['violet','violet','red','red','yellow','green','forest','forest','sky','missing']);
    console.log('OK jugadores '+(mobile?'móvil':'escritorio'));
  }
}
