// Sonidos de interfaz sintetizados con Web Audio: no hay archivos de audio que cargar.
// Todo es opcional: si el navegador no soporta audio o el usuario lo apaga, no pasa nada.

const cfg = { enabled: true, volume: 0.6, hover: false };
let ctx = null;
let master = null;
let noiseBuf = null;
let lastPlay = {};

function audio() {
  if (!cfg.enabled) return null;
  if (!ctx) {
    const Ctor = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      master = ctx.createGain();
      master.connect(ctx.destination);
    } catch {
      return null;
    }
  }
  master.gain.value = Math.max(0, Math.min(1, cfg.volume)) * 0.55;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

// Una nota: oscilador con envolvente rápida. f2 = frecuencia final (deslizamiento).
function tone({ f, f2 = null, t = 0, d = 0.12, type = 'sine', v = 0.4, a = 0.005 }) {
  const c = ctx;
  const t0 = c.currentTime + t;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, t0);
  if (f2) osc.frequency.exponentialRampToValueAtTime(f2, t0 + d);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(v, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + d + 0.03);
}

// Ruido filtrado con barrido de frecuencia (whoosh, golpes, aplausos).
function noise({ t = 0, d = 0.2, v = 0.25, from = 400, to = 3000, q = 0.9 }) {
  const c = ctx;
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const t0 = c.currentTime + t;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, t0);
  filter.frequency.exponentialRampToValueAtTime(to, t0 + d);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(v, t0 + d * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  src.connect(filter).connect(g).connect(master);
  src.start(t0);
  src.stop(t0 + d + 0.05);
}

const notes = (freqs, { step = 0.07, d = 0.16, type = 'triangle', v = 0.3, t = 0 } = {}) =>
  freqs.forEach((f, i) => tone({ f, t: t + i * step, d, type, v }));

