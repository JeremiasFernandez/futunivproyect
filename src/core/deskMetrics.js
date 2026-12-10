import { seasonTitles, countedTitles } from './titles.js';
export function positionColor(position, season, kind) {
  if (!position) return 'neutral';
  if (position<=3) return ['gold','silver','bronze'][position-1];
  if (kind==='league') {
    if (season.config.relegateCount && position>season.participantIds.length-season.config.relegateCount) return 'down';
    if (position<=season.config.qualifyCount) return 'qualifies';
  }
  return 'neutral';
}

export function resultRates(row) {
  return Object.fromEntries(['won','drawn','lost'].map(key=>[key+'Pct',row.played?100*row[key]/row.played:null]));
}

// Con state, solo los títulos que cuentan (sin copas de 0 estrellas y con los terceros puestos que dan título).
export function trophyStandings(seasons, state = null) {
  const clubs=new Map();
  for (const s of [...new Map(seasons.map(s=>[s.id,s])).values()].flatMap(x=>state ? countedTitles(state,x) : seasonTitles(x))) {
    if (!clubs.has(s.championId)) clubs.set(s.championId,[]);
    clubs.get(s.championId).push(s);
  }
  return [...clubs].map(([id,wins])=>({id,wins:wins.sort((a,b)=>b.finishedSeq-a.finishedSeq)})).sort((a,b)=>b.wins.length-a.wins.length || a.id.localeCompare(b.id));
}
