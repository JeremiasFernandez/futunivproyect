// node tests/e2e_broadcast.mjs
// CHROME_PATH permite usar otro ejecutable. CHROME_NO_SANDBOX=1 solo para entornos de CI aislados.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const chromePath = process.env.CHROME_PATH ?? (process.platform === 'win32'
  ? join(process.env.ProgramFiles ?? 'C:/Program Files', 'Google/Chrome/Application/chrome.exe') : '/usr/bin/chromium');
await access(chromePath);
const host = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if(path==='/portrait.svg'){res.writeHead(200,{'Content-Type':'image/svg+xml'}).end('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="140"><rect width="80" height="140" fill="green"/></svg>');return;}
  if (path !== '/index.html' && !/^\/src\/(?:[\w-]+\/)*[\w-]+\.js$/.test(path)) {
    res.writeHead(404).end();
    return;
  }
  try {
    res.setHeader('Content-Type', extname(path) === '.html' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8');
    res.end(await readFile(join(root, path)));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => host.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${host.address().port}`;
const profile = await mkdtemp(join(tmpdir(), 'tuligaza-broadcast-'));
const chrome = spawn(chromePath, [
  '--headless=new', '--no-first-run', '--disable-gpu', '--disable-background-networking', '--enable-logging=stderr',
  ...(process.env.CHROME_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
let socket;
try {
  let port;
  for (let i = 0; i < 155 && !port; i++) {
    try { [port] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/); }
    catch { await delay(120); }
  }
  assert.ok(port, 'Chrome debe iniciar');
  const endpoint = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(5000) })).json();
  socket = new WebSocket(endpoint.webSocketDebuggerUrl, { perMessageDeflate: false });
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let messageId = 0;
  let sessionId;
  const calls = new Map();
  const errors = [];
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    const call = calls.get(msg.id);
    if (!call) return;
    calls.delete(msg.id);
    clearTimeout(call.timer);
    if (msg.error) call.reject(new Error(JSON.stringify(msg.error)));
    else call.resolve(msg.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++messageId;
    const timer = setTimeout(() => { calls.delete(id); reject(new Error(`Chrome no respondió a ${method}`)); }, 10000);
    calls.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  };
  const selector = (css) => `document.querySelector(${JSON.stringify(css)})`;
  const countOf = (css) => `document.querySelectorAll(${JSON.stringify(css)}).length`;
  const named = (tag, name) => `[...document.querySelectorAll(${JSON.stringify(tag)})].find(el => el.textContent.trim() === ${JSON.stringify(name)})`;
  const wait = async (expression) => {
    for (let i = 0; i < 430; i++) {
      if (await evaluate(expression).catch(() => false)) return;
      await delay(55);
    }
    throw new Error(`No se cumplió ${expression}\n${await evaluate('document.body.innerText.slice(-1600)')}\n${errors.join('\n')}`);
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }));
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.audioStarts = 0;
    window.finishedReveals = [];
    window.liveGoals = [];
    window.timeline = [];
    const start = AudioScheduledSourceNode.prototype.start;
    AudioScheduledSourceNode.prototype.start = function (...args) { window.audioStarts++; return start.apply(this, args); };
    addEventListener('DOMContentLoaded', () => {
      const captured = new WeakSet();
      new MutationObserver(() => {
        for (const node of document.querySelectorAll('.broadcast, .broadcast-clock, .broadcast-result, .broadcast-digit.is-scoring, .broadcast-complete')) {
          if (captured.has(node)) continue;
          captured.add(node);
          if (node.matches('.broadcast-digit')) window.liveGoals.push({
            score: [...document.querySelectorAll('.broadcast-digit')].map(el => Number(el.textContent)),
            minute: document.querySelector('.broadcast-clock').textContent,
            text: document.querySelector('.broadcast-call').textContent,
            animation: getComputedStyle(node).animationName,
          });
          else {
            if (node.matches('.broadcast-result')) window.finishedReveals.push(node.dataset.match);
            window.timeline.push({ kind: node.classList[0], time: performance.now(),
              animationOverlap: node.matches('.broadcast-clock') && [...document.querySelectorAll('.broadcast-result')].some(row => row.getAnimations().some(a => a.playState === 'running')) });
          }
        }
      }).observe(document.body, { childList:true, subtree:true });
    });
  ` });

  const viewports = process.env.CHROME_VIEWPORT === 'mobile' ? [true] : process.env.CHROME_VIEWPORT === 'desktop' ? [false] : [false, true];
  if(process.argv.includes('--phases')) {
    const {phaseScreens}=await import('./phaseScreens.mjs');
    await phaseScreens({base,send,evaluate,wait,viewports});assert.deepEqual(errors,[]);
  } else if(process.argv.includes('--sharing')) {
    const {sharingScreens}=await import('./sharingScreens.mjs');
    await sharingScreens({base,send,evaluate,wait,viewports});assert.deepEqual(errors,[]);
  } else if(process.argv.includes('--divisions')) {
    const {divisionScreens}=await import('./divisionScreens.mjs');
    await divisionScreens({base,send,evaluate,wait,viewports});assert.deepEqual(errors,[]);
  } else if(process.argv.includes('--unbeaten')) {
    const {unbeatenScreens}=await import('./unbeatenScreens.mjs');
    await unbeatenScreens({base,send,evaluate,wait,viewports});
    assert.deepEqual(errors,[]);
  } else if(process.argv.includes('--league-actions')) {
    const {leagueBatchScreens}=await import('./leagueBatchScreens.mjs');await leagueBatchScreens({base,send,evaluate,wait,viewports});assert.deepEqual(errors,[]);
  } else if(process.argv.includes('--press')) {
    const {pressScreens}=await import('./pressScreens.mjs');await pressScreens({base,send,evaluate,wait,viewports});assert.deepEqual(errors,[]);
  } else if (process.argv.includes('--players')) {
    const { playerScreens } = await import('./playerScreens.mjs');
    await send('Page.navigate',{url:pathToFileURL(join(root,'index.html')).href});
    await wait('!!document.querySelector(".app-home")');
    await playerScreens({base,send,evaluate,wait,viewports});
    assert.deepEqual(errors,[]);
  } else if (process.argv.includes('--coaches')) {
    const { testCoachScreens } = await import('./coachScreens.mjs');
    await testCoachScreens({base,send,evaluate,wait,viewports});
    assert.deepEqual(errors,[]);
  } else {
  for (const mobile of viewports) {
    const label = mobile ? 'móvil 390 × 844 con toques' : 'escritorio 1280 × 900 con clics';
    const click = async (expression) => {
      await wait(`!!(${expression})`);
      await delay(420);
      await evaluate(`(${expression}).scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})`);
      await delay(90);
      const { x, y, visible } = await evaluate(`(() => {
        const element = ${expression};
        const rect = element.getBoundingClientRect();
        const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
        return { x:x-visualViewport.offsetLeft, y:y-visualViewport.offsetTop,
          visible: element.contains(document.elementFromPoint(x,y)) };
      })()`);
      assert.ok(visible, `Control accesible en ${label}: ${expression}`);
      if (mobile) {
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      }
    };
    const button = (name) => click(named('button', name));
    const deskTab = name => click(named('.desk-tabs button',name));
    const selectValue = async (label,value) => evaluate(`(() => { const s=document.querySelector('select[aria-label="'+${JSON.stringify(label)}+'"]');s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change')); })()`);
    const changeMode = async value => {
      await click(selector('button[aria-label="Configuración"]'));
      await selectValue('Modo de estadísticas',value);
      await button('Listo');
    };
    const assertDate = async date => wait(`document.querySelector('.fixture-date.is-open button')?.id==='fixture-date-${date}'`);
    await send('Emulation.setDeviceMetricsOverride', { width: mobile ? 390 : 1280, height: mobile ? 844 : 900, deviceScaleFactor: 1, mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 1 });
    await send('Page.navigate', { url: `${base}/index.html` });
    await wait('window.__tuligazaBooted && !!document.querySelector(".app-home")');
    await evaluate('localStorage.setItem("tuligaza-settings-v1",JSON.stringify({motion:"full",sound:true,volume:60}))');
    await send('Page.reload');
    await wait('window.__tuligazaBooted && document.documentElement.dataset.motion === "full"');
    const { uid, teamId, derbyHome, derbyAway, seasonId, cupId, manyId, deletedId, compId } = await evaluate(`(async () => {
      const { Library } = await import('/src/storage/library.js');
      const { IdbBackend } = await import('/src/storage/idb.js');
      const { UniverseState, STORES, createUniverseMeta } = await import('/src/core/state.js');
      const { createTeam } = await import('/src/core/teams.js');
      const { createPerson } = await import('/src/core/people.js');
      const { createCompetition } = await import('/src/core/competitions.js');
      const { createSeason, startSeason } = await import('/src/core/seasons.js');
      const { seasonMatches } = await import('/src/core/compQueries.js');
      const { simulateMatch } = await import('/src/core/simulation.js');
      const backend = new IdbBackend();
      const lib = new Library(backend);
      const old = createUniverseMeta('Universo anterior');
      old.schemaVersion = 1;
      await new Promise((resolve,reject)=>{
        const req=indexedDB.open('tuligaza-u-'+old.id,1);
        req.onupgradeneeded=()=>{
          req.result.createObjectStore('meta',{keyPath:'key'}).put({key:'universe',...old});
          req.result.createObjectStore('teams',{keyPath:'id'}).put({id:'old-team',name:'Club anterior',rating:520});
        };
        req.onsuccess=()=>{req.result.close(); resolve();};
        req.onerror=()=>reject(req.error);
      });
      await backend.putLibraryEntry({id:old.id,name:old.name,createdAt:old.createdAt,updatedAt:old.createdAt,summary:{teams:1,players:0}});
      const { id: uid } = await lib.create('Prueba de transmisión');
      const session = await lib.open(uid);
      const result = await session.run(s => {
        const teamId = createTeam(s, {name:'Equipo comandos'}).id;
        const portrait=document.createElement('canvas');portrait.width=80;portrait.height=140;
        const image=portrait.toDataURL();
        const ids = Array.from({length:4}, (_, i) => {
          const {id} = createTeam(s,{name:'Equipo '+i});
          createPerson(s,{teamId:id,name:'Arquero '+i,role:'arquero',image});
          createPerson(s,{teamId:id,name:'Delantero '+i,role:'delantero',image});
          return id;
        });
        const comp = createCompetition(s,{name:'Liga de transmisión',kind:'league',config:{legs:2}});
        const season = startSeason(s,createSeason(s,comp.id,{participantIds:ids}).id);
        const [first, second] = seasonMatches(s,season.id);
        const data = Object.fromEntries(STORES.map(store => [store,[...s[store].values()]]));
        let chosen = null;
        for(let i=0; i<100 && !chosen; i++){
          const seed = 'broadcast-'+i;
          const clone = new UniverseState({...structuredClone(s.meta),seed},structuredClone(data));
          const a = simulateMatch(clone,first.id);
          const b = simulateMatch(clone,second.id);
          if([a,b].every(m => m.result.home + m.result.away > 0) && b.report.events.some(e=>e.type==='yellow')) chosen=seed;
        }
        if(!chosen) throw new Error('No se encontró un fixture con goles y tarjeta');
        s.meta.seed=chosen;
        s.touchMeta();
        const cup = createCompetition(s,{name:'Copa de transmisión',kind:'knockout',config:{format:'single'}});
        const cupSeason = startSeason(s,createSeason(s,cup.id,{participantIds:ids}).id);
        const many = ids.concat(Array.from({length:12},(_,i)=>{
          const {id}=createTeam(s,{name:'Club de la fecha '+i});
          createPerson(s,{teamId:id,name:'Arquero extra '+i,role:'arquero'});
          createPerson(s,{teamId:id,name:'Delantero extra '+i,role:'delantero'});
          return id;
        }));
        const longLeague=createCompetition(s,{name:'Liga de 16 equipos',kind:'league',config:{legs:1}});
        const longSeason=startSeason(s,createSeason(s,longLeague.id,{participantIds:many}).id);
        return {uid,teamId,derbyHome:first.homeId,derbyAway:first.awayId,seasonId:season.id,compId:comp.id,cupId:cupSeason.id,manyId:longSeason.id,deletedId:old.id};
      });
      await session.close();
      return result;
    })()`);
    await evaluate('location.hash='+JSON.stringify('#/u/'+uid+'/teams'));
    await wait(selector('.label-admin'));
    const admin=async()=>{await evaluate('document.querySelector(".label-admin").open=true');};
    const save=async()=>{await evaluate('document.querySelector(".modal form").requestSubmit()');await wait('!document.querySelector(".modal")');};
    for(const name of ['Primera','Histórico']){
      await admin();await button('Crear etiqueta');
      await evaluate('document.querySelector(".modal input:not([type=color])").value='+JSON.stringify(name));
      await save();
    }
    await evaluate('document.querySelector(".organized-team .club-actions button").click()');
    await wait(selector('.club-actions [aria-pressed=true]'));
    await evaluate('document.querySelector(".organized-team .club-actions button:nth-child(2)").click()');
    await wait(selector('.modal fieldset'));
    await evaluate('[...document.querySelectorAll(".modal fieldset input")].forEach(b=>b.checked=true)');
    await save();
    await send('Page.reload');await wait(selector('.club-actions [aria-pressed=true]'));
    await admin();await evaluate('document.querySelector(".label-admin .actions button").click()');
    await wait(selector('.modal input[type=color]'));
    await evaluate('document.querySelector(".modal input:not([type=color])").value="División";document.querySelector(".modal input[type=color]").value="#112233"');
    await save();await wait(selector('.club-actions .club-label'));
    for(const name of ['★ Favoritos','División','Histórico']) await button(name);
    await wait('document.querySelectorAll(".organized-team").length===1');
    await evaluate('const q=document.querySelector("input[type=search]");q.value="sin coincidencia xyz";q.dispatchEvent(new Event("input"))');
    await wait('document.querySelectorAll(".organized-team").length===0');await button('Quitar filtros');
    await admin();await evaluate('document.querySelector(".label-admin .actions button:last-child").click()');
    await wait(selector('.modal'));await evaluate('[...document.querySelectorAll(".modal button")].find(b=>b.textContent.trim()==="Eliminar").click()');
    await wait('document.querySelectorAll(".label-admin .actions").length===1 && document.querySelectorAll(".organized-team").length===17');
    await evaluate('document.querySelector(".club-actions [aria-pressed=true]").click()');
    await wait('!document.querySelector(".club-actions [aria-pressed=true]")');
    const archiveCheck=await evaluate(`(async()=>{
      const {IdbBackend}=await import('/src/storage/idb.js');
      const {UniverseState}=await import('/src/core/state.js');
      const {simulateMatchday}=await import('/src/core/simulation.js');
      const {statisticsPanel}=await import('/src/ui/views/statistics.js');
      const {h}=await import('/src/ui/dom.js');
      const raw=await new IdbBackend().loadUniverse('${uid}');
      const clone=new UniverseState(raw.meta,raw);
      const season=clone.seasons.get('${seasonId}'), cup=clone.seasons.get('${cupId}');
      for (const s of [season,cup]) for(let n=0;n<20 && s.status!=='finished';n++) simulateMatchday(clone,s.id);
      const comp=clone.competitions.get(season.competitionId);
      const panel=(...args)=>h('div',null,statisticsPanel(clone,...args));
      const count=node=>node.querySelectorAll('.honor-roll details li').length;
      const one=panel(comp,season), league=panel(comp), all=panel();
      for(const view of [league,all]) [...view.querySelectorAll('.desk-tabs button')].find(b=>b.textContent==='Palmarés').click();
      const roll=league.querySelector('.honor-roll details');
      roll.querySelector('summary').click();

      return [count(all),count(league),count(one),roll.open,[...one.querySelectorAll('.desk-tabs button')].some(b=>b.textContent==='Palmarés')];
    })()`);
    assert.deepEqual(archiveCheck,[2,1,0,true,false]);

    console.log('OK · '+label+' · favoritos, etiquetas y tres alcances del palmarés');
    if(process.argv.includes('--organizacion')) continue;
    const route = `#/u/${uid}/season/${seasonId}/fixture`;
    await evaluate(`location.hash=${JSON.stringify(`#/u/${uid}/team/${derbyHome}/derbies`)}`);
    await wait(selector('.derby-hub select'));
    await selectValue('Clásico principal',derbyAway);
    await button('Guardar clásico');
    await wait(selector('.duel'));
    await click(selector('.duel summary'));
    await wait(selector('.duel .empty'));
    await send('Page.reload');
    await wait(selector('.duel'));
    await button('Editar equipo');
    const pasteURL=(url)=>evaluate(`(()=>{const input=document.querySelector('input[aria-label="URL de imagen"]');input.value=${JSON.stringify(url)};input.dispatchEvent(new Event('input'));})()`);
    await pasteURL(base+'/portrait.svg');
    await wait('document.querySelector(".picker-preview img")?.src.endsWith("/portrait.svg")');
    await pasteURL(base+'/index.html');
    await wait('document.querySelector(".picker .field-hint-error:not([hidden])")');
    await button('Guardar cambios');
    await wait('!document.querySelector(".modal") && document.querySelector(".crest img")?.src.endsWith("/portrait.svg")');
    await send('Network.enable');
    await send('Network.setBlockedURLs',{urls:['*portrait.svg']});
    await send('Page.reload');
    await wait('document.querySelector(".hero-club .crest img")?.src.startsWith("data:image/svg+xml")');
    await send('Network.setBlockedURLs',{urls:[]});
    await send('Page.reload');
    await wait('document.querySelector(".hero-club .crest img")?.src.endsWith("/portrait.svg")');
    const statsRoute = `#/u/${uid}/season/${seasonId}/stats`;
    await evaluate(`location.hash=${JSON.stringify(`#/u/${uid}/season/${manyId}/fixture`)}`);
    await wait('document.querySelectorAll(".matches > .match").length === 8');
    assert.equal(await evaluate(`(() => {
      const rows=[...document.querySelectorAll('.matches > .match')].map(row=>row.getBoundingClientRect());
      return rows.every((row,i)=>i===0 || (row.y>=rows[i-1].bottom && Math.abs(row.x-rows[0].x)<1));
    })()`), true);
    await evaluate(`location.hash=${JSON.stringify(`#/u/${uid}/season/${manyId}/stats`)}`);
    await wait(selector('.desk-marquee'));
    assert.ok(await evaluate('document.querySelector(".desk-page .empty")'));
    await changeMode('compact');
    await send('Page.reload');
    await wait(selector('.desk-compact'));
    await changeMode('dynamic');
    await send('Page.reload');
    await wait(selector('.desk-marquee'));
    await deskTab('Equipos');
    await wait('document.querySelectorAll(".points-team-options input").length === 16');
    assert.equal(await evaluate('document.querySelectorAll(".points-mark").length'), 0);
    await evaluate(`location.hash=${JSON.stringify(`#/u/${uid}/season/${manyId}/fixture`)}`);
    await wait('document.querySelector(".fixture-date-heading")');
    await click(selector('.nav-transfers > summary'));
    await wait('document.querySelector(".nav-transfers").open');
    await click(selector('.fixture-date-heading'));
    await wait('!document.querySelector(".nav-transfers").open');
    await click(selector('.nav-transfers > summary'));
    await click(named('.nav-transfers-options a', 'Agentes libres'));
    await wait('document.querySelector("main h1")?.textContent.startsWith("Agentes libres") && !document.querySelector(".nav-transfers").open');
    await click(selector('.nav-transfers > summary'));
    await click(named('.nav-transfers-options a', 'Transferencias'));
    await wait('document.querySelector("main h1")?.textContent === "Transferencias" && !document.querySelector(".nav-transfers").open');
    await evaluate(`location.hash=${JSON.stringify(`#/u/${uid}/team/${teamId}/members`)}`);
    await button('Agregar varios integrantes');
    const commands = ['a', 'del', 'm', 'd', 'p', 'vp', 'dt', 'adt', 'ct', 'at', 'ag', 'o'];
    const lines = [...commands.map((command) => `/${command} Nombre ${command}`), '/malo Error', '/dt Segundo DT'];
    await evaluate(`document.querySelector('.modal textarea').value=${JSON.stringify(lines.join('\n'))}`);
    await button('Agregar integrantes');
    await wait('document.querySelectorAll(".member-card").length === 12 && document.querySelectorAll(".bulk-errors li").length === 2');
    assert.equal(await evaluate('document.querySelector(".modal textarea").value'), '/malo Error\n/dt Segundo DT');
    await evaluate('document.querySelector(".modal textarea").value="/d Corregido"');
    await button('Agregar integrantes');
    await wait('!document.querySelector(".modal") && document.querySelectorAll(".member-card").length === 13');

    await evaluate(`location.hash=${JSON.stringify(route)}`);
    await wait('document.querySelector(".fixture-date.is-current #fixture-date-1")');
    assert.equal(await evaluate('document.querySelectorAll(".fixture-dates > li").length'), 6);
    assert.ok(await evaluate('document.querySelector(".match .derby-badge.principal")'));
    const audioBefore = await evaluate('audioStarts');
    await click(selector('.match button'));
    await wait('document.querySelector(".broadcast-clock")');
    await wait('window.liveGoals.length >= 1');
    await wait('document.querySelectorAll(".match.is-done").length === 1');
    const goalsOutside = await evaluate('window.liveGoals');
    assert.ok(goalsOutside.every((g) => g.animation === 'stadium-score' && /Gol/.test(g.text)));
    await assertDate(1);
    assert.ok(await evaluate('audioStarts') > audioBefore + 3);

    await click(named('a', 'Abrir partido'));
    await button('Simular partido');
    await wait('document.querySelector(".broadcast-progress").value > 0');
    if (process.env.CHROME_QA_SCREENSHOT) {
      await evaluate('document.querySelector(".broadcast").scrollIntoView({block:"center",behavior:"instant"})');
      const frame = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(tmpdir(), `tuligaza-live-${mobile ? 'mobile' : 'desktop'}.png`), Buffer.from(frame.data, 'base64'));
    }
    await wait(`[...document.querySelectorAll('.broadcast-call, .broadcast-feed li')].some(el => el.textContent.includes('Amarilla'))`);
    await wait('document.querySelector(".player-match-stats")');
    const goalsInside = (await evaluate('window.liveGoals')).slice(goalsOutside.length);
    const matchScore = await evaluate('[...document.querySelectorAll(".detail-score .hero-digit")].map(el => Number(el.textContent))');
    assert.ok(goalsInside.length > 0);
    assert.deepEqual(goalsInside.at(-1).score, matchScore);
    assert.ok(goalsInside.every((g) => g.text.startsWith(g.minute.replace(/^0/, '')) && /· Nombre|· Delantero|· Arquero/.test(g.text)));
    await click(named('a', '‹ Volver al fixture'));
    await wait('document.querySelectorAll(".match.is-done").length === 2');
    await assertDate(1);
    await click(named('a[role=tab]', 'Estadísticas'));
    await wait(selector('.desk-podium'));
    if (process.env.CHROME_QA_SCREENSHOT) {
      await evaluate('document.querySelector(".sports-desk").scrollIntoView({block:"start",behavior:"instant"})');
      const frame = await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(tmpdir(),`tuligaza-stats-${mobile?'mobile':'desktop'}.png`),Buffer.from(frame.data,'base64'));
    }
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".desk-tabs button")].map(b=>b.textContent)'),['Resumen','Jugadores','Equipos']);
    assert.equal(await evaluate(countOf('.honor-roll')),0);
    assert.equal(await evaluate(countOf('.desk-stack .desk-ranking')),7);
    const photoOK=async()=>{
      await wait(`document.querySelector('.desk-list .avatar img') && [...document.querySelectorAll('.desk-list .avatar img')].every(i=>i.complete)`);
      const sizes=await evaluate(`[...document.querySelectorAll('.desk-list .avatar img')].map(img=>{
        const css=getComputedStyle(img);
        return [img.naturalWidth,img.naturalHeight,parseFloat(css.width),parseFloat(css.height),css.objectFit];
      })`);
      assert.ok(sizes.every(([w,h,width,height,fit])=>h>w && width>=48 && width===height && fit==='cover'),JSON.stringify(sizes));
    };
    await photoOK();
    const block='.desk-stack .desk-ranking:first-child';
    await click(selector(block+' button'));
    assert.ok(await evaluate(countOf(block+' li'))>3);
    assert.equal(await evaluate(countOf('.desk-stack .desk-ranking:nth-child(2) li')),3);
    await click(selector(block+' button'));
    assert.equal(await evaluate(countOf(block+' li')),3);
    await deskTab('Jugadores');
    await photoOK();
    await wait(selector('.stats-record'));
    await deskTab('Equipos');
    await selectValue('Gráfico','position');
    await wait(selector('.points-mark'));
    await selectValue('Gráfico','goals');
    await wait(selector('.points-mark'));
    await selectValue('Gráfico','points');
    await wait(selector('.points-mark[data-date="1"]'));
    await click(selector('.points-picker summary'));
    await click(selector('.points-team-options label:nth-child(2) input'));
    assert.equal(await evaluate('document.querySelectorAll(".points-legend li").length'), 2);
    const colors = await evaluate('[...document.querySelectorAll(".points-legend i")].map(node=>getComputedStyle(node).backgroundColor)');
    assert.equal(new Set(colors).size, 2);
    await click(selector('.points-mark[data-date="1"]'));
    await wait('document.querySelector(".points-tooltip").textContent.includes("Fecha 1")');
    assert.equal(await evaluate(countOf('.points-mark:not([data-date="1"])')), 0);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1'), true);
    await click(named('a[role=tab]', 'Fixture'));
    await click(selector('#fixture-date-2'));
    await assertDate(2);
    await evaluate('window.finishedReveals.length=0; window.timeline.length=0');
    await button('Simular fecha');
    await wait('document.querySelectorAll(".broadcast-result").length === 1');
    assert.equal(await evaluate('document.querySelector(".fixture-actions button").disabled'), true);
    await wait('document.querySelector(".broadcast-complete button")');
    assert.equal(new Set(await evaluate('window.finishedReveals')).size, 2);
    const timeline = await evaluate('window.timeline');
    const time = (kind) => timeline.filter((entry) => entry.kind === kind).map((entry) => entry.time);
    const [first, second] = time('broadcast-clock');
    const [revealedFirst, revealedLast] = time('broadcast-result');
    assert.ok(first - time('broadcast')[0] >= 490);
    assert.ok(second - revealedFirst >= 1780 && second - revealedFirst < 2400);
    assert.ok(time('broadcast-complete')[0] - revealedLast >= 1280);
    assert.ok(timeline.every((entry) => !entry.animationOverlap));
    await delay(550);
    assert.ok(await evaluate('document.querySelector(".broadcast-complete button") && document.querySelectorAll(".broadcast-result").length === 2'));
    await button('Continuar');
    await wait('!document.querySelector(".broadcast") && document.querySelectorAll(".match.is-done").length === 2');
    await assertDate(2);
    assert.equal(await evaluate('document.querySelector(".fixture-date.is-current button").id'), 'fixture-date-3');
    await click(named('a[role=tab]', 'Estadísticas'));
    await deskTab('Equipos');
    await wait(selector('.points-mark[data-date="2"]'));
    assert.equal(await evaluate('document.querySelectorAll(".points-legend li").length'), 2);
    assert.equal(await evaluate(countOf('.points-mark[data-date="3"]')), 0);
    await deskTab('Equipos');
    await click(selector('.desk-ranking .desk-name a'));
    await wait(selector('.desk-balance'));
    for (const tab of ['Temporadas','Palmarés','Récords','Jugadores históricos','Evolución']) {
      await deskTab(tab);
      if (tab==='Temporadas') {
        await click(selector('.desk-timeline summary'));
        await wait(selector('.desk-timeline details[open] .desk-facts'));
      }
      if (tab==='Jugadores históricos') {
        await photoOK();
        assert.equal(await evaluate(countOf('.desk-ranking')),5);
        await wait(selector('.desk-list li'));
      }
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));
    }
    await wait(selector('.points-mark'));
    await evaluate(`location.hash=${JSON.stringify(statsRoute)}`);
    await wait(selector('.desk-marquee'));
    await deskTab('Jugadores');
    await click(selector('.desk-name a'));
    await wait(selector('.desk-tabs[aria-label="Carrera del jugador"]'));
    await deskTab('Clubes');
    await wait(selector('.desk-facts'));
    await evaluate(`location.hash=${JSON.stringify(statsRoute)}`);
    await wait(selector('.desk-marquee'));
    await changeMode('compact');
    await deskTab('Jugadores');
    await click(selector('.statistics-data summary'));
    await wait('document.querySelector(".statistics-data button[data-sort=xg]")');
    await click(selector('.statistics-data tbody th a'));
    await wait('location.hash.endsWith("/history") && document.querySelector(".career-honors")');
    assert.ok(await evaluate('document.querySelector("main").textContent.includes("Nota media reciente")'));
    await evaluate(`location.hash=${JSON.stringify(`#/u/${uid}/comp/${compId}/stats`)}`);
    await wait(selector(".statistics-season select"));
    await deskTab("Palmarés");
    await deskTab('Equipos');
    await wait(selector('.stats-record a[href*="/match/"]'));
    await click(selector('.nav a[href$="/stats"]'));
    await wait('document.querySelector("main h1")?.textContent === "Estadísticas del universo"');
    await deskTab('Palmarés');
    await wait(selector('.honor-roll'));
    await evaluate(`location.hash=${JSON.stringify(route)}`);
    await wait('document.querySelector(".fixture-date.is-open #fixture-date-2")');

    const saved = `(async()=> {
      const {IdbBackend}=await import('/src/storage/idb.js');
      const raw=await new IdbBackend().loadUniverse(${JSON.stringify(uid)});
      return {played:raw.matches.filter(m=>m.result).map(m=>[m.id,m.result,m.report.seq]),
        teamElo:raw.teams.map(t=>[t.id,t.elo]), playerElo:raw.persons.filter(p=>p.elo!==null).map(p=>[p.id,p.elo])};
    })()`;
    const beforeReload = await evaluate(saved);
    assert.equal(beforeReload.played.length, 4);
    assert.ok(beforeReload.teamElo.some(([, elo]) => elo !== 500));
    assert.ok(beforeReload.playerElo.some(([, elo]) => elo !== 500));
    await send('Page.reload');
    await wait('document.querySelectorAll(".match.is-done").length === 2');
    await assertDate(2);
    assert.deepEqual(await evaluate(saved), beforeReload);
    await evaluate(`location.hash=${JSON.stringify(statsRoute)}`);
    await deskTab('Equipos');
    await wait(selector('.points-mark[data-date="2"]'));
    await evaluate(`location.hash=${JSON.stringify(route)}`);
    await wait('document.querySelector(".fixture-date.is-open #fixture-date-2")');

    await click(selector('#fixture-date-3'));
    await button('Simular fecha');
    await wait('!!document.querySelector(".broadcast-clock")');
    await button('Ver todos los resultados');
    await wait('document.querySelector(".broadcast-complete button")');
    await button('Continuar');
    await wait('!document.querySelector(".broadcast") && document.querySelectorAll(".match.is-done").length === 2');
    await assertDate(3);
    assert.equal((await evaluate(saved)).played.length, 6);

    await evaluate(`localStorage.setItem('tuligaza-settings-v1',JSON.stringify({motion:${JSON.stringify(mobile ? 'reduced' : 'off')},sound:false}))`);
    await send('Page.reload');
    await wait('!!document.querySelector("#fixture-date-4")');
    await click(selector('#fixture-date-4'));
    await button('Simular fecha');
    if (mobile) {
      await wait('document.querySelector(".broadcast-clock")');
      assert.equal(await evaluate('getComputedStyle(document.querySelector(".broadcast")).animationName'), 'none');
    }
    await wait('document.querySelector(".broadcast-complete button")');
    await button('Continuar');
    await wait('!document.querySelector(".broadcast") && document.querySelectorAll(".match.is-done").length === 2');
    assert.equal(await evaluate('audioStarts'), 0);
    await assertDate(4);
    if (mobile) {
      await click(selector('#fixture-date-5'));
      await button('Simular fecha');
      await wait('!!document.querySelector(".broadcast-clock")');
      const committed = await evaluate(saved);
      assert.equal(committed.played.length, 10);
      await send('Page.reload');
      await wait('!document.querySelector(".broadcast") && document.querySelectorAll(".match.is-done").length === 2');
      await assertDate(5);
      assert.deepEqual(await evaluate(saved), committed);
    }
    await evaluate(`location.hash=${JSON.stringify(`#/u/${uid}/season/${cupId}/bracket`)}`);
    await click(selector('.bracket button'));
    await wait(String.raw`[...document.querySelectorAll('.bracket .match-controls a')].some(link => /Partido · \d+–\d+/.test(link.textContent))`);
    assert.equal(await evaluate('location.hash.endsWith("/bracket")'), true);

    await evaluate(`location.hash=${JSON.stringify(`#/u/${deletedId}/teams`)}`);
    await wait('document.querySelector(".universe-name")?.textContent === "Universo anterior"');
    await evaluate('location.hash="#/"');
    await wait('document.querySelector(".app-home")');
    const oldCard = `[...document.querySelectorAll('.universe-card')].find(card => card.querySelector('a[href*="/${deletedId}/"]'))`;
    const cardDelete = `${oldCard}?.querySelector('.btn-danger-outline')`;
    // Dos valores controlados para comprobar la regeneración al reabrir.
    await evaluate('window.originalRandom=Math.random; Math.random=()=>0.25');
    await click(cardDelete);
    const code = () => evaluate('document.querySelector(".universe-delete-code").textContent');
    assert.equal(await code(), '325');
    await evaluate('document.querySelector(".modal input").value="324"');
    await button('Eliminar universo');
    await wait('document.querySelector(".form-error:not([hidden])")?.textContent.includes("no coincide")');
    assert.ok(await evaluate(`(async()=> (await indexedDB.databases()).some(db=> db.name==='tuligaza-u-${deletedId}'))()`));
    assert.ok(await evaluate(`!!(${oldCard})`));
    await button('Cancelar');
    await evaluate('Math.random=()=>0.75');
    await click(cardDelete);
    assert.equal(await code(), '775');
    const survivor = await evaluate(saved);
    // El backend actualizado cierra una conexión ociosa. Una pestaña vieja puede exigir cierre manual.
    await evaluate(`(async()=>{
      const {IdbBackend}=await import('/src/storage/idb.js');
      window.idleBackend=new IdbBackend();
      await idleBackend.loadUniverse('${deletedId}');
      await new Promise((resolve, reject) => {
        const req=indexedDB.open('tuligaza-u-${deletedId}');
        req.onsuccess=()=>{ window.oldConnection=req.result; resolve(); };
        req.onerror=()=>reject(req.error);
      });
    })()`);
    await evaluate('Math.random=window.originalRandom; document.querySelector(".modal input").value="775"');
    await button('Eliminar universo');
    await wait('document.querySelector(".modal [role=status]:not([hidden])")?.textContent.includes("Esperando")');
    await evaluate('oldConnection.close()');
    await wait(`!(${oldCard}) && !document.querySelector('.modal')`);
    const checkDeletion = `(async()=>{
      const dbs=await indexedDB.databases();
      const {Library}=await import('/src/storage/library.js');
      const {IdbBackend}=await import('/src/storage/idb.js');
      const backend=new IdbBackend();
      const entries=await new Library(backend).list();
      const deleted=await backend.loadUniverse('${deletedId}');
      const staleWrite=await backend.saveUniverse('${deletedId}',{meta:{id:'${deletedId}'},put:{},del:{}}).catch(()=>false);
      return !deleted && !entries.some(e=>e.id==='${deletedId}') && entries.some(e=>e.id==='${uid}')
        && staleWrite===false
        && !dbs.some(db=>db.name==='tuligaza-u-${deletedId}') && dbs.some(db=>db.name==='tuligaza-u-${uid}')
        && !(await indexedDB.databases()).some(db=>db.name==='tuligaza-u-${deletedId}');
    })()`;
    assert.equal(await evaluate(checkDeletion), true);
    await send('Page.reload');
    await wait('window.__tuligazaBooted && document.querySelector(".app-home")');
    assert.equal(await evaluate(checkDeletion), true);
    assert.deepEqual(await evaluate(saved), survivor);
    assert.deepEqual(errors, []);
    console.log(`OK · ${label} · fixture, transmisión, borrado legado, perfiles, rankings, récords y gráfico comparativo actualizado sin fechas inventadas`);
  }
  const standalone = pathToFileURL(join(root, 'index.html')).href;
  await send('Page.navigate', { url: standalone });
  await wait('window.__tuligazaBooted && location.protocol === "file:" && document.querySelector(".app-home")');
  await evaluate(`(() => {
    document.querySelector('input[aria-label="Nombre del nuevo universo"]').value='Partida desde el archivo';
    document.querySelector('form.newgame').requestSubmit();
  })()`);
  await wait('document.querySelector(".universe-name")?.textContent === "Partida desde el archivo"');
  const localRoute = await evaluate('location.href');
  await send('Page.navigate', { url: 'about:blank' });
  await wait('location.href === "about:blank"');
  await send('Page.navigate', { url: localRoute });
  await wait('document.querySelector(".universe-name")?.textContent === "Partida desde el archivo"');
  await evaluate('location.hash = location.hash.slice(0, -6) + "/stats"');
  await wait('document.querySelector("main h1")?.textContent === "Estadísticas del universo"');
  assert.deepEqual(errors, []);
  console.log('OK · HTML autónomo file: · creación, cierre, reapertura y acceso a estadísticas');
  }
} finally {
  socket?.close();
  chrome.kill();
  host.closeAllConnections();
  host.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 4 }).catch(() => {});
}
