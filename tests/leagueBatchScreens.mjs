import assert from 'node:assert/strict';

export async function leagueBatchScreens({base,send,evaluate,wait,viewports}) {
  for (const mobile of viewports) {
    await send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1280,height:850,deviceScaleFactor:1,mobile});
    await send('Emulation.setTouchEmulationEnabled',{enabled:mobile});
    await send('Page.navigate',{url:base+'/index.html'});
    await wait('!!document.querySelector(".app-home")');
    const uid = await evaluate(`(async()=>{
      const {Library}=await import('/src/storage/library.js'),{IdbBackend}=await import('/src/storage/idb.js');
      const {createTeam}=await import('/src/core/teams.js'),{convertSolo}=await import('/src/core/soloTeams.js');
      const {createCompetition}=await import('/src/core/competitions.js'),{createSeason,startSeason}=await import('/src/core/seasons.js');
      const {simulateMatch}=await import('/src/core/simulation.js'),{seasonMatches}=await import('/src/core/compQueries.js');
      const lib=new Library(new IdbBackend()), universe=await lib.create('Fecha múltiple'), session=await lib.open(universe.id), s=session.state;
      const teams=['Sur','Norte','Este','Oeste'].map(name=>{const team=createTeam(s,{name});convertSolo(s,team.id);return team.id});
      for(const name of ['Primera','Provincial','Segunda','Regional','Copa']){
        const cup=name==='Copa';
        const comp=createCompetition(s,{name,kind:cup?'knockout':'league',config:cup?{}:{legs:1}});
        const season=createSeason(s,comp.id,{participantIds:name==='Provincial'?[]:name==='Regional'?teams:teams.slice(0,2)});
        if(name==='Regional'){
          startSeason(s,season.id);
          const first=seasonMatches(s,season.id)[0];simulateMatch(s,first.id);window.firstMatch=JSON.stringify(first);
          window.regionId=season.id;
        }
      }
      await session.close();return universe.id;
    })()`);
    await evaluate('location.hash='+JSON.stringify('#/u/'+uid+'/comps'));
    const click = async css => {
      const target = 'document.querySelector(' + JSON.stringify(css) + ')';
      await wait('!!' + target);
      await evaluate(target + '.scrollIntoView({block:"nearest",behavior:"instant"})');
      const {x,y,hit} = await evaluate(`(()=>{
        const el=${target}, rect=el.getBoundingClientRect();
        const x=rect.left+rect.width/2, y=rect.top+rect.height/2;
        return {x,y,hit:el.contains(document.elementFromPoint(x,y))};
      })()`);
      assert.ok(hit, 'El puntero debe alcanzar ' + css);
      if (mobile) {
        await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      } else {
        await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
        await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
      }
    };
    await click('.league-actions summary');await click('.league-options button:last-child');
    await wait('document.querySelector(".league-report").textContent.includes("2 ligas iniciadas")');
    assert.match(await evaluate('document.querySelector(".league-report").textContent'),/Provincial.*2 equipos/);
    await click('.league-actions summary');
    assert.ok(await evaluate('document.querySelector(".league-options").getBoundingClientRect().bottom <= document.querySelector(".grid-comps").getBoundingClientRect().top'));
    await click('.league-options button');
    await wait('!!document.querySelector(".championship")');
    const title=await evaluate('document.querySelector(".championship .celebrate-kicker").textContent');
    assert.match(title,/Primera|Segunda/);
    await evaluate('document.querySelector(".championship button").click()');
    await wait('document.querySelector(".championship .celebrate-kicker")?.textContent !== '+JSON.stringify(title)+' && document.querySelectorAll(".championship").length===1');
    await evaluate('document.querySelector(".championship button").click()');await wait('!document.querySelector(".championship")');
    assert.match(await evaluate('document.querySelector(".league-report").textContent'),/3 ligas avanzaron/);
    const counts=await evaluate(`(async()=>{
      const {IdbBackend}=await import('/src/storage/idb.js');const data=await new IdbBackend().loadUniverse(${JSON.stringify(uid)});
      const original=JSON.parse(window.firstMatch),matches=data.matches.filter(m=>m.seasonId===window.regionId);
      return [matches.filter(m=>m.result).length,JSON.stringify(matches.find(m=>m.id===original.id).result)===JSON.stringify(original.result),
        data.seasons.filter(s=>s.status==='finished'&&!s.celebrationPending).length];
    })()`);
    assert.deepEqual(counts,[2,true,2]);
    console.log('OK acciones de ligas '+(mobile?'móvil':'escritorio'));
  }
}