const SOUNDS = {
  click: () => tone({ f: 700, f2: 480, d: 0.05, type: 'triangle', v: 0.3 }),
  hover: () => tone({ f: 980, d: 0.025, v: 0.07 }),
  nav: () => {
    noise({ d: 0.14, v: 0.12, from: 300, to: 2600 });
    tone({ f: 360, f2: 540, d: 0.1, type: 'triangle', v: 0.14 });
  },
  open: () => tone({ f: 420, f2: 760, d: 0.12, type: 'triangle', v: 0.22 }),
  close: () => tone({ f: 620, f2: 320, d: 0.1, type: 'triangle', v: 0.18 }),
  confirm: () => {
    tone({ f: 880, d: 0.12, v: 0.28 });
    tone({ f: 1320, t: 0.06, d: 0.14, v: 0.22 });
  },
  success: () => notes([523, 659, 784], { step: 0.07, d: 0.18, v: 0.28 }),
  error: () => {
    tone({ f: 190, d: 0.16, type: 'square', v: 0.2 });
    tone({ f: 140, t: 0.13, d: 0.22, type: 'square', v: 0.2 });
  },
  create: () => {
    noise({ d: 0.22, v: 0.14, from: 200, to: 3200 });
    notes([523, 659, 784, 1047], { step: 0.09, d: 0.2, v: 0.3, t: 0.05 });
    [523, 659, 784, 1047].forEach((f) => tone({ f, t: 0.45, d: 0.7, v: 0.12 }));
  },
  newgame: () => {
    noise({ d: 0.3, v: 0.14, from: 150, to: 3600 });
    notes([392, 523, 659, 784, 1047], { step: 0.09, d: 0.22, v: 0.3, t: 0.05 });
    [392, 523, 659, 784].forEach((f) => tone({ f, t: 0.55, d: 0.8, v: 0.12 }));
  },
  sign: () => {
    noise({ d: 0.25, v: 0.2, from: 150, to: 3200 });
    tone({ f: 95, f2: 45, t: 0.22, d: 0.22, v: 0.6 });
    noise({ t: 0.22, d: 0.08, v: 0.22, from: 3000, to: 6000, q: 0.4 });
    notes([1047, 1319, 1568], { step: 0.09, d: 0.4, type: 'sine', v: 0.2, t: 0.32 });
  },
  transfer: () => {
    noise({ d: 0.25, v: 0.18, from: 200, to: 3600 });
    notes([659, 880, 1175], { step: 0.1, d: 0.24, v: 0.24, t: 0.16 });
  },
  release: () => tone({ f: 520, f2: 240, d: 0.28, type: 'sawtooth', v: 0.16 }),
  delete: () => tone({ f: 300, f2: 80, d: 0.32, type: 'sawtooth', v: 0.18 }),
  achievement: () => {
    notes([784, 988, 1175, 1568], { step: 0.08, d: 0.22, v: 0.26 });
    tone({ f: 2093, t: 0.36, d: 0.6, v: 0.12 });
    tone({ f: 2637, t: 0.42, d: 0.5, v: 0.08 });
  },
  reveal: () => {
    tone({ f: 520, f2: 880, d: 0.09, type: 'triangle', v: 0.26 });
    tone({ f: 1320, t: 0.07, d: 0.08, v: 0.12 });
  },
  stadiumWhistle: () => {
    tone({ f: 2220, f2: 2670, d: 0.19, type: 'triangle', v: 0.13 });
    tone({ f: 2490, f2: 2140, t: 0.21, d: 0.09, v: 0.13 });
  },
  // pitch: semitonos hacia arriba (cada gol del partido suena más agudo); heat: 0-100, alarga y sube el rugido.
  stadiumGoal: ({ pitch = 0, heat = 40 } = {}) => {
    const k = 2 ** (pitch / 12);
    const roar = 0.62 + heat * 0.007;
    noise({ d: roar, v: 0.22 + heat * 0.0015, from: 520 * k, to: 1480 * k, q: 0.5 });
    tone({ f: 100 * k, f2: 54 * k, d: 0.23, v: 0.48 });
    notes([349, 466, 587, 698].map((f) => f * k), { step: 0.055, d: 0.26, v: 0.25 });
    if (pitch >= 5) notes([1397, 1760].map((f) => f * k), { step: 0.06, d: 0.3, v: 0.1, t: 0.25 });
  },
  // Momento grande: remontada, sobre la hora, lluvia de goles.
  stadiumBig: ({ pitch = 0 } = {}) => {
    const k = 2 ** (Math.min(pitch, 7) / 12);
    noise({ d: 1.1, v: 0.2, from: 300, to: 4200, q: 0.4 });
    notes([523, 659, 784, 1047, 1319].map((f) => f * k), { step: 0.07, d: 0.3, v: 0.22, type: 'sawtooth', t: 0.05 });
    tone({ f: 1047 * k, t: 0.42, d: 0.7, v: 0.12 });
  },
  stadiumHeart: () => {
    tone({ f: 62, f2: 44, d: 0.12, v: 0.5 });
    tone({ f: 58, f2: 40, t: 0.17, d: 0.14, v: 0.38 });
  },
  stadiumCrickets: () => {
    for (let i = 0; i < 6; i++) tone({ f: 4300 + (i % 2) * 120, t: (i % 3) * 0.05 + Math.floor(i / 3) * 0.42, d: 0.035, v: 0.045, type: 'triangle' });
  },
  stadiumYawn: () => {
    tone({ f: 330, f2: 170, d: 0.85, type: 'triangle', v: 0.1 });
    noise({ d: 0.9, v: 0.05, from: 260, to: 180, q: 1.2 });
  },
  stadiumUpset: () => {
    tone({ f: 300, f2: 1200, d: 0.35, type: 'sawtooth', v: 0.13 });
    notes([1175, 1480, 1760], { step: 0.08, d: 0.25, v: 0.16, t: 0.3 });
  },
  stadiumFinalCold: () => notes([440, 392, 330], { step: 0.16, d: 0.3, v: 0.1 }),
  stadiumYellow: () => tone({ f: 1560, f2: 1320, d: 0.13, type: 'triangle', v: 0.17 }),
  stadiumRed: () => notes([380, 250, 175], { step: 0.065, d: 0.19, v: 0.20 }),
  stadiumKick: () => {
    tone({ f: 170, f2: 70, d: 0.13, v: 0.34 });
    noise({ d: 0.18, from: 650, to: 360, v: 0.13 });
  },
  stadiumFinal: () => notes([2093, 2093, 1568], { step: 0.09, d: 0.19, v: 0.13 }),
  on: () => notes([660, 990], { step: 0.05, d: 0.1, v: 0.25 }),
  off: () => notes([660, 440], { step: 0.05, d: 0.1, v: 0.22 }),
};

