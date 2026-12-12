import { seasonTitles } from './titles.js';
import { newsroom,publish } from './press.js';
import { isPrincipalDerby, qualityLine } from './matchAlerts.js';
import { matchQuality } from './matchQuality.js';
import { seasonMatches } from './compQueries.js';
import { createRng } from './prng.js';
import { membersOf,activeStintOf,incompleteAfterLeaving,squadFull } from './selectors.js';
import { isPlayerRole,isCoach } from './constants.js';
import { movePerson } from './transfers.js';
import { updatePerson } from './people.js';
import { DomainError } from './errors.js';
import { lifeOf, shiftMood, bondIndex } from './lives.js';
import { shiftFans } from './fans.js';
import { economyEnabled, playerValue, canAfford, bookClub, money } from './economy.js';
import { promoteYouth } from './decisions.js';

// ---------- Eventos de vestuario ----------
// Cada tanto, un jugador de un club plantea algo y el club decide entre dos opciones.
// Toda opción tiene consecuencias reales (pase, capitanía, ánimo, hinchada, plata o un juvenil nuevo)
// y el botón las anticipa. Los eventos esperan en el buzón; si nadie contesta en 3 fechas, el club
// elige la opción prudente. Con "Eventos automáticos", el juego elige al instante (50 % y 50 %).

export const EVENT_FREQUENCIES = { off: 'Apagados', low: 'Pocos', normal: 'Normal' };
export const eventFrequency = (state) => state.meta.config.eventFrequency ?? 'normal';
export const autoEvents = (state) => state.meta.config.autoEvents === true;
export const eventsEnabled = (state) => state.meta.config.pressEnabled !== false && eventFrequency(state) !== 'off';
export const pendingEvents = (state) => (state.meta.newsroom?.events ?? []).filter((e) => !e.answer);

const MAX_PENDING = 3;   // más que esto en el buzón no se generan
const PER_SEASON = 2;    // eventos por club en una misma temporada
const PATIENCE = 3;      // fechas que espera una decisión antes de que el club elija solo
const KEEP = 150;        // eventos resueltos que se guardan en el archivo
const GAP = { low: [5, 4], normal: [2, 3] }; // fechas entre eventos: mínimo + al azar

const round = (n) => Math.max(1000, Math.round(n / 1000) * 1000);
const choice = (label, effects, hint) => ({ label, effects, hint });

