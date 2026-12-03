import assert from 'node:assert/strict';
export async function pressScreens({base,send,evaluate,wait,viewports}){
  for(const mobile of viewports){
    await send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1280,height:850,deviceScaleFactor:1,mobile});
    await send('Page.navigate',{url:base+'/index.html'});await wait('!!document.querySelector(".app-home")');
    const ids=await evaluate(`(async()=>{
      const {Library}=await import('/src/storage/library.js'),{IdbBackend}=await import('/src/storage/idb.js');
      const {createTeam}=await import('/src/core/teams.js'),{convertSolo}=await import('/src/core/soloTeams.js');
      const {createCompetition}=await import('/src/core/competitions.js'),{createSeason,startSeason}=await import('/src/core/seasons.js');
      const {newsroom}=await import('/src/core/press.js');
      const lib=new Library(new IdbBackend()),u=await lib.create('Redacción'),ses=await lib.open(u.id),s=ses.state;
      const teams=['Alba','Sur','Norte','Oeste'].map(name=>{const t=createTeam(s,{name});convertSolo(s,t.id);return t.id});
      const c=createCompetition(s,{name:'Liga',kind:'league',config:{legs:2}});
      const season=startSeason(s,createSeason(s,c.id,{participantIds:teams}).id);newsroom(s).countdown=1;
      await ses.close();return {uid:u.id,id:season.id};
    })()`);
    const route=path=>evaluate('location.hash='+JSON.stringify('#/u/'+ids.uid+'/'+path));
    const click=async selector=>{await wait('!!document.querySelector('+JSON.stringify(selector)+')');await evaluate('document.querySelector('+JSON.stringify(selector)+').click()');};
    await route('season/'+ids.id+'/fixture');
    const play='[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Simular fecha")';
    await wait('!!('+play+')');await evaluate('('+play+').click()');await wait('!!document.querySelector(".event-alert")');
    assert.ok(await evaluate('document.querySelectorAll(".event-alert button").length>=2'));
    const began=Date.now();await wait('!document.querySelector(".event-alert")');
    assert.ok(Date.now()-began>=14500);await route('events');
    await click('.event-cut .press-choices button');await wait('!!document.querySelector(".event-outcome li")');
    const recorded=await evaluate('document.querySelector(".event-outcome").textContent');
    await send('Page.reload');await wait('!!document.querySelector(".event-outcome")');
    assert.equal(await evaluate('document.querySelector(".event-outcome").textContent'),recorded);
    await route('news');await click('.paper-cut');await wait('!!document.querySelector(".modal-body p")');await click('.modal-head button');
    await click('[aria-label="Configuración"]');
    const toggle='[...document.querySelectorAll("label")].find(l=>l.textContent.includes("Sistema de eventos")).querySelector("input")';
    await evaluate('('+toggle+').click()');await wait('document.querySelector("#save-status").textContent==="Guardado"');
    await send('Page.reload');await wait('!!document.querySelector(".paper-cut")');await click('[aria-label="Configuración"]');
    assert.equal(await evaluate('('+toggle+').checked'),false);
    await click('.modal-head button');
    await verifyAlerts({evaluate,wait,mobile});
    console.log('OK prensa '+(mobile?'móvil':'escritorio'));
  }
}

async function verifyAlerts({evaluate,wait,mobile}){
  await evaluate(`(async()=>{
    const {watchBulletins}=await import('/src/ui/pressDesk.js'),{app}=await import('/src/ui/app-context.js');
    const {Library}=await import('/src/storage/library.js'),{MemoryBackend}=await import('/src/storage/memory.js');
    const {createTeam}=await import('/src/core/teams.js'),{createPerson}=await import('/src/core/people.js');
    const {activeStintOf}=await import('/src/core/selectors.js');
    const {publish,newsroom}=await import('/src/core/press.js');
    const lib=new Library(new MemoryBackend()),u=await lib.create('Avisos'),ses=await lib.open(u.id);
    app.session=ses;app.refresh=async()=>{};window.stopRail=watchBulletins(ses);
    const s=ses.state,t=createTeam(s,{name:'Club de prueba'}),p=createPerson(s,{teamId:t.id,role:'delantero',name:'Juan'});
    window.addNews=key=>ses.run(s=>publish(s,key,'Resultados',key,'Club de prueba ganó.',t.id));
    window.addEvent=bad=>ses.run(s=>{newsroom(s).events.push({key:'caso'+bad,kind:'release',teamId:t.id,personId:p.id,stintId:bad?'caducó':activeStintOf(s,p.id).id,title:'Solicitud',body:'Juan pidió salir.',choices:[{label:'Conceder pase libre',action:'move',value:null}]});s.touchMeta();});
  })()`);
  await evaluate("addNews('Primera')");
  const start=Date.now();await new Promise(r=>setTimeout(r,1000));await evaluate("addNews('Segunda')");
  const selector=key=>'.news-alert[data-key="'+key+'"]';
  const rect=key=>'document.querySelector('+JSON.stringify(selector(key))+').getBoundingClientRect()';
  if(mobile){
    await evaluate(`const n=document.querySelector('.news-alert');for(const [type,x] of [['pointerdown',190],['pointerup',55]])n.dispatchEvent(new PointerEvent(type,{pointerType:'touch',clientX:x,clientY:20,bubbles:true}));`);
    assert.equal(await evaluate('!!document.querySelector('+JSON.stringify(selector('Primera'))+')'),false);
  }else{
    assert.ok(await evaluate(rect('Primera')+'.bottom < '+rect('Segunda')+'.top'));
    await wait('!document.querySelector('+JSON.stringify(selector('Primera'))+')');
    assert.ok(Date.now()-start>=4800);
  }
  assert.ok(await evaluate('!!document.querySelector('+JSON.stringify(selector('Segunda'))+')'));
  await wait('!document.querySelector('+JSON.stringify(selector('Segunda'))+')');
  assert.ok(Date.now()-start>=5800);
  await evaluate('addEvent(false)');await evaluate('document.querySelector(".event-alert .press-choices button").click()');
  await wait('!!document.querySelector(".result-alert")');
  assert.match(await evaluate('document.querySelector(".result-alert").textContent'),/Juan dejó Club de prueba.*agente libre/);
  const confirmed=Date.now();await wait('!document.querySelector(".result-alert")');assert.ok(Date.now()-confirmed>=4700);
  await evaluate('addEvent(true)');await evaluate('document.querySelector(".event-alert .press-choices button").click()');
  await wait('!document.querySelector(".event-alert")');assert.equal(await evaluate('!!document.querySelector(".result-alert")'),false);
  await evaluate('window.stopRail()');
}
