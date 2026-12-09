// Solo se guardan las últimas 200 noticias: las más viejas se borran (pesaban en cada guardado).
export const MAX_ARTICLES = 200;
export function trimNews(desk) {
  const extra = (desk?.articles?.length ?? 0) - MAX_ARTICLES;
  if (extra > 0) desk.articles.splice(0, extra);
  return extra > 0;
}
export function newsroom(state) {
  return state.meta.newsroom ??= {events:[], articles:[], dates:{}, countdown:0};
}

// ---------- Qué es noticia ----------
// Las noticias chicas (minor) solo salen si tocan a un favorito o a uno de los clubes grandes del universo.
// Los avisos en pantalla quedan para los favoritos y los campeones; el resto se lee en La Tribuna.
const BIG_CLUBS = 6;
const LOUD = new Set(['Campeones']);
const bigCache = new WeakMap();
function bigClubs(state) {
  const cached = bigCache.get(state);
  if (cached?.seq === state.meta.seq) return cached.ids;
  const ids = new Set([...state.teams.values()].filter((t) => !t.archived && !t.soloPlayerId)
    .sort((a, b) => (b.elo ?? 500) - (a.elo ?? 500)).slice(0, BIG_CLUBS).map((t) => t.id));
  bigCache.set(state, { seq: state.meta.seq, ids });
  return ids;
}
export function isFavoriteNews(state, teamId, personId) {
  return !!(teamId && state.teams.get(teamId)?.favorite) || !!(personId && (state.meta.favorites ?? []).includes(personId));
}

// extra: { matchId } si la noticia es sobre un partido, { quiet: true } si no debe avisarse en pantalla,
// { minor: true } si solo vale la pena para favoritos y clubes grandes; { minor: 'fav' } si solo para favoritos.
export function publish(state,key,category,title,body,teamId,personId=null,extra=null) {
  if(state.meta.config.pressEnabled===false) return;
  const fav=isFavoriteNews(state,teamId,personId);
  const {minor,...rest}=extra??{};
  if(minor && !fav && (minor==='fav' || !(teamId && bigClubs(state).has(teamId)))) return;
  const desk=newsroom(state);
  if(desk.articles.some(item=>item.key===key)) return;
  desk.articles.push({key,category,title,body,teamId,personId,date:Date.now(),...rest,quiet:rest.quiet===false?false:!(fav||LOUD.has(category))});
  trimNews(desk);
  state.touchMeta();
}

export function coachBulletin(state,stint,reason) {
  if(state.meta.config.pressEnabled===false || !stint.contract) return;
  const club=state.teams.get(stint.teamId), coach=state.persons.get(stint.personId);
  const verbs={signing:'firma con',dismissed:'es despedido por',expired:'termina su contrato con',resigned:'renuncia en'};
  if(!verbs[reason] || !club || !coach) return;
  publish(state,stint.id+reason,'Banquillos',coach.name+' '+verbs[reason]+' '+club.name,
    reason==='signing'?club.name+' tiene entrenador. El vínculo inicial es de '+stint.contract.duration+' temporadas.':
    'La etapa de '+coach.name+' en la dirección técnica de '+club.name+' llegó a su fin.',club.id,coach.id,{minor:true});
}