// Las opciones de cada evento. La segunda es siempre la prudente: la que elige el club si nadie contesta.
function buildEvent(state, kind, p, team, extra) {
  const eco = economyEnabled(state);
  const value = playerValue(state, p, { team });
  const life = lifeOf(state, p);
  const idol = bondIndex(life.bonds[team.id] ?? 0) >= 4;
  switch (kind) {
    case 'market': {
      const fee = eco ? round(value) : 0;
      return { title: 'Llegó una oferta', body: eco ? `${extra.name} ofrece ${money(fee)} por ${p.name}, de ${team.name}.` : `${extra.name} quiere fichar a ${p.name}, de ${team.name}.`,
        choices: [choice(`Venderlo a ${extra.name}`, { move: extra.id }, [eco ? `💰 ${money(fee)}` : '👋 se va', idol ? '😠 la hinchada lo quiere' : null]),
          choice('Rechazar la oferta', { mood: -12 }, ['😤 se enoja'])] };
    }
    case 'release':
      return { title: 'Pide el pase libre', body: `${p.name} pide el pase libre para irse de ${team.name}.`,
        choices: [choice('Darle el pase libre', { move: null }, ['👋 se va gratis', idol ? '😠 la hinchada lo quiere' : null]),
          choice('Retenerlo', { mood: -18 }, ['😤 ánimo por el piso'])] };
    case 'return':
      return { title: 'Quiere volver', body: `${p.name} quiere volver a ${extra.name}, un club de su carrera.`,
        choices: [choice(`Venderlo a ${extra.name}`, { move: extra.id }, [eco ? `💰 ${money(round(value))}` : '👋 se va', idol ? '😠 la hinchada lo quiere' : null]),
          choice('Que se quede', { mood: -10 }, ['😤 se enoja'])] };
    case 'captain':
      return { title: 'Pide la capitanía', body: `${p.name} pide la cinta de capitán de ${team.name}.`,
        choices: [choice('Darle la cinta', { captain: true, mood: 12 }, ['©️ capitán', '🙂 contento', extra ? `😤 ${extra.name} la pierde` : null]),
          choice('Negársela', { mood: -10 }, ['😤 se enoja'])] };
    case 'raise': {
      const amount = round(value * 0.08);
      return { title: 'Pide un aumento', body: `${p.name} pide un aumento de ${money(amount)} para seguir contento en ${team.name}.`,
        choices: [choice('Pagarle el aumento', { money: -amount, mood: 15 }, [`💸 ${money(amount)}`, '🙂 contento']),
          choice('Negárselo', { mood: -15 }, ['😤 ánimo por el piso', '🚪 más ganas de irse'])] };
    }
    case 'press': {
      const fine = eco ? round(value * 0.03) : 0;
      return { title: 'Habló de más', body: `${p.name} criticó al club en la conferencia de prensa y la hinchada de ${team.name} quedó dividida.`,
        choices: [choice('Bancarlo en público', { mood: 10, fans: -6 }, ['🙂 contento', '😠 hinchada']),
          choice('Multarlo', { mood: -12, money: fine }, [eco ? `💰 ${money(fine)}` : null, '😤 se enoja'])] };
    }
    case 'derby':
      return { title: 'Mensaje picante', body: `${p.name} quiere mandarle un mensaje picante a ${extra.name} antes del próximo clásico.`,
        choices: [choice('Respaldarlo', { mood: 6, fans: 8, rivalFans: -6, rivalId: extra.id }, ['📣 hinchada', `😠 ${extra.name}`]),
          choice('Pedirle calma', { mood: -4 }, ['😐 un poco molesto'])] };
    case 'practice': {
      const cost = eco ? round(value * 0.02) : 0;
      return { title: 'Práctica a puertas abiertas', body: `${p.name} propone abrir el entrenamiento de ${team.name} a la hinchada.`,
        choices: [choice('Abrir la práctica', { fans: 7, money: -cost }, ['📣 hinchada', eco ? `💸 ${money(cost)}` : null]),
          choice('Entrenar a puertas cerradas', {}, ['sin cambios'])] };
    }
    case 'academy':
      return { title: 'Un pibe pide pista', body: `${p.name} vio a un pibe de las inferiores de ${team.name} y pide que lo suban a primera.`,
        choices: [choice('Subirlo al plantel', { youth: true, mood: 5 }, ['🌱 juvenil nuevo']),
          choice('Que siga en inferiores', {}, ['sin cambios'])] };
  }
  return null;
}

function generate(state,desk,rng,key,season) {
  if(pendingEvents(state).length>=MAX_PENDING) return null;
  const teams=[...state.teams.values()].filter(t=>!t.archived&&!t.soloPlayerId);
  const recent=desk.events.slice(-4);
  const busy=t=>desk.events.filter(e=>e.seasonId===season.id&&e.teamId===t.id).length>=PER_SEASON;
  const eco=economyEnabled(state);
  const pending=pendingEvents(state);
  for(const team of rng.shuffle(teams).filter(t=>!busy(t)).sort((a,b)=>recent.filter(e=>e.teamId===a.id).length-recent.filter(e=>e.teamId===b.id).length)){
    const players=rng.shuffle(membersOf(state,team.id).filter(p=>isPlayerRole(p.role)&&!isCoach(p)&&!pending.some(e=>e.personId===p.id)));
    for(const p of players){
      const stint=activeStintOf(state,p.id);
      if(!stint) continue;
      const mobile=!incompleteAfterLeaving(state,p.id);
      const value=playerValue(state,p,{team});
      const buyer=rng.shuffle(teams.filter(t=>t!==team&&!squadFull(state,t.id)&&canAfford(state,t,value)))[0];
      const prior=(state.index().stintsByPerson.get(p.id)??[]).slice().reverse()
        .map(st=>state.teams.get(st.teamId)).find(t=>t&&!t.archived&&!t.soloPlayerId&&t.id!==team.id&&!squadFull(state,t.id)&&canAfford(state,t,value));
      const rival=team.principalId&&state.teams.get(team.principalId);
      const captain=state.stints.get(team.captainStint);
      const options={
        market:mobile&&buyer,release:mobile,return:mobile&&prior,
        captain:team.captainStint!==stint.id,raise:eco,press:true,
        derby:rival&&!rival.archived,practice:true,academy:!squadFull(state,team.id),
      };
      const extras={market:buyer,return:prior,derby:rival,captain:captain?.toSeq==null&&captain?state.persons.get(captain.personId):null};
      const kinds=Object.keys(options).filter(k=>options[k]);
      const kind=rng.shuffle(kinds).sort((a,b)=>recent.filter(e=>e.kind===a).length-recent.filter(e=>e.kind===b).length)[0];
      const built=buildEvent(state,kind,p,team,extras[kind]);
      if(!built) continue;
      for(const c of built.choices) c.hint=c.hint.filter(Boolean).join(' · ');
      const event={key,seasonId:season.id,teamId:team.id,personId:p.id,stintId:stint.id,kind,...built,waited:0,date:Date.now()};
      desk.events.push(event);
      const resolved=desk.events.filter(e=>e.answer);
      if(resolved.length>KEEP) desk.events=desk.events.filter(e=>!e.answer||resolved.indexOf(e)>=resolved.length-KEEP);
      return event;
    }
  }
  return null;
}

