import { h,openModal,toast } from './dom.js';
import { eventsEnabled,autoEvents } from '../core/universeEvents.js';
import { paintInbox } from './inbox.js';
import { app } from './app-context.js';
import { universeShell } from './shell.js';
import { crest,avatar } from './components.js';
import { resolveEvent } from '../core/universeEvents.js';
import { matchDeservesAlert } from '../core/matchAlerts.js';

const date=item=>new Date(item.date).toLocaleDateString('es-AR',{day:'numeric',month:'short',year:'numeric'});
const isPhone=()=>window.matchMedia?.('(max-width: 720px)').matches;
const currentDesk=()=>/\/(events|news)$/.test(location.hash);
const bulletinHolds=new WeakMap();
const bulletinPumps=new WeakMap();
export function suspendBulletins(session){
  bulletinHolds.set(session,(bulletinHolds.get(session)??0)+1);
  let resumed=false;
  return ()=>{if(resumed)return;resumed=true;const count=Math.max(0,(bulletinHolds.get(session)??1)-1);if(count)bulletinHolds.set(session,count);else bulletinHolds.delete(session);for(const pump of bulletinPumps.get(session)??[])pump();};
}
function decisions(session,event,after){
  const buttons=h('div',{class:'press-choices'});
  event.choices.forEach((choice,index)=>buttons.append(h('button',{type:'button',class:'btn btn-small',onclick:async()=>{
    if(app.session!==session || buttons.dataset.busy)return;
    buttons.dataset.busy='1';
    try{
      const result=await session.run(state=>resolveEvent(state,event.key,index));
      if(app.session!==session)return;
      if(result)after(result);
      if(currentDesk())await app.refresh();
    }catch(error){toast(error.message,'error');}
    finally{delete buttons.dataset.busy;}
  }},h('span',{class:'press-choice-label'},choice.label),choice.hint?h('small',{class:'press-choice-hint'},choice.hint):null)));
  return buttons;
}
function illustration(state,item,size){
  const person=state.persons.get(item.personId),club=state.teams.get(item.teamId);
  return person?avatar(state,person,size):club?crest(state,club,size):null;
}
function openArticle(state,item){
  openModal({title:item.title,wide:true,content:h('article',{class:'press-story'},
    h('header',null,'LA TRIBUNA',h('small',null,date(item))),illustration(state,item,'lg'),
    h('strong',null,item.category),h('p',null,item.body))});
}

