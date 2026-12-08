// Lectura de un partido ya jugado para contarlo: formación, marcador minuto a minuto,
// titular y momentos destacados. Solo lee el informe guardado: no cambia nada ni usa azar.
import { GOALKEEPER } from './constants.js';

export const GOAL_TYPES = new Set(['goal', 'penaltyGoal']);
const LINE_ORDER = ['defensor', 'mediocampista', 'delantero'];
const MAX_PER_ROW = 5;

// Banda de color de una nota (estilo de las apps de resultados).
export function ratingBand(rating) {
  if (!Number.isFinite(rating)) return 'none';
  // El motor reparte notas alrededor de 6: los cortes están corridos un poco hacia abajo
  // respecto de las apps reales para que un partido normal no se vea todo en rojo.
  if (rating >= 8.3) return 'elite';
  if (rating >= 6.7) return 'good';
  if (rating >= 5.6) return 'ok';
  return 'bad';
}
export const ratingText = (rating) => Number.isFinite(rating) ? rating.toFixed(1).replace('.', ',') : '–';

// Líneas del equipo según los puestos de los titulares: arquero, defensores, volantes y delanteros.
// Una línea con más de cinco jugadores se parte en dos filas para que entren en la cancha.
export function formationOf(players) {
  const keepers = players.filter((p) => p.role === GOALKEEPER);
  const lines = LINE_ORDER.map((role) => players.filter((p) => p.role === role)).filter((line) => line.length);
  const others = players.filter((p) => p.role !== GOALKEEPER && !LINE_ORDER.includes(p.role));
  if (others.length) lines.push(others);
  const label = lines.map((line) => line.length).join('-');
  const rows = [];
  if (keepers.length) rows.push(keepers);
  for (const line of lines) {
    const parts = Math.ceil(line.length / MAX_PER_ROW);
    const size = Math.ceil(line.length / parts);
    for (let i = 0; i < line.length; i += size) rows.push(line.slice(i, i + size));
  }
  return { label, rows, hasKeeper: keepers.length > 0 };
}

// Posición de cada titular en la cancha, en porcentajes. x: 0 = arco propio del local, 100 = arco del visitante.
// y: 0 = banda superior. El visitante se dibuja espejado.
export function pitchSpots(players, away = false) {
  const { rows, hasKeeper } = formationOf(players);
  const spots = [];
  const outfield = hasKeeper ? rows.length - 1 : rows.length;
  rows.forEach((row, r) => {
    let x;
    if (hasKeeper && r === 0) x = 6;
    else {
      const i = hasKeeper ? r - 1 : r;
      x = outfield <= 1 ? 30 : 17 + i * (27 / (outfield - 1));
    }
    row.forEach((p, j) => {
      const y = 12 + 76 * (j + 0.5) / row.length;
      spots.push({ player: p, x: away ? 100 - x : x, y: away ? 100 - y : y });
    });
  });
  return spots;
}

export function averageRating(players) {
  const rated = players.filter((p) => Number.isFinite(p.rating));
  return rated.length ? rated.reduce((sum, p) => sum + p.rating, 0) / rated.length : null;
}

// Goles en orden, con el marcador que dejó cada uno.
export function goalFlow(report, homeId) {
  let home = 0, away = 0;
  return report.events.filter((e) => !e.kick && GOAL_TYPES.has(e.type)).map((e) => {
    if (e.teamId === homeId) home++; else away++;
    return { event: e, home, away };
  });
}

const surname = (name) => { const words = String(name ?? '').trim().split(/\s+/); return words.length > 1 ? words.slice(1).join(' ') : words[0]; };