function applyEffects(state,e,picked,person,club){
  const fx=picked.effects,seq=state.meta.seq??0,changes=[];
  if('move' in fx){
    movePerson(state,person.id,fx.move);
    changes.push(person.name+' dejó '+club.name+'.',fx.move?'Se incorporó a '+state.teams.get(fx.move).name+'.':'Ahora es agente libre.');
  }
  if(fx.captain){
    const previous=state.stints.get(club.captainStint);
    club.captainStint=e.stintId;state.put('teams',club);
    changes.push(person.name+' es el nuevo capitán de '+club.name+'.');
    const former=previous&&previous.toSeq==null&&previous.personId!==person.id?state.persons.get(previous.personId):null;
    if(former){
      shiftMood(lifeOf(state,former),-8,seq,'Perdió la capitanía de '+club.name);state.put('persons',former);
      changes.push(former.name+' perdió la cinta y quedó molesto.');
    }
  }
  if(fx.youth){
    if(squadFull(state,club.id)) throw new DomainError('El plantel de '+club.name+' ya está completo: no hay lugar para el pibe.');
    const youth=promoteYouth(state,club,createRng(state.meta.seed+'|vestuario-pibe|'+e.key),seq);
    changes.push(youth.name+' ('+youth.role+') subió a primera desde las inferiores.');
  }
  if(fx.mood){
    shiftMood(lifeOf(state,person),fx.mood,seq,e.title+': '+picked.label.toLowerCase());state.put('persons',person);
    changes.push(person.name+(fx.mood>0?' quedó contento.':' quedó molesto.'));
  }
  if(fx.fans){
    shiftFans(state,club,fx.fans,seq,e.title);
    changes.push('La hinchada de '+club.name+(fx.fans>0?' lo festejó.':' se enojó.'));
  }
  if(fx.rivalFans&&fx.rivalId){
    const rival=state.teams.get(fx.rivalId);
    if(rival&&!rival.archived){shiftFans(state,rival,fx.rivalFans,seq,'Mensaje picante de '+club.name);changes.push('La hinchada de '+rival.name+' se calentó.');}
  }
  if(fx.money&&bookClub(state,club,e.kind==='raise'?'wages':'events',fx.money,e.title)){
    changes.push(club.name+(fx.money>0?' cobró ':' pagó ')+money(Math.abs(fx.money))+'.');
  }
  if(!changes.length) changes.push('Todo siguió igual.');
  return changes;
}

// Eventos guardados antes del rediseño: tenían una acción en vez de efectos.
function applyLegacy(state,e,picked,person,club){
  if(picked.action==='move') return applyEffects(state,e,{...picked,effects:{move:picked.value}},person,club);
  if(picked.action==='captain') return applyEffects(state,e,{...picked,effects:{captain:true}},person,club);
  if(picked.action==='position'){
    const previous=person.role;
    updatePerson(state,person.id,{role:picked.value});
    return [person.name+' pasó de '+previous+' a '+person.role+' en '+club.name+'.'];
  }
  return ['Todo siguió igual.'];
}

// how: null (lo eligió el usuario), 'auto' (eventos automáticos) o 'timeout' (nadie contestó a tiempo).
export function resolveEvent(state,key,index,how=null) {
  const e=newsroom(state).events.find(item=>item.key===key);
  if(!e || e.answer || !e.choices[index]) return;
  const picked=e.choices[index], person=state.persons.get(e.personId);
  try {
    if(!person || person.archived || isCoach(person) || activeStintOf(state,e.personId)?.id!==e.stintId)
      throw new DomainError('La situación de '+(person?.name??'el jugador')+' cambió: el evento quedó sin efecto.');
    const club=state.teams.get(e.teamId);
    const changes=picked.effects?applyEffects(state,e,picked,person,club):applyLegacy(state,e,picked,person,club);
    e.outcome={choice:picked.label,applied:true,changes,how};
    e.answer=picked.label;
    const who=how==='timeout'?'Pasaron '+PATIENCE+' fechas sin respuesta y el club decidió':'La decisión del club fue';
    publish(state,'decision/'+key,'Vestuario',e.title,e.body+' '+who+' «'+picked.label+'».',e.teamId,e.personId,{minor:true,quiet:true});
  } catch(error){
    if(!(error instanceof DomainError)) throw error;
    e.answer='Sin efecto. '+error.message;
    e.outcome={choice:picked.label,applied:false,changes:[error.message],how};
  }
  state.touchMeta();
  return e.outcome;
}

