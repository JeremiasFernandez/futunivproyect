import { seasonTitles } from './titles.js';
import { isCoach } from './constants.js';
import { coachRating } from './coaches.js';

export function coachCareers(state) {
  const careers = new Map();
  function career(id) {
    if (!careers.has(id)) careers.set(id,{played:0,won:0,drawn:0,lost:0,titles:[],seasons:new Map(),evolution:[]});
    return careers.get(id);
  }
  for (const p of state.persons.values()) if (isCoach(p) || p.initialCoachElo!=null) career(p.id);
  for (const stint of state.stints.values()) if (isCoach(stint)) career(stint.personId);
  for (const match of state.matches.values()) {
    if (!match.result) continue;
    const sides=match.coaches ?? match.report?.sides?.map(s=>s.coach) ?? [];
    for (const [i,coach] of sides.entries()) {
      if (!coach?.id) continue;
      const c=career(coach.id), teamId=i===0?match.homeId:match.awayId;
      const key=match.seasonId+'|'+coach.stintId;
      const row=c.seasons.get(key) ?? {seasonId:match.seasonId,teamId,stintId:coach.stintId,played:0,won:0,drawn:0,lost:0};
      if (!c.seasons.has(key)) {
        const place=state.seasons.get(match.seasonId)?.finalOrder?.indexOf(teamId) ?? -1;
        if (place>=0) row.place=place+1;
        c.seasons.set(key,row);
      }
      const margin=(match.result.home-match.result.away)*(i===0?1:-1);
      const stat=margin>0?'won':margin<0?'lost':'drawn';
      c.played++; c[stat]++; row.played++; row[stat]++;
      if (Number.isFinite(coach.eloAfter)) c.evolution.push({seq:match.playedSeq,seasonId:match.seasonId,matchId:match.id,elo:coach.eloAfter});
    }
  }
  for (const season of state.seasons.values()) {
    for (const title of seasonTitles(season)) {
      if (!title.titleScope || !title.winningCoachId) continue;
      const c=career(title.winningCoachId);
      c.titles.push(title);
      const award=season.structure.phases.find(p=>p.id===title.titleScope).award;
      if (Number.isFinite(award.eloAfter)) c.evolution.push({seq:award.seq,seasonId:season.id,elo:award.eloAfter});
    }
    if (season.status!=='finished') continue;
    for (const [teamId,award] of Object.entries(season.coachAwards ?? {})) { 
      const c=career(award.id);
      if (award.title) c.titles.push(season);
      c.evolution.push({seq:season.finishedSeq,seasonId:season.id,elo:award.eloAfter});
    }
    if (!season.coachAwards && season.championId) {
      const s=[...state.stints.values()].find(s=>isCoach(s) && s.teamId===season.championId && s.fromSeq<=season.finishedSeq && (s.toSeq==null || s.toSeq>season.finishedSeq));
      if (s) career(s.personId).titles.push(season);
    }
  }
  for (const [id,c] of careers) {
    c.elo=coachRating(state.persons.get(id));
    c.pct=c.played?Math.round(100*c.won/c.played):0;
    c.evolution.sort((a,b)=>a.seq-b.seq);
    c.best=[...c.seasons.values()].sort((a,b)=>{
      const champion=row=>Number(c.titles.some(s=>s.id===row.seasonId && s.championId===row.teamId));
      return champion(b)-champion(a) || (a.place??Infinity)-(b.place??Infinity) || b.won/b.played-a.won/a.played || b.won-a.won;
    })[0];
  }
  return careers;
}

