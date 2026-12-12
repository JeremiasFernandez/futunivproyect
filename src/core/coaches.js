import { seasonTitles, countedTitles } from './titles.js';
import { historyIndex } from './statistics.js';
import { isCoach, isPlayerRole } from './constants.js';
import { DEFAULT_ELO, HOME_ADVANTAGE_ELO } from './constants.js';
import { expectedScore } from './elo.js';
import { createRng } from './prng.js';
import { activeStintOf, headCoachOf, incompleteAfterLeaving } from './selectors.js';
import { openStint, closeStint, recordTransfer } from './stints.js';
import { seasonStandings } from './compQueries.js';
import { newContract } from './coachContracts.js';
import { teamFanLevel, fansOf } from './fans.js';
import { gloryOf } from './importance.js';
import { publish } from './press.js';
import { DomainError } from './errors.js';
import { reputationOf, shiftReputation, coachSalary, reputationLevel } from './coachReputation.js';
import { economyEnabled, squadValue, wageBill } from './economy.js';
import { presidentStyle } from './clubTraits.js';
import { isDevoted, FAN_PATIENCE } from './fanClubs.js';
import { supporters } from './prestige.js';
import { importanceOf } from './importance.js';
import { coachLifeOf, coachTrait, coachMilestone, coachTitle, ageCoaches, feticheFollows, originClub, migrateCoachLives } from './coachLife.js';
import { movePerson } from './transfers.js';
import { appointInterim, interimMatch, refillCoachMarket, userCoach, newCoach } from './coachOrigins.js';
import { bondIndex } from './lives.js';
import { yearOf } from './years.js';
import { isCup, cupGoal, cupReached, cupGap } from './coachGoals.js';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round = n => Math.round(n * 100) / 100;
export const coachRating = person => person?.coachElo ?? DEFAULT_ELO;

// La táctica modifica la frecuencia de ocasiones, con un techo inferior al del club.
export function tacticalEdge(coach, clubElo) {
  return coach ? 0.023 * Math.tanh((coach.eloBefore - clubElo) / 500) : 0;
}

export function hireCoach(state, id, teamId) {
  const p = state.persons.get(id);
  const team = state.teams.get(teamId);
  if (!p || p.archived || !isCoach(p) || activeStintOf(state,id))
    throw new DomainError('El DT debe estar libre para firmar.', 'COACH_UNAVAILABLE');
  if (!team || team.soloPlayerId || team.archived || headCoachOf(state,teamId))
    throw new DomainError('El club debe tener el puesto vacante.', 'COACH_VACANCY');
  const stint = openStint(state,p,teamId,'signing');
  recordTransfer(state,{personId:id,role:'dt',fromTeamId:null,toTeamId:teamId,kind:'signing'});
  coachMilestone(state,p,{kind:'signing',teamId,text:'Firmó como DT de '+team.name});
  feticheFollows(state,p,teamId,movePerson);
  return stint;
}

function recentForm(state, teamId) {
  return [...state.matches.values()].filter(m=>m.result && (m.homeId===teamId || m.awayId===teamId))
    .sort((a,b)=>b.playedSeq-a.playedSeq).slice(0,5)
    .reduce((sum,m)=>sum + Math.sign(m.result.home-m.result.away)*(m.homeId===teamId?1:-1),0);
}

