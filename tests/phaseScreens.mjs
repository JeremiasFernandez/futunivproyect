import assert from 'node:assert/strict';

export async function phaseScreens({base,send,evaluate,wait,viewports}) {
  for (const mobile of viewports) {
    await send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1280,height:850,deviceScaleFactor:1,mobile});
    await send('Page.navigate',{url:base+'/index.html'});
    await wait('!!document.querySelector(".app-home")');
    const route = await evaluate(`(async()=>{
      const {Library}=await import('/src/storage/library.js'), {IdbBackend}=await import('/src/storage/idb.js');
      const {createTeam}=await import('/src/core/teams.js'), {convertSolo}=await import('/src/core/soloTeams.js');
      const {createCompetition}=await import('/src/core/competitions.js'), {createSeason,startSeason}=await import('/src/core/seasons.js');
      const {simulateMatchday}=await import('/src/core/simulation.js');
      const lib=new Library(new IdbBackend()), universe=await lib.create('Dos torneos'), session=await lib.open(universe.id), s=session.state;
      const ids=['Norte','Sur','Oeste','Este'].map(name=>{const team=createTeam(s,{name});convertSolo(s,team.id);return team.id});
      const b=createCompetition(s,{name:'Liga B',kind:'league'});
      const a=createCompetition(s,{name:'Liga A',kind:'league'});
      const setup=createSeason(s,a.id,{participantIds:ids.slice(0,2)});
      window.setupRoute='#/u/'+universe.id+'/season/'+setup.id;
      const cup=createCompetition(s,{name:'Copa del Apertura',kind:'knockout'});
      const comp=createCompetition(s,{name:'Liga anual',kind:'league',config:{splitSeason:true,titleMode:'both',phaseRoutes:[{scope:'opening',first:1,count:2,targetId:cup.id}]}});
      const season=createSeason(s,comp.id,{participantIds:ids});
      startSeason(s,season.id);
      while(season.status==='active') simulateMatchday(s,season.id);
      const draft=createSeason(s,cup.id);
      window.draftRoute='#/u/'+universe.id+'/season/'+draft.id;
      window.compRoute='#/u/'+universe.id+'/comp/'+comp.id;
      await session.close();
      return '#/u/'+universe.id+'/season/'+season.id+'/table';
    })()`);
    await evaluate('location.hash='+JSON.stringify(route));
    const selector='select[aria-label="Tabla del torneo"]';
    const table='document.querySelector(".standings tbody .col-played")';
    await wait(table+'?.textContent === "6"');
    for (const tournament of ['Apertura','Clausura']) {
      await wait(`document.querySelector('.championship .celebrate-sub')?.textContent.includes('${tournament}')`);
      assert.equal(await evaluate("document.querySelectorAll('.championship').length"),1);
      await evaluate("document.querySelector('.championship button').click()");
    }
    await wait("!document.querySelector('.championship')");
    for (const phase of ['opening','closing','annual']) {
      await evaluate(`{const el=document.querySelector('${selector}'); el.value='${phase}'; el.dispatchEvent(new Event('change'));}`);
      assert.equal(await evaluate(table+'.textContent'),phase==='annual'?'6':'3');
    }
    await evaluate('location.hash=window.draftRoute');
    await wait('document.querySelector(".pick-teams")');
    assert.equal(await evaluate("document.querySelectorAll('.pick-tile.is-on').length"),2);
    assert.ok(await evaluate("document.body.textContent.includes('2.º · Apertura · Liga anual')"));
    await evaluate('location.hash=window.compRoute');
    const edit="[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Editar reglas'))";
    await wait(edit); await evaluate(edit+'.click()');
    await wait("document.querySelector('select[aria-label=\"Tabla de origen\"]')");
    assert.equal(await evaluate("document.querySelector('select[aria-label=\"Tabla de origen\"]').value"),'opening');
    await evaluate("document.querySelector('.modal button').click()");
    await evaluate('location.hash=window.setupRoute');
    await wait(`document.querySelector('select[aria-label="Liga para los equipos restantes"]')`);
    await evaluate(`{const select=document.querySelector('select[aria-label="Liga para los equipos restantes"]');select.closest('details').open=true;select.value=[...select.options].find(o=>o.text==='Liga B').value;select.parentNode.querySelector('button').click()}`);
    await wait("document.querySelector('.crumb')?.textContent.includes('Liga B')");
    assert.equal(await evaluate("document.querySelectorAll('.pick-tile.is-on').length"),2);
    await send('Page.navigate',{url:'about:blank'});
    await wait('location.href === "about:blank"');
    await send('Page.navigate',{url:base+'/index.html'+route});
    await wait(table+'?.textContent === "6"');
    assert.equal(await evaluate("document.querySelectorAll('.championship').length"),0);
    assert.equal(await evaluate("document.querySelectorAll('.stat-champ').length"),2);
    console.log('OK · temporada completa, tres tablas y recarga · '+(mobile?'390':'1280')+' px');
  }
}
