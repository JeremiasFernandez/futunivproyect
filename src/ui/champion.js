import { seasonTitles } from '../core/titles.js';
import { leagueBatchRunning } from '../core/leagueBatch.js';
import { app } from './app-context.js';
import { h } from './dom.js';
import { crest } from './components.js';
import { icon } from './icons.js';
import { celebrate } from './fx.js';
import { maybeWrapped } from './wrapped.js';

const presenting = new WeakSet();
export async function showChampion(session) {
  if (presenting.has(session) || leagueBatchRunning(session)) return;
  presenting.add(session);
  try {
    await presentNext(session);
  } catch (error) {
    presenting.delete(session);
    throw error;
  }
}
async function presentNext(session) {
  const title=[...session.state.seasons.values()].flatMap(seasonTitles).filter(t=>t.celebrationPending).sort((a,b)=>a.finishedSeq-b.finishedSeq)[0];
  const season=title && session.state.seasons.get(title.id);
  // Sin festejos pendientes: si terminó el año, llega el resumen con los premios.
  if (!season) { presenting.delete(session); maybeWrapped(session); return; }
  await session.run(state=>{
    if (title.titleScope) season.structure.phases.find(p=>p.id===title.titleScope).award.celebrationPending=false;
    else season.celebrationPending=false;
    state.put('seasons',season);
  });
  if (app.session!==session) { presenting.delete(session); return; }
  const state=session.state, team=state.teams.get(title.championId);
  celebrate({kicker:'Campeón de '+state.competitions.get(season.competitionId).name,
    title:team.name, subtitle:title.label, sound:'achievement', championship:true, onClosed: () => {
      presenting.delete(session);
      if (app.session === session) showChampion(session);
    },
    visual:h('div',{class:'victory-emblem'},crest(state,team,'xl'),icon('trophy',50))});
}