// Mercado de DT: los clubes eligen por orden de grandeza (gloria, hinchas, ELO). Cada club busca una
// reputación acorde a su tamaño: los grandes van por los mejores. Un DT de mucha reputación no agarra
// un club chico (salvo que lleve mucho tiempo sin trabajo) y un club tiene que poder pagarle el sueldo.
// Un grande con el banco vacío puede ir a buscar a un DT que está trabajando en un club mucho más chico.
// La experiencia (partidos dirigidos) también suma. Cuando el universo ya tiene historia, un grande no le da
// el banco a un debutante (salvo que sea ídolo o hijo del club): prefiere robar uno o poner un interino.
export const ROOKIE_GAMES = 20;
export function fillVacancies(state) {
  const vacant=t=>!t.soloPlayerId && !t.archived && !headCoachOf(state,t.id);
  const queue=[...state.teams.values()].filter(vacant);
  if (!queue.length) return;
  const isFree=p=>isCoach(p) && !p.archived && !p.retired && !activeStintOf(state,p.id);
  // Solo se reponen DT para clubes que ya tenían uno (un club que nunca tuvo DT sigue sin DT).
  const hadCoach=new Set([...state.stints.values()].filter(s=>isCoach(s)).map(s=>s.teamId));
  refillCoachMarket(state,queue.filter(t=>hadCoach.has(t.id)).length,[...state.persons.values()].filter(isFree).length);
  const free=[...state.persons.values()].filter(isFree);
  const rng=createRng(state.meta.seed+'|mercado|'+state.meta.seq);
  const ranks=gloryRanks(state), rank=id=>ranks.get(id)??1;
  queue.sort((a,b)=>rank(a.id)-rank(b.id));
  const taken=new Set();
  const seasoned=[...state.seasons.values()].some(s=>s.status==='finished');
  for (let i=0;i<queue.length;i++) {
    const team=queue[i];
    if (!vacant(team)) continue;
    const r=rank(team.id), target=wantedReputation(r)+(economyEnabled(state) ? presidentStyle(team).coachRep : 0);
    let best=null, cheapest=null, anyone=null;
    for (const p of free) {
      if (taken.has(p.id)) continue;
      const last=state.index().stintsByPerson.get(p.id)?.at(-1);
      const waiting=Math.max(0,state.meta.seq-(last?.toSeq ?? p.createdSeq ?? 0));
      if (last?.teamId===team.id && waiting<24) continue;
      // Un DT recién echado (o que renunció) se toma un respiro antes de volver a firmar.
      if ((last?.endReason==='dismissed' || last?.endReason==='resigned') && waiting<12) continue;
      const rep=reputationOf(state,p);
      // Último recurso antes de inventar un DT: cualquier libre aunque cobre de más
      // (un grande igual no apuesta por un debutante inventado por el juego).
      const greenhorn=r<0.25 && seasoned && p.generatedCoach && (coachLifeOf(state,p).played ?? 0)<ROOKIE_GAMES;
      if (!greenhorn && (!anyone || rep<anyone.rep)) anyone={p,rep};
      if (!canAfford(state,team,coachSalary(rep))) continue;
      if (!greenhorn && (!cheapest || rep<cheapest.rep)) cheapest={p,rep};
      const home=coachTrait(state,p,'hijoDelClub') && originClub(state,p.id)===team.id;
      if (!home && rep>target+600+Math.min(waiting,300)*2) continue; // "es poco club para mí"
      const played=coachLifeOf(state,p).played ?? 0;
      const idol=home || bondIndex(p.life?.bonds?.[team.id] ?? 0)>=6;
      // Los DT que cargó el usuario nunca cuentan como debutantes y van primero en la lista de cada club.
      const mine=userCoach(p);
      const rookie=seasoned && played<ROOKIE_GAMES && !idol && !mine;
      if (rookie && r<0.25) continue; // un grande no apuesta por un debutante
      const score=Math.abs(rep-target)/500+rng.next()*0.42-Math.min(waiting/500,0.2)
        -Math.min(played,200)/1000+(rookie && r<0.5 ? 0.5 : 0)-(mine ? 0.6 : 0);
      if (!best || score<best.score) best={p,rep,score};
    }
    if (r<0.25 && (best || (seasoned && hadCoach.has(team.id)))) {
      const poach=poachCandidate(state,team,r,best?.rep??0,ranks,rng);
      if (poach) { queue.push(state.teams.get(poach.teamId)); continue; }
    }
    // Sin nadie que le sirva, un grande pone un interino (ídolo retirado; el ayudante solo si no queda ningún DT libre) antes que un debutante.
    if (!best && r<0.25 && seasoned && hadCoach.has(team.id) && appointInterim(state,team.id,state.meta.seq)) continue;
    const pick=best ?? cheapest ?? anyone;
    // No queda ningún libre: el ayudante de campo agarra el equipo (si el universo deja crear DT).
    if (!pick) { if (hadCoach.has(team.id)) appointInterim(state,team.id,state.meta.seq,{force:true}); continue; }
    hireCoach(state,pick.p.id,team.id);
    taken.add(pick.p.id);
    if (reputationLevel(pick.rep).min>=2000 && r<0.25)
      publish(state,'firma-'+pick.p.id+'-'+state.meta.seq,'Banquillos',team.name+' contrata a '+pick.p.name,
        'Llega un DT de '+reputationLevel(pick.rep).label.toLowerCase()+' ('+pick.rep+' de reputación).',team.id,pick.p.id,{minor:true});
  }
}

// Reputación que busca un club según su lugar en la grandeza: el más grande ~2500, el más chico ~700.
export const wantedReputation=r=>Math.round(700+(1-r)*1800);

function canAfford(state,team,salary) {
  if (!economyEnabled(state) || !team.economy) return true;
  const squad=squadValue(state,team.id);
  // El ideal del presidente decide cuánto se estira por un DT (el económico ajusta, el resultadista paga lo que sea).
  return salary<=(wageBill(squad)*0.25+Math.max(0,team.economy.money)*0.1)*presidentStyle(team).coach;
}