export function watchBulletins(session){
  const state=session.state,desk=state.meta.newsroom;
  let lastArticle=desk?.articles.at(-1)?.key;
  const rail=h('div',{class:'bulletin-rail','aria-label':'Avisos del universo'});
  const waiting=[],live=new Map(),alerted=new Set();
  document.body.append(rail);
  function dismiss(el){
    clearTimeout(live.get(el));live.delete(el);el.remove();pump();
  }
  // Solo noticias: las decisiones del vestuario esperan en el buzón y nunca tapan la pantalla.
  function pump(){
    if(bulletinHolds.get(session))return;
    // En el celular no hay avisos flotantes: tapaban la pantalla. Todo sigue en Noticias.
    if(isPhone()){waiting.length=0;return;}
    while(waiting.length && live.size<2){
      const {item}=waiting.shift();
      const el=h('aside',{class:'bulletin news-alert','aria-label':'Nueva noticia'});
      el.append(h('header',null,h('small',null,'LA TRIBUNA · '+item.category),
        h('button',{type:'button','aria-label':'Descartar aviso',onclick:()=>dismiss(el)},'×')),
        h('strong',null,item.title),h('p',null,item.body.split('. ')[0]),
        h('button',{class:'read-story',onclick:()=>openArticle(state,item)},'Leer noticia'));
      let start;
      el.addEventListener('pointerdown',e=>{if(e.pointerType==='touch')start=[e.clientX,e.clientY];});
      el.addEventListener('pointercancel',()=>{start=null;});
      el.addEventListener('pointerup',e=>{
        if(start&&Math.abs(e.clientX-start[0])>42&&Math.abs(e.clientY-start[1])<45){dismiss(el);}
        start=null;
      });
      el.dataset.key=item.key??'';
      rail.append(el);
      live.set(el,setTimeout(()=>dismiss(el),5000));
    }
    rail.dataset.more=String(Math.max(0,waiting.length+live.size-1));
  }
  if(!bulletinPumps.has(session))bulletinPumps.set(session,new Set());bulletinPumps.get(session).add(pump);
  const off=session.onStatus(status=>{
    if(status!=='saved')return;
    const latest=state.meta.newsroom;if(!latest)return;
    paintInbox(state);
    // Las noticias de partidos quedan en Noticias, pero solo avisan los de 8 o más y los clásicos.
    // Las noticias tienen tope (las viejas se borran): las nuevas son las que vienen después de la última vista.
    const seen=lastArticle===undefined?-1:latest.articles.findIndex(a=>a.key===lastArticle);
    const fresh=lastArticle!==undefined&&seen<0?[]:latest.articles.slice(seen+1);
    for(const item of fresh){
      if(item.quiet || (item.matchId && !matchDeservesAlert(state,state.matches.get(item.matchId)))) continue;
      if(item.matchId){ if(alerted.has(item.matchId)) continue; alerted.add(item.matchId); } // un solo aviso por partido
      waiting.push({kind:'news',item});
    }
    lastArticle=latest.articles.at(-1)?.key;pump();
  });
  return ()=>{off();bulletinPumps.get(session)?.delete(pump);for(const timer of live.values())clearTimeout(timer);waiting.length=0;rail.remove();};
}
function eventCard(session,item,expanded=false){
  const state=session.state,club=state.teams.get(item.teamId);
  const outcome=item.outcome;
  const open=()=>openModal({title:item.title,content:eventCard(session,item,true)});
  const answerVisible=()=>{if(expanded)card.replaceWith(eventCard(session,item,true));};
  const heading=expanded?h('h2',null,item.title):h('h2',null,h('button',{type:'button',class:'event-title',onclick:open},item.title));
  const card=h('article',{class:'event-cut '+(item.answer?'resolved':'pending')},
    h('header',null,h('small',null,item.answer?'ARCHIVO':'DECISIÓN PENDIENTE'),h('time',null,date(item))),
    h('div',{class:'event-byline'},illustration(state,item,'md'),h('div',null,h('small',null,club?.name),heading)),
    h('p',null,item.body),item.answer?h('section',{class:'event-outcome'},
      h('small',null,'DECISIÓN'),h('strong',null,outcome?.choice??item.answer),
      outcome?.how?h('p',{class:'event-how'},outcome.how==='auto'?'🎲 Lo eligió el juego (eventos automáticos).':'⏳ Nadie contestó en 3 fechas: el club eligió la opción prudente.'):null,
      h('h3',null,outcome?.applied===false?'Acción sin completar':'Consecuencias'),
      h('ul',null,(outcome?.changes??[item.answer.startsWith('Sin efecto.')?item.answer:'Este evento anterior conserva la respuesta original. El detalle de sus efectos no quedó registrado.']).map(line=>h('li',null,line))))
      :decisions(session,item,answerVisible));
  return card;
}
function vestuarioLine(state,n){
  const pending=n===1?'1 decisión pendiente':n+' decisiones pendientes';
  if(!eventsEnabled(state))return pending+' · los eventos están apagados en Configuración';
  return pending+' · '+(autoEvents(state)?'el juego elige solo (eventos automáticos)':'si no contestás en 3 fechas, el club elige la opción prudente');
}
export function pressDesk(page){
  const session=app.session,state=session.state,desk=state.meta.newsroom;
  const news=page==='news',rows=(news?desk?.articles:desk?.events)??[];
  const ordered=rows.slice().reverse();
  const hero=h('header',{class:'press-mast '+(news?'newspaper':'')},h('small',null,state.meta.name),
    h('h1',null,news?'La Tribuna':'Vestuario'),h('p',null,news?'Noticias del universo':vestuarioLine(state,ordered.filter(e=>!e.answer).length)));
  function paper(item,lead=false){
    return h('button',{class:'paper-cut'+(lead?' lead-story':''),onclick:()=>openArticle(state,item)},
      h('header',null,h('strong',null,item.category),h('time',null,date(item))),illustration(state,item,lead?'lg':'md'),
      h('h2',null,item.title),h('p',null,item.body.split('. ')[0]),h('footer',null,state.teams.get(item.teamId)?.name,' · Leer crónica'));
  }
  function collection(items,render){
    let cursor=0;
    const grid=h('div',{class:'press-grid'});
    const more=h('button',{class:'btn',type:'button',onclick:append},'Ver más');
    function append(){
      for(const item of items.slice(cursor,cursor+18))grid.append(render(item));
      cursor+=18;more.hidden=cursor>=items.length;
    }
    append();return h('section',{class:'press-collection'},grid,more);
  }
  const sections=[hero];
  if(news&&ordered.length){
    const featured=ordered.slice(0,6).find(a=>a.category==='Campeones')??ordered[0];
    sections.push(paper(featured,true),collection(ordered.filter(a=>a!==featured),a=>paper(a)));
  }else if(!news){
    for(const resolved of [false,true]){
      const group=ordered.filter(e=>!!e.answer===resolved);
      if(group.length)sections.push(h('h2',{class:'press-section'},resolved?'Archivo de decisiones':'Por resolver'),collection(group,e=>eventCard(session,e)));
    }
  }
  if(!rows.length)sections.push(h('p',{class:'panel'},news?'Las primeras portadas aparecerán al producirse noticias.':'Cada tanto, un jugador te va a plantear algo. Las decisiones aparecen acá a medida que se juegan las fechas.'));
  return universeShell({active:page,content:sections});
}
