import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession,fullTeam} from './helpers.js';
import {createCompetition} from '../src/core/competitions.js';
import {createSeason,startSeason} from '../src/core/seasons.js';
import {simulateMatchday} from '../src/core/simulation.js';
import {createPerson} from '../src/core/people.js';
import {movePerson} from '../src/core/transfers.js';
import {adjustElo} from '../src/core/elo.js';
import {playerMedia,mediaBand,mediaOf,fanTarget,supporters,setPrestige,prestigeOf,middleMedia,rankMedia} from '../src/core/prestige.js';

test('Calibración de Media y seguidores, extremos y umbrales de color',()=>{
  for(const elo of [0,200,500,800,1000,16000]){
    for(const prestige of [1,50,100]){
      const value=playerMedia(elo,prestige);
      assert(Number.isInteger(value)&&value>=1&&value<=100);
    }
  }
  assert.deepEqual([1,50,100].map(p=>playerMedia(500,p)),[41,45,50]);
  assert.equal(playerMedia(200,100),20);
  assert(fanTarget(800,1)>fanTarget(200,100));
  assert(fanTarget(500,100)>fanTarget(500,1));
  for(const [low,high,band] of [[1,20,'purple'],[21,49,'red'],[50,60,'yellow'],[61,94,'green'],[95,99,'forest'],[100,100,'sky']])
    for(let n=low;n<=high;n++)assert.equal(mediaBand(n),band);
});

test('Dos ligas, traspaso, partido, cierre, exportación y reapertura',async()=>{
  const {library,entry,session}=await newSession();
  const data=await session.run(s=>{
    const clubs=['A','B','C','D'].map(name=>fullTeam(s,name));
    const p=createPerson(s,{name:'Nico',role:'delantero',teamId:clubs[0].id});
    const leagues=['Barrio','Nacional'].map(name=>createCompetition(s,{kind:'league',name}));
    for(const v of [0,101,NaN])assert.throws(()=>setPrestige(s,v));
    setPrestige(s,100);
    const seasons=leagues.map((l,i)=>startSeason(s,createSeason(s,l.id,{participantIds:clubs.slice(2*i,2*i+2).map(t=>t.id)}).id));
    // Todos con el mismo ELO: comparten la mitad de la tabla.
    assert.equal(mediaOf(s,p),middleMedia(s));
    movePerson(s,p.id,clubs[2].id);
    assert.equal(mediaOf(s,p),middleMedia(s));
    adjustElo(s,'player',p.id,100);
    assert.equal(mediaOf(s,p),93,'el mejor del universo');
    const before=p.elo;
    const report=simulateMatchday(s,seasons[1].id)[0].report;
    assert(report.attendance>0);
    const log=report.sides.flatMap(side=>side.players).find(r=>r.id===p.id);
    assert.equal(log.mediaAfter,mediaOf(s,p));
    assert.equal(log.eloAfter,p.elo);
    const fans=supporters(s,clubs[2]);
    setPrestige(s,1);
    assert(mediaOf(s,p)<93);
    assert(Math.abs(supporters(s,clubs[2])-fans)<=1+fans*.025);
    while(seasons[0].status==='active')simulateMatchday(s,seasons[0].id);
    assert.equal(prestigeOf(s),1.1);
    return {league:leagues[0].id,team:clubs[2].id,person:p.id,media:mediaOf(s,p),fans:supporters(s,clubs[2])};
  });
  await session.close();
  const copy=await library.importGame(await library.exportGame(entry.id));
  for(const id of [entry.id,copy.id]){
    const reopened=await library.open(id),s=reopened.state;
    assert.equal(prestigeOf(s),1.1);
    assert.equal(mediaOf(s,s.persons.get(data.person)),data.media);
    assert.equal(supporters(s,s.teams.get(data.team)),data.fans);
    await reopened.close();
  }
});
import { orderedHonors } from '../src/core/prestige.js';
import { importanceOf, setImportance } from '../src/core/importance.js';

test('La importancia de cada competición la elige el usuario y ordena la vitrina',async()=>{
  const {session}=await newSession();
  const s=session.state;
  const liga=createCompetition(s,{kind:'league',name:'Liga'});
  const copa=createCompetition(s,{kind:'knockout',name:'Copa'});
  const liber=createCompetition(s,{kind:'knockout',name:'Libertadores'});
  assert.equal(importanceOf(s,liga.id).label,'Importante','las ligas arrancan Importantes');
  assert.equal(importanceOf(s,copa.id).label,'Común','las copas arrancan Comunes');
  setImportance(s,liber.id,5);
  assert.equal(importanceOf(s,liber.id).ecstasy,true);
  assert.throws(()=>setImportance(s,copa.id,6),{code:'BAD_IMPORTANCE'});
  const titles=[liga,copa,liber].map((c,i)=>{const season={id:'t'+i,competitionId:c.id,status:'finished',number:1};s.put('seasons',season);return season;});
  assert.deepEqual(orderedHonors(s,titles).map(h=>h.season.competitionId),[liber.id,liga.id,copa.id]);
});

test('Migración de porcentajes antiguos, importación y nueva exportación',async()=>{
  const {session,library,entry}=await newSession();
  await session.run(s=>createCompetition(s,{name:'Primera',kind:'league'}));
  await session.close();
  const old=await library.exportGame(entry.id);
  delete old.data.meta.federationPrestige;
  old.data.competitions[0].prestige=75;
  const copy=await library.importGame(old);
  const reopened=await library.open(copy.id);
  assert.equal(prestigeOf(reopened.state),75);
  assert.equal(prestigeOf((await library.open(entry.id)).state),1);
  await reopened.close();
  const exported=await library.exportGame(copy.id);
  assert.equal(exported.data.meta.federationPrestige,75);
  assert(!('prestige' in exported.data.competitions[0]));
});

test('La Media individual distingue ELO altos en una federación de prestigio bajo',()=>{
  const values=[1000,1200,1500,2000].map(elo=>playerMedia(elo,2,true));
  assert.equal(new Set(values).size,4);
  assert.ok(values.every((value,i)=>value<55 && (!i || value>values[i-1])));
});

test('Media por ranking: el mejor 93, el 5.º 90, el 25.º 80, la mitad ~55 y el último 30; nunca se amontonan arriba', async () => {
  assert.equal(rankMedia(1, 800), 93);
  assert.equal(Math.round(rankMedia(5, 800)), 90);
  assert.equal(Math.round(rankMedia(25, 800)), 80);
  assert.ok(Math.abs(rankMedia(400, 800) - 55) <= 3);
  assert.equal(Math.round(rankMedia(800, 800)), 30);
  const { session } = await newSession(); const s = session.state;
  setPrestige(s, 100);
  const teams = Array.from({ length: 30 }, (_, i) => fullTeam(s, 'C' + i, 500, 9));
  const players = [...s.persons.values()].filter((p) => p.role !== 'dt');
  // Aunque casi todos tengan el ELO por las nubes, la media sigue repartida.
  players.forEach((p, i) => adjustElo(s, 'player', p.id, 2000 + i));
  const medias = players.map((p) => mediaOf(s, p)).sort((a, b) => b - a);
  assert.equal(medias[0], 93);
  assert.ok(medias.filter((m) => m >= 90).length <= 6, '90+ solo para los ~5 mejores');
  assert.ok(medias.filter((m) => m >= 80).length <= 26, '80+ solo para los ~25 mejores');
  assert.ok(medias.at(-1) <= 31);
  assert.ok(teams.length === 30);
});