// Un grande sin DT puede romperle el contrato a uno que trabaja en un club mucho más chico,
// si tiene bastante más reputación que los libres. El DT casi siempre acepta el salto.
function poachCandidate(state,team,r,bestFree,ranks,rng) {
  let best=null;
  for (const stint of state.stints.values()) {
    if (!isCoach(stint) || stint.toSeq!=null || stint.secondRole || stint.contract?.renewal) continue;
    const from=state.teams.get(stint.teamId);
    if (!from || (ranks.get(from.id)??1)<r+0.4) continue;
    const p=state.persons.get(stint.personId);
    if (!p || p.secondRole) continue;
    const rep=reputationOf(state,p);
    if (rep<bestFree+300 || !canAfford(state,team,coachSalary(rep))) continue;
    if (!best || rep>best.rep) best={stint,p,rep};
  }
  if (!best || rng.next()>(coachTrait(state,best.p,'mercenario') || coachTrait(state,best.p,'ambicioso') ? 0.6 : 0.25)) return null;
  const from=state.teams.get(best.stint.teamId);
  best.stint.contract.exitReason='se lo llevó '+team.name;
  state.put('stints',best.stint);
  closeStint(state,best.stint,'transfer');
  recordTransfer(state,{personId:best.p.id,role:'dt',fromTeamId:from.id,toTeamId:team.id,kind:'transfer'});
  openStint(state,best.p,team.id,'signing');
  shiftReputation(state,best.p,40);
  coachMilestone(state,best.p,{kind:'transfer',teamId:team.id,text:team.name+' lo fue a buscar a '+from.name});
  feticheFollows(state,best.p,team.id,movePerson);
  publish(state,'robo-dt-'+best.p.id+'-'+state.meta.seq,'Banquillos',team.name+' se lleva a '+best.p.name+' de '+from.name,
    best.p.name+' rompe su contrato con '+from.name+' para dirigir a '+team.name+'.',team.id,best.p.id,{minor:true});
  return { teamId:from.id };
}

export function migrateCoaches(state) {
  let changed=false;
  for (const p of state.persons.values()) {
    if (isCoach(p) && p.coachElo==null) {
      p.initialCoachElo=p.coachElo=DEFAULT_ELO;
      state.put('persons',p); changed=true;
    }
  }
  if ([...state.persons.values()].some(p=>isCoach(p) && p.coachRep==null)) { migrateReputation(state); changed=true; }
  if (migrateCoachLives(state)) changed=true;
  for (const s of state.stints.values()) {
    if (isCoach(s) && s.toSeq==null && !s.contract) {
      s.contract=newContract(state,s); state.put('stints',s); changed=true;
    }
  }
  return changed;
}

// Universos anteriores: la reputación arranca de la historia que ya tiene cada DT (títulos y despidos).
function migrateReputation(state) {
  const glory=new Map(), fired=new Map();
  for (const season of state.seasons.values()) {
    if (season.status!=='finished') continue;
    for (const [teamId,award] of Object.entries(season.coachAwards ?? {}))
      if (award.title || countedTitles(state,season).some(t=>t.championId===teamId && !t.third))
        glory.set(award.id,(glory.get(award.id)??0)+importanceOf(state,season.competitionId).glory);
  }
  for (const s of state.stints.values()) if (isCoach(s) && s.endReason==='dismissed') fired.set(s.personId,(fired.get(s.personId)??0)+1);
  for (const p of state.persons.values()) {
    if (!isCoach(p) || p.coachRep!=null) continue;
    shiftReputation(state,p,(glory.get(p.id)??0)*40-(fired.get(p.id)??0)*60 || 0.001);
  }
}

export function coachSnapshot(state, teamId) {
  const p=headCoachOf(state,teamId);
  return p ? {id:p.id,name:p.name,stintId:activeStintOf(state,p.id).id,eloBefore:coachRating(p)} : null;
}

function objective(state,season,teamId,elo) {
  const teams=season.participantIds.map(id=>state.teams.get(id));
  const team=state.teams.get(teamId);
  const prestige=[...state.seasons.values()].some(s=>s.competitionId===season.competitionId && s.status==='finished' && s.id!==season.id && countedTitles(state,s).some(title=>title.championId===teamId && !title.third));
  const level=team.elo + clamp((elo-team.elo)*0.15,-45,45)+(prestige?18:0);
  // Los clubes de nivel idéntico comparten una expectativa intermedia.
  return 1+Math.round(teams.filter(t=>t.id!==teamId).reduce((sum,t)=>sum+expectedScore(t.elo,level),0));
}