// Titular, bajada y etiquetas para contar el partido de un vistazo.
export function matchStory(match, names = new Map()) {
  const { result, report } = match;
  if (!result || !report) return null;
  const [home, away] = report.sides;
  const team = (id) => names.get(id) ?? (id === home.teamId ? home.name : away.name);
  const flow = goalFlow(report, home.teamId);
  const diff = result.home - result.away;
  const winnerId = diff > 0 ? home.teamId : diff < 0 ? away.teamId : result.pens ? (result.pens.home > result.pens.away ? home.teamId : away.teamId) : null;
  const loserId = winnerId && (winnerId === home.teamId ? away.teamId : home.teamId);
  const tags = [];
  let headline, kicker;
  // ¿El ganador estuvo abajo en algún momento?
  const trailed = winnerId && flow.some((g) => (winnerId === home.teamId ? g.home < g.away : g.away < g.home));
  // Gol que desempató por última vez.
  let decisive = null;
  if (diff !== 0) for (const g of flow) if ((g.home - g.away) * Math.sign(diff) === 1 && g.event.teamId === winnerId) decisive = g;
  const late = decisive && decisive.event.minute >= 85 && flow.indexOf(decisive) === flow.length - 1 && Math.abs(diff) === 1;
  if (result.pens) {
    headline = `¡${team(winnerId)} lo ganó por penales!`;
    kicker = 'Definición desde los doce pasos';
  } else if (trailed) {
    headline = `¡Remontada de ${team(winnerId)}!`;
    kicker = 'Lo dio vuelta';
  } else if (late) {
    headline = `${team(winnerId)} lo ganó sobre la hora`;
    kicker = `Gol en el ${decisive.event.minute}′`;
  } else if (result.extraTime && winnerId) {
    headline = `${team(winnerId)} lo resolvió en el alargue`;
    kicker = 'Hubo prórroga';
  } else if (Math.abs(diff) >= 3) {
    headline = `Goleada de ${team(winnerId)}`;
    kicker = `${Math.max(result.home, result.away)} a ${Math.min(result.home, result.away)} sin discusión`;
  } else if (diff === 0 && result.home === 0) {
    headline = 'Empate sin goles';
    kicker = 'Las defensas ganaron la tarde';
  } else if (diff === 0) {
    headline = result.home >= 3 ? 'Empate de locos' : 'Se repartieron los puntos';
    kicker = `Terminó ${result.home} a ${result.away}`;
  } else {
    headline = winnerId === home.teamId ? `${team(winnerId)} hizo valer la localía` : `${team(winnerId)} ganó de visitante`;
    kicker = Math.abs(diff) === 1 ? 'Victoria ajustada' : 'Victoria clara';
    if (match.neutral) headline = `${team(winnerId)} se quedó con el partido`;
  }
  if (trailed && !result.pens) tags.push({ tone: 'gold', text: 'Remontada' });
  if (Math.abs(diff) >= 3) tags.push({ tone: 'gold', text: 'Goleada' });
  if (late && !trailed) tags.push({ tone: 'gold', text: 'Gol agónico' });
  for (const side of report.sides) for (const p of side.players) {
    if (p.goals >= 3) tags.push({ tone: 'gold', text: `Hat-trick de ${surname(p.name)}` });
    else if (p.goals === 2) tags.push({ tone: 'good', text: `Doblete de ${surname(p.name)}` });
    if (p.assists >= 2) tags.push({ tone: 'good', text: `${p.assists} asistencias de ${surname(p.name)}` });
    if (p.red) tags.push({ tone: 'bad', text: `Expulsado ${surname(p.name)}` });
  }
  for (const [side, conceded] of [[home, result.away], [away, result.home]]) {
    const keeper = side.players.find((p) => p.role === GOALKEEPER);
    if (!conceded && keeper) tags.push({ tone: 'good', text: `Valla invicta de ${surname(keeper.name)}` });
  }
  const missed = report.events.filter((e) => !e.kick && e.type === 'penaltyMiss');
  for (const e of missed) tags.push({ tone: 'bad', text: e.saved ? 'Penal atajado' : 'Penal errado' });
  return { headline, kicker, tags, winnerId, loserId, flow };
}
