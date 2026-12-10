// ---------- Transmisión dramática ----------
// Lee los pasos del partido (playbackSteps) y dice, para cada uno, qué tan caliente está el partido y qué momento
// mostrar. Solo mira lo que ya pasó hasta ese paso: nunca adelanta lo que viene. Sin pantalla: se puede testear.
//
// Temperatura 0-100 → clima: frio (nada pasa), normal, caliente, fuego (partidazo).
// Momentos: { kind, text, big } — big son los que valen también en la fecha (modo liviano) y alargan la pausa.

export const LATE_MINUTE = 85;
export const TENSION_MINUTE = 80;
export const BORING_MINUTE = 60;
export const UPSET_ELO = 150;
const MAX_PITCH = 10; // semitonos: el gol número 11 suena igual que el 10

export const MOMENTS = {
  epica: { text: '¡REMONTADA ÉPICA!', big: true },
  horaGana: { text: '¡SOBRE LA HORA!', big: true },
  horaEmpata: { text: '¡EMPATE SOBRE LA HORA!', big: true },
  vuelta: { text: '¡LO DIO VUELTA!', big: true },
  empato: { text: '¡LO EMPATÓ!', big: false },
  locura: { text: '¡LOCURA TOTAL!', big: true },
  lluvia: { text: '¡LLUVIA DE GOLES!', big: true },
  hattrick: { text: '¡HAT-TRICK!', big: false },
  paliza: { text: '¡PALIZA!', big: true },
  goleada: { text: 'GOLEADA', big: false },
  otro: { text: '¡OTRO MÁS!', big: false },
  roja: { text: '¡EXPULSADO!', big: false },
  aburrido: { text: 'Bostezos en la tribuna', big: false },
  tension: { text: 'Final de infarto', big: false },
  penales: { text: 'A los penales', big: false },
  olvido: { text: 'Para el olvido 😴', big: false },
  batacazo: { text: '¡BATACAZO!', big: true },
  historico: { text: '¡PARTIDO HISTÓRICO!', big: true },
  penalesGana: { text: '¡GANÓ POR PENALES!', big: true },
};

const moment = (kind, extra = {}) => ({ kind, ...MOMENTS[kind], ...extra });

export function climate(heat) {
  return heat < 15 ? 'frio' : heat < 45 ? 'normal' : heat < 75 ? 'caliente' : 'fuego';
}

// Inserta los pasos que no son eventos: el aburrimiento al 60′ y la tensión desde el 80′.
function withCheckpoints(match, steps) {
  const total = match.report?.minutes ?? 90;
  const out = [];
  let scores = [0, 0];
  let last = 0; // minuto del último paso: una marca nunca se mete detrás de algo que ya pasó
  let boring = false, tension = false;
  for (const step of steps) {
    const regular = !step.kick && step.phase !== 'Tanda de penales';
    if (!boring && regular && step.minute >= BORING_MINUTE && last <= BORING_MINUTE && total >= BORING_MINUTE && scores[0] + scores[1] === 0) {
      out.push({ minute: BORING_MINUTE, drama: 'aburrido', side: null, scores: [...scores], penalties: [0, 0] });
      boring = true;
    }
    if (!tension && regular && step.minute >= TENSION_MINUTE && last <= TENSION_MINUTE && Math.abs(scores[0] - scores[1]) <= 1 && scores[0] + scores[1] > 0) {
      out.push({ minute: TENSION_MINUTE, drama: 'tension', side: null, scores: [...scores], penalties: [0, 0] });
      tension = true;
    }
    out.push(step);
    last = Math.max(last, step.minute);
    if (step.scores) scores = step.scores;
  }
  return out;
}

