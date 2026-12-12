import { teamOf } from './selectors.js';
import { teamFanLevel } from './fans.js';
import { titleImportance } from './importance.js';
import { isPlayerRole, DEFAULT_ELO } from './constants.js';
import { playerEloStamp } from './elo.js';
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const prestigeOf = state => state.meta.federationPrestige ?? 1;

// Vitrina: primero lo más importante (lo elige el usuario en cada competición), después por nombre y edición.
export function orderedHonors(state,titles){
  return titles.map(season=>({season,importance:titleImportance(state,season)}))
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
// ---------- Media por ranking ----------
// Cambio del 09/12/2026: antes la media era el ELO dividido 10 (con techo en 1000), y como el ELO de todos
// sube y baja junto, más de la mitad terminaba con la misma media tope. Ahora sale del puesto del jugador
// entre todos los del universo ordenados por ELO: el 1.º tiene 93, el 5.º 90, el 25.º 80, la mitad de la
// tabla 55 y el último 30 (en universos de menos de 250 jugadores los cortes del 5.º y el 25.º se achican).
// Los empatados comparten el puesto del medio: en un universo recién creado todos andan por 55.
// El prestigio de la federación achica toda la escala, como antes (con prestigio 1 el mejor tiene 76).
// Los clubes de jugador único siguen con su propia escala (playerMedia con solo).
const prestigeScale = (prestige) => 0.82 + 0.18 * (prestige - 1) / 99;

export const TOP_MEDIA = 93;
export function rankMedia(rank, total) {
  if (total <= 1) return TOP_MEDIA;
  const k = Math.min(1, total / 250);
  const top5 = Math.max(1.5, 5 * k), top25 = Math.max(top5 + 1, 25 * k);
  if (rank <= 1) return TOP_MEDIA;
  if (rank <= top5) return TOP_MEDIA - (TOP_MEDIA - 90) * Math.log(rank) / Math.log(top5);
  if (rank <= top25) return 90 - 10 * Math.log(rank / top5) / Math.log(top25 / top5);
  const p = clamp((rank - top25) / Math.max(1, total - top25), 0, 1);
  return 80 - 50 * p ** 0.85;
}

const pools = new WeakMap();
// ELO de todos los jugadores activos (sin los de clubes de jugador único), de MENOR a MAYOR (Float64Array: se
// ordena con el orden numérico nativo, mucho más rápido que con una función de comparación).
// Se consulta cientos de miles de veces por año: el chequeo de "¿cambió algo?" compara números, sin armar textos.
function eligibleElos(state) {
  const solo = new Set();
  for (const t of state.teams.values()) if (t.soloPlayerId && !t.archived) solo.add(t.soloPlayerId);
  const out = [];
  for (const p of state.persons.values()) if (isPlayerRole(p.role) && !p.retired && !p.archived && !solo.has(p.id)) out.push(p.elo ?? DEFAULT_ELO);
  return out;
}
function eloPool(state) {
  const seq = state.meta.seq, np = state.persons.size, nt = state.teams.size, stamp = playerEloStamp();
  const hit = pools.get(state);
  if (hit && hit.stamp === stamp && hit.np === np && hit.nt === nt) {
    if (hit.seq === seq) return hit.elos;
    // Solo avanzó el contador de eventos y ningún ELO cambió: si siguen siendo los mismos jugadores (alguien pudo
    // retirarse o pasar a ser DT), no hace falta volver a ordenar.
    const list = eligibleElos(state);
    if (list.length === hit.elos.length) { hit.seq = seq; return hit.elos; }
    const elos = Float64Array.from(list).sort();
    pools.set(state, { seq, np, nt, stamp, elos });
    return elos;
  }
  const elos = Float64Array.from(eligibleElos(state)).sort();
  pools.set(state, { seq, np, nt, stamp, elos });
  return elos;
}
// Cuántos valores de la lista (de menor a mayor) son menores que value (strict) o menores o iguales (!strict).
function countBelow(elos, value, strict) {
  let lo = 0, hi = elos.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (strict ? elos[mid] < value : elos[mid] <= value) lo = mid + 1; else hi = mid; }
  return lo;
}
// Media de un jugador con este ELO en el universo de hoy.
export function relativeMedia(state, elo, prestige = prestigeOf(state)) {
  const elos = eloPool(state);
  if (!elos.length) return playerMedia(elo, prestige);
  const value = elo ?? DEFAULT_ELO;
  const atMost = countBelow(elos, value, false), below = countBelow(elos, value, true);
  const higher = elos.length - atMost, equal = atMost - below;
  const total = elos.length + (equal ? 0 : 1);
  return clamp(Math.round(rankMedia(higher + (equal + 1) / 2, total) * prestigeScale(prestige)), 1, 100);
}
// La media de un jugador del montón (la mitad de la tabla): la referencia de la simulación.
export function middleMedia(state, prestige = prestigeOf(state)) {
  const total = Math.max(1, eloPool(state).length);
  return Math.round(rankMedia((total + 1) / 2, total) * prestigeScale(prestige));
}

export function mediaOf(state, player, prestige = prestigeOf(state), team) {
  const club = team === undefined ? teamOf(state, player.id) : team;
  if (club?.soloPlayerId === player.id) return playerMedia(player.elo, prestige, true);
  return relativeMedia(state, player.elo, prestige);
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
