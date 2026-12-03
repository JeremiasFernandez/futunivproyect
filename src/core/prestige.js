import { teamOf } from './selectors.js';
import { teamFanLevel } from './fans.js';
import { importanceOf } from './importance.js';
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const prestigeOf = state => state.meta.federationPrestige ?? 1;

// Vitrina: primero lo más importante (lo elige el usuario en cada competición), después por nombre y edición.
export function orderedHonors(state,titles){
  return titles.map(season=>({season,importance:importanceOf(state,season.competitionId)}))
    .sort((a,b)=>b.importance.level-a.importance.level
      || state.competitions.get(a.season.competitionId).name.localeCompare(state.competitions.get(b.season.competitionId).name,'es')
      || b.season.number-a.season.number);
}

export function playerMedia(elo, prestige, solo = false) {
  const progress = (prestige - 1) / 99;
  if (solo) {
    // Los universos antiguos pueden superar ampliamente los 1000 de ELO.
    const level = Math.max(0, elo);
    const ability = level <= 700 ? 0.55 * level / 700
      : 0.55 + 0.45 * -Math.expm1(-(level - 700) / 950);
    return clamp(Math.round(ability * (53 + 47 * progress)), 1, 100);
  }
  return clamp(Math.round(100 * clamp(elo / 1000, 0, 1) * (0.82 + 0.18 * progress)), 1, 100);
}
export function mediaOf(state, player, prestige = prestigeOf(state)) {
  return playerMedia(player.elo, prestige, teamOf(state, player.id)?.soloPlayerId === player.id);
}
export function mediaBand(value) {
  if(value<=20)return 'purple';
  if(value<=49)return 'red';
  if(value<=60)return 'yellow';
  if(value<=94)return 'green';
  if(value<=99)return 'forest';
  return 'sky';
}
export function fanTarget(elo,prestige) {
  const strength=clamp(elo/1000,0,1);
  return Math.round(150+80000*strength**3*(0.25+0.75*(prestige-1)/99));
}
export function supporters(state,team) {
  return Math.round(team.supporters??fanTarget(team.elo,prestigeOf(state)));
}
export function evolveFans(state,team) {
  const current=supporters(state,team);
  // Una hinchada feliz suma gente; una en crisis la pierde.
  const target=fanTarget(team.elo,prestigeOf(state))*(team.fans ? teamFanLevel(team).growth : 1);
  const step=Math.max(1,current*0.025);
  team.supporters=current+clamp((target-current)*0.10,-step,step);
  state.put('teams',team);
}
export function setPrestige(state,value) {
  if(!Number.isFinite(value)||value<1||value>100)throw new Error('Elegí un prestigio entre 1 y 100.');
  const clubs=[...state.teams.values()].filter(t=>!t.archived);
  for(const t of clubs)t.supporters=supporters(state,t);
  state.meta.federationPrestige=Math.round(value*100)/100;
  state.touchMeta();
  for(const t of clubs)evolveFans(state,t);
}
export function seasonGain(clubs) {
  return Math.min(1,Math.max(0.1,clubs/24));
}
