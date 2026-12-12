import { mediaBadge } from './components.js';
import { h, replace } from './dom.js';
import { avatar, crest, emptyState } from './components.js';
import { icon } from './icons.js';
import { statNumber, statsEntityLink } from './statsParts.js';

export const blank = (title, hint = 'Los datos aparecerán al disputarse los partidos correspondientes.') => emptyState(title,hint,null,'pitch');

export function categories(label, sections) {
  const body = h('div', { class:'desk-body' });
  const nav = h('nav', { class:'desk-tabs', 'aria-label':label });
  const buttons = sections.map(([name, art, render],i) => h('button', {type:'button',onclick:()=>open(i)},icon(art,17),name));
  function open(i) {
    buttons.forEach((b,n)=>b.setAttribute('aria-pressed',String(i===n)));
    replace(body,h('div',{class:'desk-page'},sections[i][2]()));
  }
  nav.append(...buttons);
  open(0);
  return h('section',{class:'sports-desk'},nav,body);
}

export function picker(label, options, render) {
  const body = h('div');
  const select = h('select',{'aria-label':label,onchange:()=>replace(body,render(select.value))},
    options.map(([key,name])=>h('option',{value:key},name)));
  replace(body,render(select.value));
  return h('div',{class:'desk-filter'},h('label',{class:'field'},label,select),body);
}

export function marquee(title, subtitle, metrics, art='pitch') {
  return h('header',{class:'desk-marquee'},h('div',{class:'desk-emblem'},icon(art,43)),
    h('div',{class:'desk-caption'},h('small',null,subtitle),h('h2',null,title)),
    h('dl',{class:'desk-figures'},metrics.map(([label,value])=>h('div',null,h('dt',null,label),h('dd',null,value)))));
}

export function ranking(state,kind,rows,key,title,{limit=3,ascending=false,unit=''}={}) {
  const ranked=rows.filter(r=>Number.isFinite(r[key])).sort((a,b)=>(a[key]-b[key])*(ascending?1:-1));
  if (!ranked.length) return blank(title,'Todavía no hay registros para este ranking.');
  const players=kind==='players';
  // "Ver más" suma de a 20; cuando ya se ve todo, "Mostrar menos" vuelve al podio.
  let shown=limit;
  const list=h('ol',{class:'desk-list'});
  const more=h('button',{class:'btn btn-small',type:'button',onclick:()=>{shown=shown>=ranked.length?limit:shown+20;draw();}},'Ver más');
  const less=h('button',{class:'btn btn-small btn-ghost',type:'button',onclick:()=>{shown=limit;draw();list.scrollIntoView({block:'nearest'});}},'Mostrar menos');
  function draw() {
    let place=0;
    replace(list,ranked.slice(0,shown).map((r,i)=>{
      if (!i || ranked[i-1][key]!==r[key]) place=i+1;
      const entity=(players?state.persons:state.teams).get(r.id);
      const clubs=players?[...new Set(r.logs.map(l=>l.teamId))].map(id=>state.teams.get(id)).filter(Boolean):[];
      return h('li',{class:place===1?'is-leader':''},h('span',{class:'desk-place'},place),
        entity ? (players?avatar:crest)(state,entity,'sm'):null,
        h('div',{class:'desk-name'},statsEntityLink(state,r.id,kind),clubs.length?h('small',null,crest(state,clubs.at(-1),'sm'),clubs.map(c=>c.name).join(' / ')):null),
        h('b',{class:'desk-score'},key==='media'?mediaBadge(r.media):statNumber(r[key])+unit,unit==='%'?h('small',{'aria-hidden':true},h('i',{style:'--value:'+Math.max(0,Math.min(100,r[key]))+'%'})):null));
    }));
    const left=ranked.length-shown;
    more.hidden=ranked.length<=limit;
    more.setAttribute('aria-expanded',String(shown>limit));
    more.textContent=left>0?`Ver ${Math.min(20,left)} más`:'Mostrar menos';
    less.hidden=!(left>0&&shown>limit);
  }
  draw();
  return h('article',{class:'desk-ranking'+(limit?' desk-podium':'')},h('h3',null,icon(players?'star':'teams',20),title),list,h('div',{class:'desk-more'},more,less));
}
