// Original vector kit. One stored integer selects a reproducible combination.
const colors=['#296cb4','#c43f53','#209280','#8156b0','#e29832','#394764','#2f9860','#3896ba'];
const skins=['#f3c8a5','#ce976f','#a66b47','#7e513b','#613d31','#e4ac82'];
const hairs=['#302624','#493328','#241e23','#704735','#a86d3d','#c29a64'];
const cuts=['M27 48Q20 14 50 13Q80 10 75 47L67 31Q44 39 31 32Z','M25 43Q17 31 26 24Q22 13 34 15Q39 4 49 12Q58 4 64 14Q80 11 78 28L75 44Q68 29 57 29Q44 34 30 30Z','M26 41Q25 15 50 15Q76 15 75 41L68 28Q51 21 31 31Z','M26 47L24 28Q26 12 47 13Q67 3 76 16Q66 35 36 32L30 47Z','M25 48Q19 29 28 18Q38 5 52 13Q78 8 77 36L73 51L67 30Q49 22 33 34Z'];
const shields=['M15 13L50 6L85 13V53Q84 78 50 95Q16 78 15 53Z','M9 13H91L84 67L50 94L15 67Z','M50 6A43 43 0 1 1 49.9 6Z','M50 5L93 48L50 96L7 48Z','M12 12Q30 17 50 6Q70 17 88 12V61L70 83L50 94L30 83L12 61Z'];
const motifs=['<path d="M50 28l5 13 14 1-11 9 4 14-12-8-12 8 4-14-11-9 14-1z"/>','<path d="M32 65l6-22 7 5 7-17 5 18 8-8 5 24z"/>','<path d="M31 55l19-24 20 24-12-4-8 13-7-13z"/>','<path d="M56 27L35 53h13l-5 18 24-30H53z"/>','<circle cx="50" cy="49" r="15"/><path fill="#223047" d="M50 39l9 7-4 10h-10l-4-10z"/>'];
export function assignArt(records,isClub=false) {
  const count=isClub?4000:51840;
  const used=new Set([...records.values()].filter(e=>Number.isInteger(e.artSeed)).map(e=>e.artSeed%count));
  let seed=Math.floor(Math.random()*count);
  if (used.size<count) while(used.has(seed)) seed=(seed+1)%count;
  return seed;
}
const memo=new Map();
// Color principal del escudo o la cara automática (el mismo que usa automaticArt).
export function automaticColor(entity,isClub) {
  if(!entity) return colors[0];
  let seed=entity.artSeed;
  if(!Number.isInteger(seed)) seed=Array.from(entity.id??entity.name??'').reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,0);
  const n=((seed>>>0)*7919)%(isClub?4000:51840);
  return colors[n%colors.length];
}
export function automaticArt(entity,isClub) {
  if(!entity) return null;
  let seed=entity.artSeed;
  if(!Number.isInteger(seed)) seed=Array.from(entity.id??entity.name??'').reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,0);
  const key=(isClub?'c':'p')+seed;
  if(memo.has(key)) return memo.get(key);
  let n=((seed>>>0)*7919)%(isClub?4000:51840);
  const pick=a=>{const value=a[n%a.length];n=Math.floor(n/a.length);return value;};
  const main=pick(colors),accent=pick(['#ffdb78','#ecf1ff','#a2ecdd','#d1eef8']);
  let art;
  if(isClub) {
    const shape=pick(shields),stripe=pick(['M15 75L83 8','M50 12V90','M12 50H88','M10 21L89 77','M14 65L50 29L87 65']);
    art=`<defs><clipPath id="s"><path d="${shape}"/></clipPath></defs><path d="${shape}" fill="${main}" stroke="#16243a" stroke-width="6"/><g clip-path="url(#s)"><path d="${stripe}" fill="none" stroke="${accent}" stroke-width="16"/><circle cx="50" cy="49" r="24" fill="#16243a"/></g><path d="${shape}" fill="none" stroke="${accent}" stroke-width="3"/><g fill="${accent}">${pick(motifs)}</g>`;
  } else {
    const skin=pick(skins),hair=pick(hairs), jaw=pick([33,36,39]),eyes=pick([0,1,2]);
    art=`<path fill="#253a50" d="M0 0h100v100H0z"/><path fill="${main}" opacity=".6" d="M0 0h60L0 95z"/><path fill="${main}" d="M0 100q3-18 27-23l13-5h20l13 5q24 5 27 23z"/><path fill="${accent}" d="M2 99l9-14 17-6-14 21zm96 0-9-14-17-6 14 21z"/><path fill="${skin}" d="M39 62h22v14l-11 9-11-9z"/><path fill="#332934" opacity=".25" d="M39 62h22v8l-21 7z"/><g fill="${skin}"><ellipse cx="27" cy="47" rx="5" ry="8"/><ellipse cx="73" cy="47" rx="5" ry="8"/><path d="M26 39q0-24 24-24t24 24l-3 17q-2 11-${50-jaw} 15-10 8-21 0Q29 63 28 55z"/></g><path fill="${hair}" d="${pick(cuts)}"/><g fill="none" stroke="#51372e" stroke-linecap="round"><path stroke-width="2.6" d="M34 42q5-3 10-1m12 0q6-2 11 1"/><path d="M49 46l-2 10 5 1m-9 7q7 3 14-1"/></g><g fill="#302a2d"><circle cx="39" cy="${46+eyes}" r="1.7"/><circle cx="61" cy="${46+eyes}" r="1.7"/></g><path fill="none" stroke="${accent}" stroke-width="3" d="M35 75l15 12 15-12"/>`;
  }
  const url='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">'+art+'</svg>');
  if(memo.size>2048) memo.clear();
  memo.set(key,url);return url;
}