function changeRating(state,person,delta) {
  person.coachElo=Math.max(0,round(coachRating(person)+delta));
  state.put('persons',person);
  return person.coachElo;
}

function depart(state,stint,reason) {
  closeStint(state,stint,reason);
  recordTransfer(state,{personId:stint.personId,role:'dt',fromTeamId:stint.teamId,toTeamId:null,kind:'release'});
}

export function evaluateCoaches(state, season, match) {
  const coaches=match.coaches;
  const award = season.structure.phases?.find(p=>p.award?.matchId===match.id)?.award;
  const standings=match.stage==='league' ? seasonStandings(state,season)
    : match.stage==='group' ? seasonStandings(state,season,match.groupIndex) : [];
  for (const [i,snap] of coaches.entries()) {
    if (!snap) continue;
    const stint=state.stints.get(snap.stintId), person=state.persons.get(snap.id);
    const teamId=stint.teamId;
    const contract=stint.contract;
    if (!contract.signedSeasonId) contract.signedSeasonId=season.id;
    if (!contract.seasons.includes(season.id)) contract.seasons.push(season.id);
    // Liga: un puesto ("Top 4"). Copa: hasta qué ronda llegar (ver coachGoals.js).
    const cup=isCup(season);
    // Silla caliente: la directiva le exige lo máximo en todo.
    if (contract.hotSeat) { if (cup) (contract.cupGoals??={})[season.id]=Math.max(1,(season.structure.groups?.length?1:0)+(season.structure.rounds?.length??1)); else contract.goals[season.id]=1; }
    const goal=cup ? ((contract.cupGoals??={})[season.id] ??= cupGoal(state,season,teamId)) : (contract.goals[season.id] ??= objective(state,season,teamId,snap.eloBefore));
    const position=standings.find(r=>r.teamId===teamId)?.position;
    const groupTarget=season.config.groupAdvanceByGroup?.[match.groupIndex] ?? season.config.groupAdvance ?? 2;
    const target=match.stage==='group' ? groupTarget : goal;
    let gap=position ? (target-position)/Math.max(1,standings.length-1) : 0;
    const tie=match.tieId && state.ties.get(match.tieId);
    if (cup && tie?.winnerId) gap=cupGap(state,season,teamId,goal,tie);
    const homeElo=state.teams.get(match.homeId).elo+(match.neutral?0:HOME_ADVANTAGE_ELO);
    const expected=expectedScore(homeElo,state.teams.get(match.awayId).elo);
    const margin=(match.result.home-match.result.away)*(i===0?1:-1);
    const actual=(Math.sign(margin)+1)/2;
    const surprise=actual-(i===0?expected:1-expected);
    const recent=[];
    const logs=historyIndex(state).byTeam.get(teamId)??[];
    for (let k=logs.length-1;k>=0 && recent.length<5;k--) {
      const m=logs[k].match;
      if (m.coaches?.some(c=>c?.stintId===stint.id) || m.report?.sides?.some(s=>s.coach?.stintId===stint.id)) recent.push(m);
    }
    const losses=recent.filter(m=>(m.result.home-m.result.away)*(m.homeId===teamId?1:-1)<0).length;
    let swing=(surprise*13 + gap*3 + (margin<0?-2:1) - (losses>=3?3:0))*(coachTrait(state,person,'sanguineo')?1.5:1);
    if (swing<0 && coachTrait(state,person,'vendedor')) swing*=0.4; // Vendedor de ilusiones: la directiva le cree
    // Al hincha del club (o leyenda) la directiva le perdona la mitad de las malas.
    contract.confidence=clamp(round(contract.confidence + (swing<0 && isDevoted(person,teamId) ? swing/2 : swing)),0,100);
    snap.eloAfter=changeRating(state,person,clamp(surprise*3+gap*0.35,-3,3));
    contract.consecutiveLosses=margin<0 ? (contract.consecutiveLosses??0)+1 : 0;
    snap.confidence=contract.confidence;
    contract.winless=margin>0 ? 0 : (contract.winless??0)+1;
    state.put('stints',stint);
    // El interino tiene su propia prueba: 5 partidos y la directiva decide.
    if (contract.interim) { interimMatch(state,stint,margin,match.playedSeq); continue; }
    const stability=state.meta.config.coachStability ?? 'normal';
    // Despido por racha sin ganar: los clubes más grandes (por gloria) tienen menos paciencia.
    // Poderes: con la silla caliente aguanta solo 2 partidos sin ganar; blindado, no lo pueden echar.
    const limit=contract.hotSeat && stability!=='off' ? 2 : winlessLimit(state,teamId,stability,person);
    const shielded=contract.shield>0;
    if (shielded) { contract.shield--; if (!contract.shield) delete contract.shield; state.put('stints',stint); }
    const rng=createRng(state.meta.seed+'|directiva|'+match.playedSeq+'|'+teamId);
    if (!shielded && limit!=null && (person.secondRole ? contract.consecutiveLosses>=Math.max(10,limit) : contract.winless>=limit) &&
        season.championId!==teamId && award?.teamId!==teamId) {
      const reason=rng.next()<0.15?'resigned':'dismissed';
      shiftReputation(state,person,reason==='dismissed'?-60:-20,match.playedSeq);
      coachMilestone(state,person,{seq:match.playedSeq,kind:reason,teamId,matchId:match.id,
        text:(reason==='dismissed'?'Lo echaron de ':'Renunció en ')+state.teams.get(teamId).name+' tras '+contract.winless+' partidos sin ganar'});
      if (person.secondRole && (state.teams.get(teamId).soloPlayerId || incompleteAfterLeaving(state,person.id))) {
        closeStint(state,stint,reason);
        person.role=person.role==='dt'?person.secondRole:person.role;
        person.secondRole=null;state.put('persons',person);
        openStint(state,person,teamId,'role_change');
      } else { depart(state,stint,reason); appointInterim(state,teamId,match.playedSeq); }
      match.report?.coachDepartures?.push({...snap,teamId,reason});
    }
  }
  if (award?.coachId) award.eloAfter = changeRating(state,state.persons.get(award.coachId),5);
  state.put('matches',match);
}