// eloGap: ELO del local menos el del visitante (antes del partido). derby: si es clásico.
export function dramaTimeline(match, steps, { eloGap = 0, derby = false } = {}) {
  const all = withCheckpoints(match, steps);
  const total = match.report?.minutes ?? 90;
  const late = total > 90 ? total - 5 : LATE_MINUTE;
  const goalsBy = new Map();
  const deficit = [0, 0]; // la peor diferencia en contra que tuvo cada uno
  const reds = [0, 0];
  let tension = false, boring = false, comeback = false;
  const out = [];
  for (const step of all) {
    const [h, a] = step.scores ?? [0, 0];
    const goals = h + a;
    let main = null;
    let pitch = null;
    const extra = [];
    if (step.goal) {
      const side = step.side;
      const mine = side === 0 ? h : a, theirs = side === 0 ? a : h;
      const before = mine - 1 - theirs; // diferencia del que hizo el gol, antes del gol
      const n = (goalsBy.get(step.playerId) ?? 0) + 1;
      goalsBy.set(step.playerId, n);
      pitch = Math.min(goals - 1, MAX_PITCH);
      const isLate = step.minute >= late;
      const takesLead = mine > theirs && before <= 0 && deficit[side] >= 1; // pasa a ganar después de haber estado abajo
      if (takesLead) comeback = true;
      if (takesLead && deficit[side] >= 2) main = moment('epica');
      else if (isLate && before === 0) main = moment('horaGana');
      else if (isLate && before === -1) main = moment('horaEmpata');
      else if (takesLead) main = moment('vuelta');
      else if (mine === theirs && deficit[side] >= 2) { main = moment('empato'); comeback = true; }
      else if (goals >= 8) main = moment('locura');
      else if (goals === 6) main = moment('lluvia');
      else if (n === 3) main = moment('hattrick', { playerId: step.playerId });
      else if (mine - theirs === 5) main = moment('paliza');
      else if (mine - theirs === 3) main = moment('goleada');
      else if (goals === 4 || goals === 5 || goals === 7) main = moment('otro');
      if (n === 3 && main?.kind !== 'hattrick') extra.push(moment('hattrick', { playerId: step.playerId }));
      if (Math.abs(h - a) > 1) tension = false;
      boring = false;
    }
    for (const i of [0, 1]) deficit[i] = Math.max(deficit[i], (i === 0 ? a - h : h - a));
    if (step.type === 'red' || step.type === 'secondYellow') { reds[step.side]++; main = moment('roja'); }
    if (step.drama === 'aburrido') { boring = true; main = moment('aburrido'); }
    if (step.drama === 'tension') { tension = true; main = moment('tension'); }
    if (step.phase === 'Tanda de penales') { tension = true; main = moment('penales'); }
    if (step.phase === 'Final') main = finalMoment(match, h, a, eloGap, goals);
    // Temperatura
    let heat = 25 + goals * 11 + (derby ? 10 : 0) + (reds[0] + reds[1]) * 8 + (tension ? 22 : 0) + (comeback ? 18 : 0)
      + (step.kick ? 30 : 0) + Math.min(10, step.minute / 9);
    if (boring || (goals === 0 && step.minute >= BORING_MINUTE)) heat = Math.min(heat, 8);
    heat = Math.max(0, Math.min(100, Math.round(heat)));
    out.push({ step, heat, climate: climate(heat), moment: main, extra, pitch, tension: tension && !boring, boring, reds: [...reds] });
  }
  return out;
}

function finalMoment(match, h, a, eloGap, goals) {
  const pens = match.result?.pens;
  if (pens) return moment('penalesGana');
  if (goals >= 9) return moment('historico');
  const winner = h > a ? 0 : a > h ? 1 : null;
  if (winner != null && (winner === 0 ? -eloGap : eloGap) >= UPSET_ELO) return moment('batacazo');
  if (goals === 0) return moment('olvido');
  return null;
}

// Etiquetas de un partido ya jugado, para el resumen de la fecha (de la más jugosa a la menos).
export function matchHighlights(match, steps, opts) {
  const line = dramaTimeline(match, steps, opts);
  const kinds = new Set(line.flatMap((x) => [x.moment?.kind, ...x.extra.map((e) => e.kind)]).filter(Boolean));
  const goals = (match.result?.home ?? 0) + (match.result?.away ?? 0);
  const diff = Math.abs((match.result?.home ?? 0) - (match.result?.away ?? 0));
  const tags = [];
  if (kinds.has('epica') || kinds.has('vuelta')) tags.push({ kind: 'remontada', icon: '⬆️', label: 'Remontada', score: 90 });
  if (kinds.has('horaGana') || kinds.has('horaEmpata')) tags.push({ kind: 'hora', icon: '⏱️', label: 'Sobre la hora', score: 80 });
  if (kinds.has('batacazo')) tags.push({ kind: 'batacazo', icon: '💥', label: 'Batacazo', score: 75 });
  if (goals >= 5) tags.push({ kind: 'partidazo', icon: '🔥', label: 'Partidazo', score: 60 + goals });
  if (diff >= 4) tags.push({ kind: 'goleada', icon: '🎯', label: 'Goleada', score: 50 + diff });
  if (kinds.has('hattrick')) tags.push({ kind: 'hattrick', icon: '🎩', label: 'Hat-trick', score: 45 });
  if (match.result?.pens) tags.push({ kind: 'penales', icon: '🧤', label: 'Por penales', score: 40 });
  if (goals === 0) tags.push({ kind: 'aburrido', icon: '😴', label: '0-0 aburrido', score: 10 });
  return tags.sort((x, y) => y.score - x.score);
}
