import assert from 'node:assert/strict';

export async function unbeatenScreens({base,send,evaluate,wait,viewports}) {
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
      const teams=['Chacarita','Ferro','Atlanta','Colón'].map(name=>{const t=createTeam(s,{name});convertSolo(s,t.id);return t.id});
      const c=createCompetition(s,{name:'Liga',kind:'league',config:{legs:2}});
      const season=startSeason(s,createSeason(s,c.id,{participantIds:teams}).id);
      const fixtures=seasonMatches(s,season.id);
      const opener=fixtures.find(m=>m.matchday===1);
      const lateLoss=fixtures.find(m=>m.matchday===4);
      for(const m of fixtures.filter(m=>m.matchday<=5)){
        recordMatchResult(s,m.id,{home:1,away:m===opener || m===lateLoss ? 0 : 1});
      }
      await ses.close();return '#/u/'+u.id+'/season/'+season.id+'/fixture';
    })()`);
    await evaluate('location.hash='+JSON.stringify(route));
    const btn='[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Simular fecha")';
    await wait('!!('+btn+')');await evaluate('('+btn+').click()');
    await wait('document.querySelectorAll(".broadcast-club .broadcast-unbeaten").length===2');
    const badges=await evaluate("Array.from(document.querySelectorAll('.broadcast-club .broadcast-unbeaten'), b=>[b.textContent,getComputedStyle(b).display])");
    assert.ok(badges.every(([,display])=>display===(mobile?'block':'inline-block')));
    await wait('!!document.querySelector(".broadcast-complete")');
    const summary=await evaluate("Array.from(document.querySelectorAll('.broadcast-result .broadcast-unbeaten'), b=>b.textContent)");
    assert.ok(summary.length>=2 && summary.length<4);
    assert.ok(summary.every(label=>label==='🔥 5'));
    console.log('Rachas verificadas '+(mobile?'móvil':'escritorio'));
  }
}