// Paciencia de la directiva: partidos seguidos sin ganar antes de echar al DT.
// Top 10% en gloria → 5, top 25% → 6, top 50% → 7, el resto → 8. Sin títulos desempatan los hinchas y el ELO.
const PATIENCE={steady:2,normal:0,volatile:-1};
let gloryCache={key:null,ranks:null};
export function winlessLimit(state,teamId,stability='normal',person=null) {
  if (stability==='off') return null;
  const ranks=gloryRanks(state);
  const r=ranks.get(teamId) ?? 1;
  const base=r<0.1 ? 5 : r<0.25 ? 6 : r<0.5 ? 7 : 8;
  // Si dirige a su club del corazón (o es leyenda del club), la directiva lo banca más.
  return Math.max(3,base+(PATIENCE[stability]??0)+(coachTrait(state,person,'paciente')?2:0)+(coachTrait(state,person,'vendedor')?3:0)+(isDevoted(person,teamId)?FAN_PATIENCE:0));
}
export function gloryRanks(state) {
  let finished=0; for (const s of state.seasons.values()) if (s.status==='finished') finished++;
  const key=state.teams.size+'|'+finished;
  if (gloryCache.key===key && gloryCache.state===state) return gloryCache.ranks;
  const glory=new Map();
  for (const s of state.seasons.values()) if (s.status==='finished')
    for (const t of countedTitles(state,s)) if (t.championId) glory.set(t.championId,(glory.get(t.championId)??0)+gloryOf(state,[t]));
  const teams=[...state.teams.values()].filter(t=>!t.national);
  const fans=new Map(teams.map(t=>[t.id,supporters(state,t)]));
  teams.sort((a,b)=>(glory.get(b.id)??0)-(glory.get(a.id)??0) || fans.get(b.id)-fans.get(a.id) || b.elo-a.elo);
  const ranks=new Map(teams.map((t,i)=>[t.id,teams.length>1 ? i/(teams.length-1) : 0]));
  gloryCache={key,state,ranks};
  return ranks;
}

function playsLeagues(state,teamId) {
  for (const s of state.seasons.values())
    if (s.structure?.kind==='league' && s.participantIds.includes(teamId) && s.status!=='setup') return true;
  return false;
}

