import { seasonTitles } from '../core/titles.js';
import { mediaOf } from '../core/prestige.js';
import { h } from './dom.js';
import { categories, picker, ranking, blank, marquee } from './sportsDesk.js';
import { statsByEntity } from '../core/statistics.js';
import { titlesOf } from '../core/history.js';
import { competitionTrend } from '../core/trends.js';
import { pointsChart, seriesChart } from './pointsChart.js';
import { PLAYER_METRICS, TEAM_METRICS, statNumber, metricTable, statsEntityLink } from './statsParts.js';

import { resultRates } from '../core/deskMetrics.js';

export function competitionDesk(state, competition, seasons, entries, {compact,recordSection,trophies,matches,matchRanking}) {
  const players=statsByEntity(entries,'players');
  for(const row of players){
    const person=state.persons.get(row.id);
    row.media=person?mediaOf(state,person):null;
  }
  const teams=statsByEntity(entries,'teams');
  for (const row of teams) {
    Object.assign(row,resultRates(row));
    for (const loc of ['home','away']) {
      const logs=row.logs.filter(log=>log.location===loc);
      for (const metric of ['gf','ga','points']) {
        const values=logs.map(l=>l[metric]).filter(Number.isFinite);
        row[loc+metric]=values.length?values.reduce((a,b)=>a+b,0):null;
      }
      row[loc+'Wins']=logs.filter(l=>l.outcome==='win').length;
      row[loc]=logs.length?100*logs.filter(log=>log.outcome==='win').length/logs.length:null;
    }
    const playedForPoints=row.logs.filter(log=>Number.isFinite(log.points)).length;
    row.ppg=playedForPoints?row.points/playedForPoints:null;
  }
  const playerMetrics=PLAYER_METRICS.map(([key,short,long])=>[key,key==='involvement'?'Participaciones de gol':long??short]);
  const teamMetrics=[['won','Victorias'],['gf','Goles a favor'],['ga','Mejor defensa · goles recibidos'],['gd','Diferencia de gol'],
    ['cleanSheets','Vallas invictas'],['home','Victorias como local (%)'],['away','Victorias como visitante (%)'],['ppg','Puntos por partido'],
    ...TEAM_METRICS.filter(([key])=>!['won','gf','ga','gd','cleanSheets'].includes(key)).map(([key,short,long])=>[key,long??short])];
  const countTitles = new Map();
  for (const s of seasons.flatMap(seasonTitles)) countTitles.set(s.championId,(countTitles.get(s.championId)??0)+1);
  for (const r of teams) r.titles=countTitles.get(r.id)??0;
  if (trophies) teamMetrics.push(['titles','Títulos']);
  if (!competition) {
    const leagues=new Map();
    for(const season of seasons.flatMap(seasonTitles)) if( state.competitions.get(season.competitionId)?.kind==='league')
      leagues.set(season.championId,(leagues.get(season.championId)??0)+1);
    for(const row of teams){row.leagueTitles=leagues.get(row.id)??0;row.cupTitles=row.titles-row.leagueTitles;}
    teamMetrics.push(['leagueTitles','Ligas ganadas'],['cupTitles','Copas ganadas']);
  }
  const seasonIds=new Set(seasons.map(s=>s.id));
  if (trophies) playerMetrics.push(['titles','Títulos']);
  const totalGoals=teams.reduce((sum,r)=>sum+r.gf,0);
  const overview=()=>[marquee(competition?.name??'Estadísticas del universo',seasons.length===1?seasons[0].label:'Historial de competiciones',
    [['Partidos',entries.length],['Goles',totalGoals],['Goles / partido',statNumber(entries.length?totalGoals/entries.length:null)]]),
    entries.length?h('div',{class:'desk-stack'},[
      ['players',players,'goals','Máximos goleadores'],['players',players,'assists','Máximos asistentes'],
      ['players',players,'rating','Mejor calificación'],['teams',teams,'gf','Equipos más goleadores'],
      ['teams',teams,'ga','Mejores defensas · goles recibidos'],['teams',teams,'won','Más victorias'],['teams',teams,'points','Más puntos']
    ].map(([kind,rows,key,title])=>ranking(state,kind,rows,key,title,{ascending:key==='ga'}))):blank('La competición espera su primer partido'),
    h('section',{class:'match-archive'},h('h2',null,'Partidos disputados'),matches())];
  const scope=seasons.filter(s=>s.status!=='setup').slice().sort((a,b)=>b.startedSeq-a.startedSeq);
  function evolution() {
    if (!scope.length) return blank('Todavía no hay temporadas en juego');
    return picker('Temporada del gráfico',scope.map(s=>[s.id,`${state.competitions.get(s.competitionId).name} · ${s.label}`]),id=>{
      const season=state.seasons.get(id);
      const league=state.competitions.get(season.competitionId).kind==='league';
      const metrics=[...(league?[['position','Posición en la tabla'],['points','Puntos por fecha']]:[]),['goals','Goles por fecha'],['difference','Diferencia de gol por fecha']];
      return picker('Gráfico',metrics,key=>{
        const title=metrics.find(m=>m[0]===key)[1];
        const chart=key==='points'?pointsChart(state,season):seriesChart(state,season.id,{
          ...competitionTrend(state,season,key),title,axis:key==='position'?'Puesto':title,unit:key==='position'?'puesto':'goles',reverse:key==='position'});
        return chart??blank('Todavía no hay fechas registradas');
      });
    });
  }
  const extraLabels={wonPct:'Victorias (%)',drawnPct:'Empates (%)',lostPct:'Derrotas (%)',
    homeWins:'Victorias de local',awayWins:'Victorias de visitante',homepoints:'Puntos de local',awaypoints:'Puntos de visitante',
    homegf:'Goles a favor de local',awaygf:'Goles a favor de visitante',homega:'Goles recibidos de local',awayga:'Goles recibidos de visitante'};
  const groups={
    players:[
      ['Rendimiento ofensivo',['goals','assists','involvement','shots','onTarget','xg']],
      ['Rendimiento general',['rating','played','minutes','media',...(trophies?['titles']:[])]],
      ['Disciplina y penales',['yellows','reds','penaltiesScored','penaltiesMissed']],
      ['Arqueros',['cleanSheets','saves','savePercentage','penaltiesSaved']]
    ],
    teams:[
      ['Rendimiento general',['points','played','won','drawn','lost','wonPct','drawnPct','lostPct','ppg','elo',...(trophies?['titles']:[]),...(!competition?['leagueTitles','cupTitles']:[])]],
      ['Rendimiento ofensivo',['gf','goalsAverage','penaltiesFor']],
      ['Rendimiento defensivo',['ga','concededAverage','cleanSheets','gd']],
      ['Local y visitante',['homeWins','awayWins','homepoints','awaypoints','homegf','awaygf','homega','awayga','home','away']],
      ['Otras estadísticas',['possession','distance','attendance']]
    ]
  };
  function boards(kind) {
    const individual=kind==='players';
    const rows=individual?players:teams;
    const metrics=individual?playerMetrics:teamMetrics;
    const labels={...Object.fromEntries(metrics),...extraLabels};
    if (individual && trophies) for (const r of rows) r.titles??=titlesOf(state,{playerId:r.id}).filter(s=>seasonIds.has(s.id)).length;
    const sections=groups[kind].map(([name,keys])=>h('section',{class:'ranking-group'},h('h2',null,name),
      h('div',{class:'ranking-pairs'},keys.map(key=>ranking(state,kind,individual && groups.players[3][1].includes(key)?
        rows.filter(r=>r.goalkeepingMatches):rows,key,labels[key],{ascending:['ga','concededAverage'].includes(key),
        unit:key.endsWith('Pct')||['home','away','possession','savePercentage'].includes(key)?'%':''})))));
    if (compact) sections.unshift(h('details',{class:'statistics-data'},h('summary',null,'Tabla comparativa'),
      metricTable(rows,metrics,r=>statsEntityLink(state,r.id,kind),{sortBy:individual?'goals':'won'})));
    if (!individual) sections.unshift(h('section',null,h('h2',null,'Evolución'),evolution()));
    sections.push(h('section',null,h('h2',null,individual?'Récords individuales':'Récords colectivos'),recordSection(kind)));
    return sections;
  }
  return categories('Estadísticas',[['Resumen','pitch',overview],['Jugadores','star',()=>boards('players')],
    ['Equipos','teams',()=>boards('teams')],...(matchRanking?[['Partidos','ball',matchRanking]]:[]),...(trophies?[['Palmarés','trophy',trophies]]:[])]);
}
