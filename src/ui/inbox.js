import { h } from './dom.js';
import { icon } from './icons.js';
import { pendingEvents,eventsEnabled } from '../core/universeEvents.js';

// Buzón del vestuario: el ícono de la barra superior con la cantidad de decisiones pendientes.
export function inboxButton(session){
  const state=session.state;
  // Sin eventos posibles (apagados o solo clubes de un jugador) no hay buzón, salvo que quede algo pendiente.
  const possible=eventsEnabled(state)&&[...state.teams.values()].some(t=>!t.archived&&!t.soloPlayerId);
  if(!possible&&!pendingEvents(state).length)return null;
  const el=h('a',{href:'#/u/'+session.id+'/events',class:'icon-btn icon-btn-hud inbox-btn'},icon('inbox',22),h('span',{class:'inbox-count'}));
  paintInboxButton(el,state);
  return el;
}
function paintInboxButton(el,state){
  const n=pendingEvents(state).length;
  const label=n?n+(n===1?' decisión pendiente en el vestuario':' decisiones pendientes en el vestuario'):'Vestuario: no hay decisiones pendientes';
  el.title=label;el.setAttribute('aria-label',label);
  el.classList.toggle('has-pending',n>0);
  el.querySelector('.inbox-count').textContent=n?String(n):'';
}
export function paintInbox(state){
  for(const el of document.querySelectorAll('.inbox-btn'))paintInboxButton(el,state);
}