// ---------- Ambiente de tribuna ----------
// Un murmullo continuo que sube y baja con la temperatura del partido (0-100) y explota con cada gol.
let crowd = null;
function crowdNodes() {
  const c = audio();
  if (!c) return null;
  if (crowd) return crowd;
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const band = c.createBiquadFilter();
  band.type = 'bandpass'; band.frequency.value = 700; band.Q.value = 0.6;
  const low = c.createBiquadFilter();
  low.type = 'lowpass'; low.frequency.value = 1800;
  // Un vaivén lento para que suene a gente y no a ruido.
  const lfo = c.createOscillator(), lfoGain = c.createGain();
  lfo.frequency.value = 0.35; lfoGain.gain.value = 0.012;
  const gain = c.createGain();
  gain.gain.value = 0.0001;
  lfo.connect(lfoGain).connect(gain.gain);
  src.connect(band).connect(low).connect(gain).connect(master);
  src.start(); lfo.start();
  crowd = { c, src, lfo, gain, band, level: 0 };
  return crowd;
}
const crowdLevel = (heat) => 0.012 + Math.max(0, Math.min(100, heat)) * 0.0011;

export const ambience = {
  start(heat = 30) {
    const n = crowdNodes();
    if (!n) return;
    const t = n.c.currentTime;
    n.gain.gain.cancelScheduledValues(t);
    n.gain.gain.setValueAtTime(Math.max(0.0001, n.gain.gain.value), t);
    n.gain.gain.linearRampToValueAtTime(crowdLevel(heat), t + 0.6);
  },
  set(heat) {
    if (!crowd) return;
    const t = crowd.c.currentTime;
    crowd.gain.gain.cancelScheduledValues(t);
    crowd.gain.gain.setValueAtTime(crowd.gain.gain.value, t);
    crowd.gain.gain.linearRampToValueAtTime(crowdLevel(heat), t + 0.5);
    crowd.band.frequency.linearRampToValueAtTime(600 + heat * 4, t + 0.5);
  },
  // Explosión de la tribuna: sube fuerte y vuelve a su nivel.
  surge(heat = 50, strength = 1) {
    if (!crowd) return;
    const t = crowd.c.currentTime, g = crowd.gain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(Math.min(0.3, crowdLevel(heat) * (2.2 + strength)), t + 0.12);
    g.linearRampToValueAtTime(crowdLevel(heat), t + 1.4 + strength * 0.4);
  },
  stop() {
    if (!crowd) return;
    const n = crowd;
    crowd = null;
    const t = n.c.currentTime;
    n.gain.gain.cancelScheduledValues(t);
    n.gain.gain.setValueAtTime(n.gain.gain.value, t);
    n.gain.gain.linearRampToValueAtTime(0.0001, t + 0.7);
    setTimeout(() => { try { n.src.stop(); n.lfo.stop(); } catch { /* ya parado */ } }, 900);
  },
};

export const sfx = {
  configure(opts) {
    Object.assign(cfg, opts);
    if (master) master.gain.value = cfg.enabled ? Math.max(0, Math.min(1, cfg.volume)) * 0.55 : 0;
  },
  get enabled() {
    return cfg.enabled;
  },
  // Sonido de prueba incluso si estaba apagado el de pasar el cursor.
  play(name, opts) {
    if (name === 'hover' && !cfg.hover) return;
    const now = performance.now();
    if (lastPlay[name] && now - lastPlay[name] < 35) return; // evita ráfagas
    lastPlay[name] = now;
    const play = SOUNDS[name];
    if (!play || !audio()) return;
    try {
      play(opts);
    } catch {
      /* el audio nunca debe romper la app */
    }
  },
};
