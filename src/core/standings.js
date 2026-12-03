// Tabla de posiciones: función pura (la misma para ligas y grupos).
// Desempate: puntos, diferencia de gol, goles a favor, victorias y, por último, orden alfabético.
export const matchOutcome = (goals, against) => goals > against ? 'win' : goals < against ? 'loss' : 'draw';

export function computeStandings(teamIds, matches, points = { win: 3, draw: 1, loss: 0 }, names = new Map(), penalties = null) {
  const rows = new Map(
    teamIds.map((id) => [id, { teamId: id, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, gd: 0, points: 0 }]),
  );
  for (const m of matches) {
    if (!m.result) continue;
    const home = rows.get(m.homeId);
    const away = rows.get(m.awayId);
    if (!home || !away) continue;
    const { home: hg, away: ag } = m.result;
    home.played++; away.played++;
    home.gf += hg; home.ga += ag; away.gf += ag; away.ga += hg;
    const outcome = matchOutcome(hg, ag);
    home.points += points[outcome];
    away.points += points[matchOutcome(ag, hg)];
    if (outcome === 'win') { home.won++; away.lost++; }
    else if (outcome === 'loss') { away.won++; home.lost++; }
    else { home.drawn++; away.drawn++; }
  }
  const list = [...rows.values()];
  for (const r of list) {
    r.gd = r.gf - r.ga;
    // Quita de puntos (sanciones).
    if (penalties?.[r.teamId]) { r.penalty = penalties[r.teamId]; r.points -= r.penalty; }
  }
  list.sort((a, b) =>
    b.points - a.points || b.gd - a.gd || b.gf - a.gf || b.won - a.won ||
    (names.get(a.teamId) || a.teamId).localeCompare(names.get(b.teamId) || b.teamId, 'es'));
  list.forEach((r, i) => { r.position = i + 1; });
  return list;
}

// Estadística independiente de localía: cada club suma solo los partidos jugados en esa condición.
export function computeVenueStandings(teamIds, matches, venue, points = { win: 3, draw: 1, loss: 0 }, names = new Map()) {
  const rows=new Map(teamIds.map(id=>[id,{teamId:id,played:0,won:0,drawn:0,lost:0,gf:0,ga:0,gd:0,points:0}]));
  for(const m of matches){if(!m.result)continue;const id=venue==='home'?m.homeId:m.awayId,r=rows.get(id);if(!r)continue;
    const goals=venue==='home'?m.result.home:m.result.away,against=venue==='home'?m.result.away:m.result.home,outcome=matchOutcome(goals,against);
    r.played++;r.gf+=goals;r.ga+=against;r.points+=points[outcome];if(outcome==='win')r.won++;else if(outcome==='loss')r.lost++;else r.drawn++;
  }
  const list=[...rows.values()];for(const r of list)r.gd=r.gf-r.ga;
  list.sort((a,b)=>b.points-a.points||b.gd-a.gd||b.gf-a.gf||b.won-a.won||(names.get(a.teamId)||a.teamId).localeCompare(names.get(b.teamId)||b.teamId,'es'));
  list.forEach((r,i)=>{r.position=i+1;});return list;
}

export function recentResults(matches, venue) {
  const form = new Map();
  function add(id, scored, conceded) {
    const recent = form.get(id) || [];
    recent.push(scored === conceded ? 'Empate' : scored > conceded ? 'Victoria' : 'Derrota');
    if (recent.length > 5) recent.shift();
    form.set(id, recent);
  }
  for (const match of matches) {
    const {home, away} = match.result;
    if (venue !== 'away') add(match.homeId, home, away);
    if (venue !== 'home') add(match.awayId, away, home);
  }
  return form;
}