// Al completarse cada fecha: vencen las decisiones viejas y, cada tanto, aparece una nueva.
function eventsAfterDate(state,desk,rng,key,season){
  for(const e of pendingEvents(state)){
    e.waited=(e.waited??0)+1;
    if(e.waited>=PATIENCE) resolveEvent(state,e.key,e.choices.length-1,'timeout'); // la última opción es la prudente
  }
  if(!eventsEnabled(state)) return;
  const [min,spread]=GAP[eventFrequency(state)]??GAP.normal;
  if(!desk.countdown) desk.countdown=min+rng.int(spread);
  if(--desk.countdown>0) return;
  const event=generate(state,desk,rng,key,season);
  if(event&&autoEvents(state)) resolveEvent(state,event.key,rng.next()<0.5?0:1,'auto');
}

export function coverMatch(state,season,m) {
  if(state.meta.config.pressEnabled===false) return;
  const desk=newsroom(state),h=state.teams.get(m.homeId),a=state.teams.get(m.awayId);
  const competition=state.competitions.get(season.competitionId),comp=competition.name;
  const score=m.result.home+'–'+m.result.away;
  const line=h.name+' '+score+' '+a.name+'. '+comp+' · '+season.label+' · Fecha '+m.matchday+'.';
  const derby=isPrincipalDerby(state,m);
  const big=Math.abs(m.result.home-m.result.away)>=4;
  const winner=m.result.home>=m.result.away?h:a;
  const about={matchId:m.id};
  const partidazo=(matchQuality(state,m)?.score??0)>=9;
  const draw=m.result.home===m.result.away;
  // Solo lo que de verdad es noticia: el clásico principal, los partidazos y las goleadas históricas.
  if(derby||big||partidazo) publish(state,m.id,'Cancha',derby?(draw?'Clásico igualado: '+h.name+' '+score+' '+a.name:winner.name+' se quedó con el clásico'):partidazo?'¡Partidazo! '+h.name+' '+score+' '+a.name:winner.name+' gana por goleada',line+qualityLine(state,m),draw?h.id:winner.id,null,{...about,minor:!partidazo});
  const tie=state.ties.get(m.tieId);
  const rounds=season.structure?.rounds?.length??0;
  if(tie?.winnerId && !tie.third && season.status!=='finished' && tie.round>=rounds-2){ // solo semifinales: quién llega a la final
    const through=state.teams.get(tie.winnerId),out=state.teams.get(tie.a===through.id?tie.b:tie.a);
    const final=tie.round===rounds-2;
    publish(state,'round/'+tie.id,'Copas',final?through.name+' es finalista de '+comp:through.name+' sigue en carrera',line+' La serie dejó a '+out.name+' fuera de la competición.',through.id,null,{...about,minor:!final});
  }
  for (const title of seasonTitles(season)) {
    if (title.titleScope && title.awardMatchId !== m.id) continue;
    const club=state.teams.get(title.championId);
    const headline=competition.kind==='league'?'¡'+club.name+' campeón de '+comp+'!':'¡La copa es de '+club.name+'!';
    publish(state,'title/'+season.id+(title.titleScope ? '/'+title.titleScope : ''),'Campeones',headline,club.name+' se consagró en '+comp+' · '+title.label+'.',club.id);
  }
  const key=[season.id,m.stage,m.matchday].join('/');
  if(desk.dates[key]) return;
  // Solo los partidos de esta temporada (antes recorría toda la historia en cada partido).
  const day=seasonMatches(state,season.id).filter(x=>x.stage===m.stage&&x.matchday===m.matchday);
  if(day.some(x=>!x.result)) return;
  desk.dates[key]=true;
  eventsAfterDate(state,desk,createRng(state.meta.seed+'|redacción|'+key),key,season);
  state.touchMeta();
}