// ---------- Renovaciones ----------
// Al vencer el contrato, la directiva repasa la etapa: títulos (pesados por su importancia), objetivos de liga
// cumplidos, confianza y humor de la hinchada. Con eso decide si le ofrece renovar. El DT decide si acepta.
// Con "Te piden permiso" (la misma opción que las salidas de jugadores) la decisión queda en manos del usuario.
export function contractReview(state,stint) {
  const c=stint.contract, teamId=stint.teamId;
  const seasons=c.seasons.map(id=>state.seasons.get(id)).filter(s=>s?.status==='finished');
  const titles=seasons.flatMap(s=>countedTitles(state,s)).filter(t=>t.championId===teamId && (t.finishedSeq??0)>=stint.fromSeq);
  const glory=gloryOf(state,titles);
  const leagues=seasons.filter(s=>s.structure?.kind==='league' && c.goals[s.id] && s.finalOrder?.includes(teamId));
  const met=leagues.filter(s=>s.finalOrder.indexOf(teamId)+1<=c.goals[s.id]).length;
  const cups=seasons.filter(s=>isCup(s) && c.cupGoals?.[s.id]);
  const cupsMet=cups.filter(s=>cupReached(state,s,teamId).steps>=c.cupGoals[s.id]).length;
  const ratio=leagues.length+cups.length ? (met+cupsMet)/(leagues.length+cups.length) : 0.5;
  const fans=fansOf(state.teams.get(teamId)).mood;
  const coach=state.persons.get(stint.personId);
  const bond=coachLifeOf(state,coach).bonds[teamId] ?? 0;
  const trait=k=>coachTrait(state,coach,k);
  const chance=clamp(0.1+(c.confidence-50)/70+Math.min(0.5,glory*0.05)+(ratio-0.5)*0.5+fans/400+clamp(bond,-150,250)/500+(isDevoted(coach,teamId)?0.15:0),0.03,0.97);
  const small=(gloryRanks(state).get(teamId)??1)>0.5;
  const rng=createRng(state.meta.seed+'|renovacion|'+stint.id+'|'+(c.renewals??0));
  const offer=rng.next()<chance;
  const wants=rng.next()<clamp(0.86+(fans>=50?0.08:0)-(c.confidence<35?0.2:0)+(trait('leal')?0.12:0)-(trait('ambicioso')&&small?0.4:0)-(trait('mercenario')?0.1:0),0,0.98);
  return { titles:titles.length, glory, met:met+cupsMet, leagues:leagues.length+cups.length, confidence:c.confidence, fans, bond, chance, offer, wants,
    duration:2+rng.int(3) };
}

const askMode=state=>(state.meta.config.departures ?? 'off')!=='off' && (state.meta.config.departureMode ?? 'ask')==='ask';

function contractEnds(state,stint,season) {
  const review=contractReview(state,stint);
  if (askMode(state)) {
    stint.contract.renewal={seq:state.meta.seq,seasonId:season.id,...review};
    const coach=state.persons.get(stint.personId), club=state.teams.get(stint.teamId);
    publish(state,'renovacion-'+stint.id+'-'+(stint.contract.renewals??0),'Banquillos','Se vence el contrato de '+coach.name+' en '+club.name,
      (review.offer?'La directiva quiere renovarle':'La directiva no está convencida')+'. La decisión está en tus manos.',club.id,coach.id,{minor:true});
    return;
  }
  if (review.offer && review.wants) renewContract(state,stint,review.duration);
  else leaveAtExpiry(state,stint,review.offer ? 'no quiso renovar' : 'la directiva no le renovó');
}

export function renewContract(state,stint,duration) {
  const c=stint.contract;
  c.renewal=null;
  c.renewals=(c.renewals??0)+1;
  c.duration+=duration;
  c.remaining=duration;
  c.confidence=clamp(c.confidence+5,0,100);
  c.salary=Math.max(c.salary??0,coachSalary(reputationOf(state,state.persons.get(stint.personId))));
  state.put('stints',stint);
  const coach=state.persons.get(stint.personId), club=state.teams.get(stint.teamId);
  shiftReputation(state,coach,20);
  coachMilestone(state,coach,{kind:'renewal',teamId:club.id,text:'Renovó con '+club.name+' por '+duration+' temporadas'});
  publish(state,'renueva-'+stint.id+'-'+c.renewals,'Banquillos',coach.name+' renueva con '+club.name,
    'Firmó por '+duration+' temporadas más'+(c.renewals>1?': ya es su renovación número '+c.renewals:'')+'.',club.id,coach.id,{minor:true});
}

function leaveAtExpiry(state,stint,why) {
  const c=stint.contract;
  c.renewal=null;
  c.exitReason=why;
  if (why==='la directiva no le renovó' || why==='no le renovaron') shiftReputation(state,state.persons.get(stint.personId),-20);
  coachMilestone(state,state.persons.get(stint.personId),{kind:'expired',teamId:stint.teamId,text:'Dejó '+(state.teams.get(stint.teamId)?.name??'el club')+': '+why});
  depart(state,stint,'expired');
}

export function pendingRenewals(state) {
  return [...state.stints.values()].filter(s=>s.toSeq==null && s.contract?.renewal).sort((a,b)=>b.contract.renewal.seq-a.contract.renewal.seq);
}

export function answerRenewal(state,stintId,renew) {
  const stint=state.stints.get(stintId);
  if (!stint?.contract?.renewal || stint.toSeq!=null) throw new DomainError('Esa renovación ya no está pendiente.','NO_RENEWAL');
  const { duration }=stint.contract.renewal;
  if (renew) renewContract(state,stint,duration);
  else leaveAtExpiry(state,stint,'no le renovaron');
  return { renewed:renew };
}

// Lo que deja una temporada en la reputación: títulos por su gloria, objetivo de liga, descenso y tamaño del club.
function seasonReputation(state,season,teamId,place,c) {
  const titles=countedTitles(state,season).filter(t=>t.championId===teamId);
  let delta=gloryOf(state,titles)*40;
  if (isCup(season)) { if (c.cupGoals?.[season.id]) delta+=clamp((cupReached(state,season,teamId).steps-c.cupGoals[season.id])*15,-45,60); }
  else if (place && c.goals[season.id]) delta+=clamp((c.goals[season.id]-place)*15,-75,75);
  const down=season.config?.relegateCount;
  if (place && down && place>season.finalOrder.length-down) delta-=80;
  if (season.structure.kind==='league') delta+=Math.round((1-(gloryRanks(state).get(teamId)??1))*40);
  return delta;
}

export function closeCoachSeason(state,season) {
  const standings=season.structure.kind==='league'?season.finalOrder:null;
  season.coachAwards={};
  const latest=new Map();
  for (const match of state.matches.values()) {
    if (match.seasonId!==season.id || !match.result) continue;
    for (const [i,teamId] of [match.homeId,match.awayId].entries()) {
      if ((latest.get(teamId)?.seq ?? -1)<match.playedSeq) latest.set(teamId,{seq:match.playedSeq,
        coach:match.coaches?.[i] ?? match.report?.sides?.[i]?.coach});
    }
  }
  for (const teamId of season.participantIds) {
    const snap=latest.get(teamId)?.coach;
    if (!snap) continue;
    const coach=state.persons.get(snap.id), stint=state.stints.get(snap.stintId), c=stint?.contract;
    if (!coach || !c?.seasons.includes(season.id)) continue;
    const place=standings ? standings.indexOf(teamId)+1 : null;
    const title=teamId===season.championId && importanceOf(state,season.competitionId).level>0; // una copa de 0 estrellas no da título
    const bonus=(title?5:0)+(place?clamp((c.goals[season.id]-place)*0.65,-3,3):0);
    const eloAfter=changeRating(state,coach,bonus);
    season.coachAwards[teamId]={id:coach.id,stintId:stint.id,title,place,eloAfter};
    shiftReputation(state,coach,seasonReputation(state,season,teamId,place,c),season.finishedSeq);
    // El contrato se cuenta en temporadas de liga (las copas no lo consumen); si el club no juega ninguna liga,
    // cuenta cualquier torneo. Las competiciones simultáneas consumen una sola temporada contractual.
    const counts=season.structure.kind==='league' || !playsLeagues(state,teamId);
    if (counts && !coach.secondRole && !c.interim && stint.toSeq==null && !c.renewal && season.startedSeq>=c.lastSeasonEnd) {
      c.lastSeasonEnd=season.finishedSeq;
      c.remaining--;
      if (c.remaining<=0) contractEnds(state,stint,season);
    }
    state.put('stints',stint);
  }
  // Títulos en la biografía y la hinchada (también los de fases con trofeo propio).
  for (const title of countedTitles(state,season)) {
    const id=title.winningCoachId ?? season.coachAwards[title.championId]?.id;
    const coach=id && state.persons.get(id);
    if (coach && isCoach(coach)) coachTitle(state,coach,{...title,competitionId:title.competitionId ?? season.competitionId},season.finishedSeq ?? state.meta.seq);
  }
  pickCoachOfSeason(state,season);
  // Los que se retiran por edad dejan su vacante: fillVacancies la cubre y solo inventa DT si no queda ninguno libre.
  for (const old of ageCoaches(state,season)) cloneCoach(state,old);
  retireIdleCoaches(state);
  state.put('seasons',season);
}

// Clon (rasgo legendario): cuando se retira, aparece un DT nuevo con sus mismos rasgos.
function cloneCoach(state,old) {
  const life=coachLifeOf(state,old);
  if (!life.traits.includes('clon')) return null;
  const person=newCoach(state,createRng(`${state.meta.seed}|${old.id}|clon`));
  person.name=`${old.name} (h)`;
  const twin=coachLifeOf(state,person);
  twin.traits=[...life.traits.filter((k)=>!(life.gifted??[]).includes(k))];
  if (life.philosophy) twin.philosophy=life.philosophy;
  person.coachRep=Math.max(person.coachRep??0,Math.round((old.coachRep??0)*0.6));
  state.put('persons',person);
  publish(state,`dt-clon-${old.id}`,'Banquillos',`Apareció un clon de ${old.name}`,
    `${old.name} colgó el buzo, pero ya hay otro igualito: ${person.name} llega al mercado de DT con sus mismas mañas.`,null,person.id,{minor:false});
  return person;
}

// ---------- Retiro por falta de trabajo ----------
// Un DT libre que pasa muchos años sin club cuelga el buzo. Cuanta menos reputación, antes se cansa:
// hasta 300 → 2 años, hasta 500 → 4, hasta 1000 → 5, menos de 2000 → 8. Con 2000 o más, nunca.
// Los años se cuentan por temporadas de liga terminadas (un año con varias divisiones cuenta una vez).
export function idleLimit(rep) {
  if (rep>=2000) return Infinity;
  return rep<=300 ? 2 : rep<=500 ? 4 : rep<=1000 ? 5 : 8;
}

export function idleYears(state,person,leagueYears=finishedLeagueYears(state)) {
  const last=state.index().stintsByPerson.get(person.id)?.filter(s=>isCoach(s)).at(-1);
  // Sin etapas como DT: cuenta desde que empezó a ser DT (un ex jugador, desde que colgó los botines).
  const debut=person.coachLife?.milestones?.find(m=>m.kind==='debut')?.seq;
  const since=last ? (last.toSeq ?? Infinity) : (debut ?? person.createdSeq ?? 0);
  return new Set(leagueYears.filter(y=>y.startedSeq>=since).map(y=>y.year)).size;
}

function finishedLeagueYears(state) {
  return [...state.seasons.values()].filter(s=>s.status==='finished' && s.structure?.kind==='league')
    .map(s=>({year:yearOf(s),startedSeq:s.startedSeq ?? 0}));
}

export function retireIdleCoaches(state) {
  if (state.meta.config.coachRetirement === false) return [];
  const years=finishedLeagueYears(state);
  if (!years.length) return [];
  const out=[];
  for (const person of state.persons.values()) {
    if (!isCoach(person) || person.archived || person.retired || isPlayerRole(person.role) || activeStintOf(state,person.id)) continue;
    const rep=reputationOf(state,person), idle=idleYears(state,person,years);
    if (idle<idleLimit(rep)) continue;
    const life=coachLifeOf(state,person);
    person.retired=true;
    life.milestones.unshift({seq:state.meta.seq,kind:'retired',teamId:null,text:`Se retiró después de ${idle} años sin club`});
    state.put('persons',person);
    out.push(person);
    // Solo es noticia si era una figura (2000 o más) o si está en favoritos.
    publish(state,`dt-retiro-${person.id}`,'Banquillos',`${person.name} se retira`,
      `Después de ${idle} años sin conseguir club, ${person.name} deja la dirección técnica. Dirigió ${life.played} partidos${life.titles ? ` y ganó ${life.titles} títulos` : ''}.`,
      null,person.id,{minor:rep>=2000 ? false : 'fav'});
  }
  return out;
}

// DT de la temporada: en cada liga, el que más superó su objetivo (el título suma).
function pickCoachOfSeason(state,season) {
  if (season.structure.kind!=='league' || (season.finalOrder?.length??0)<6) return;
  let best=null;
  for (const [teamId,a] of Object.entries(season.coachAwards)) {
    const stint=state.stints.get(a.stintId), goal=stint?.contract?.goals?.[season.id];
    if (!a.place || !goal) continue;
    const score=(goal-a.place)+(a.title?2:0);
    if (score>0 && (!best || score>best.score || (score===best.score && a.place<best.place))) best={...a,teamId,score};
  }
  if (!best) return;
  season.coachOfSeason={id:best.id,teamId:best.teamId};
  const coach=state.persons.get(best.id), club=state.teams.get(best.teamId)?.name ?? 'su club';
  const comp=state.competitions.get(season.competitionId)?.name ?? 'la liga';
  shiftReputation(state,coach,50,season.finishedSeq);
  coachMilestone(state,coach,{seq:season.finishedSeq,kind:'award',teamId:best.teamId,text:'🎖️ DT de la temporada en '+comp+' ('+season.label+') con '+club});
  publish(state,'dt-temporada-'+season.id,'Banquillos',coach.name+', DT de la temporada en '+comp,
    'Con '+club+' terminó '+best.place+'°'+(best.title?' y campeón':'')+', muy por encima de lo que se esperaba.',best.teamId,coach.id);
}

