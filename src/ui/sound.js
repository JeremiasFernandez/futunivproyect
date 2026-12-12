// Sonidos de interfaz sintetizados con Web Audio: no hay archivos de audio que cargar.
// Todo es opcional: si el navegador no soporta audio o el usuario lo apaga, no pasa nada.

const cfg = { enabled: true, volume: 0.6, hover: false };
let ctx = null;
let master = null;
let reverbIn = null;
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
      // Limitador al final: si suenan muchas cosas juntas (gol + tribuna + festejo) no satura.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -8; limiter.knee.value = 6; limiter.ratio.value = 12;
      limiter.attack.value = 0.003; limiter.release.value = 0.2;
      master.connect(limiter).connect(ctx.destination);
    } catch {
      return null;
    }
  }
  master.gain.value = Math.max(0, Math.min(1, cfg.volume)) * 0.55;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

// ---------- Piezas de sonido ----------
// Lo que hace que se sientan "de verdad":
//  · reverberación (los del estadio suenan en un lugar grande; los de interfaz, en un cuarto chico);
//  · estéreo (la tribuna rodea, el pase va de un lado al otro);
//  · variación (dos clics o dos goles seguidos nunca suenan idénticos);
//  · timbres más ricos: campanitas con armónicos, silbato con trino, rugido en capas, bocinas.
const vary = (a) => 1 + (Math.random() * 2 - 1) * a;

function makeNoise(c) {
  const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
let noiseBufB = null;

// Reverb: una "respuesta" de ruido que se apaga de a poco, distinta en cada oído.
function reverb() {
  if (reverbIn) return reverbIn;
  const c = ctx, len = Math.floor(c.sampleRate * 2.4);
  const ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2;
  }
  const conv = c.createConvolver();
  conv.buffer = ir;
  const tone = c.createBiquadFilter();
  tone.type = 'lowpass'; tone.frequency.value = 5200;
  const wet = c.createGain();
  wet.gain.value = 0.55;
  conv.connect(tone).connect(wet).connect(master);
  reverbIn = conv;
  return conv;
}

// Nivel de cada sonido, medido para que todos peguen parecido (el estéreo y la reverb reparten la energía;
// los silbatos largos, en cambio, se sienten más fuertes de lo que miden).
const LEVEL = { click: 1.9, hover: 2.2, nav: 1.8, error: 1.4, on: 1.35, off: 1.35, reveal: 1.65, create: 1.6, newgame: 1.6, sign: 1.5,
  release: 1.2, stadiumKick: 1.5, stadiumGoal: 1.8, stadiumBig: 1.7, stadiumHeart: 1.5, stadiumWhistle: 0.6, stadiumFinal: 0.6,
  stadiumFinalCold: 0.6, stadiumYellow: 0.5, stadiumRed: 0.9, stadiumCrickets: 1.1, stadiumYawn: 3 };
let level = 1;
function playSound(name, opts) {
  level = LEVEL[name] ?? 1;
  try { SOUNDS[name](opts); } finally { level = 1; }
}

// Salida de una voz: paneo (de -1 izquierda a 1 derecha) y cuánto manda a la reverb.
function voiceOut(t0, { pan = 0, panTo = null, rv = 0, d = 0.2 } = {}) {
  const c = ctx;
  const g = c.createGain();
  g.gain.value = level;
  let node = g;
  if (c.createStereoPanner) {
    const p = c.createStereoPanner();
    p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t0);
    if (panTo !== null) p.pan.linearRampToValueAtTime(Math.max(-1, Math.min(1, panTo)), t0 + d);
    g.connect(p);
    node = p;
  }
  node.connect(master);
  if (rv) {
    const send = c.createGain();
    send.gain.value = rv;
    node.connect(send).connect(reverb());
  }
  return g;
}

// Una nota con envolvente, deslizamiento, filtro opcional (lp) y detune al azar.
function tone2({ f, f2 = null, t = 0, d = 0.12, type = 'sine', v = 0.3, a = 0.004, lp = 0, pan = 0, panTo = null, rv = 0, jitter = 0.012 }) {
  const c = ctx;
  const t0 = c.currentTime + t;
  const k = vary(jitter);
  const osc = c.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f * k, t0);
  if (f2) osc.frequency.exponentialRampToValueAtTime(f2 * k, t0 + d);
  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(v * vary(0.08), t0 + a);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  let head = osc;
  if (lp) {
    const f1 = c.createBiquadFilter();
    f1.type = 'lowpass'; f1.frequency.value = lp; f1.Q.value = 0.5;
    head.connect(f1);
    head = f1;
  }
  head.connect(env).connect(voiceOut(t0, { pan, panTo, rv, d }));
  osc.start(t0);
  osc.stop(t0 + d + 0.05);
}

// Campanita: fundamental + armónicos inarmónicos que se apagan antes. Es lo que hace "brillar" un festejo.
function bell({ f, t = 0, d = 0.6, v = 0.2, pan = 0, rv = 0.25 }) {
  tone2({ f, t, d, v, pan, rv, a: 0.003 });
  tone2({ f: f * 2.76, t, d: d * 0.45, v: v * 0.32, pan, rv, a: 0.002 });
  tone2({ f: f * 5.4, t, d: d * 0.22, v: v * 0.12, pan, rv, a: 0.002 });
}
const bells = (freqs, { step = 0.08, t = 0, d = 0.6, v = 0.18, rv = 0.3, spread = 0.35 } = {}) =>
  freqs.forEach((f, i) => bell({ f, t: t + i * step, d, v, rv, pan: freqs.length > 1 ? (i / (freqs.length - 1) - 0.5) * spread * 2 : 0 }));

// Ruido filtrado con barrido, ataque y paneo (whoosh, papel, tribuna, golpes).
function noise2({ t = 0, d = 0.2, v = 0.2, from = 400, to = 3000, q = 0.8, type = 'bandpass', attack = 0.3, pan = 0, panTo = null, rv = 0, buf = 0 }) {
  const c = ctx;
  if (!noiseBuf) noiseBuf = makeNoise(c);
  if (!noiseBufB) noiseBufB = makeNoise(c);
  const t0 = c.currentTime + t;
  const src = c.createBufferSource();
  src.buffer = buf ? noiseBufB : noiseBuf;
  src.loop = true;
  const filter = c.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, t0);
  filter.frequency.exponentialRampToValueAtTime(to, t0 + d);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(v * vary(0.1), t0 + Math.max(0.004, d * attack));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  src.connect(filter).connect(g).connect(voiceOut(t0, { pan, panTo, rv, d }));
  src.start(t0, Math.random() * 1.5);
  src.stop(t0 + d + 0.05);
}

// Silbato de árbitro: dos tonos muy cerca (el "batido"), el trino de la bolita y el soplido de aire.
function whistle({ t = 0, d = 0.3, v = 0.1, rv = 0.35 }) {
  const c = ctx;
  const t0 = c.currentTime + t;
  const base = 2850 * vary(0.02);
  const out = voiceOut(t0, { rv, d, pan: (Math.random() - 0.5) * 0.2 });
  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(v, t0 + 0.018);
  env.gain.setValueAtTime(v, t0 + Math.max(0.03, d - 0.05));
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  env.connect(out);
  const trill = c.createOscillator(), depth = c.createGain();
  trill.frequency.value = 26 + Math.random() * 6;
  depth.gain.value = 70;
  trill.connect(depth);
  for (const ratio of [1, 1.032]) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(base * ratio * 0.97, t0);
    o.frequency.exponentialRampToValueAtTime(base * ratio, t0 + 0.03);
    depth.connect(o.frequency);
    o.connect(env);
    o.start(t0); o.stop(t0 + d + 0.05);
  }
  trill.start(t0); trill.stop(t0 + d + 0.05);
  noise2({ t, d, v: v * 0.35, from: 3200, to: 3000, q: 3, attack: 0.08, rv });
}

// Rugido de tribuna: tres capas de gente (graves, voces, gritos agudos) abiertas en estéreo.
function roar({ t = 0, d = 2, v = 0.16, rise = 0.12 }) {
  const layers = [[320, 0.9, -0.65, 0], [850, 0.7, 0.05, 1], [1900, 0.8, 0.6, 0]];
  for (const [f, q, pan, buf] of layers) {
    noise2({ t, d: d * vary(0.08), v: v * (f > 1500 ? 0.55 : 1), from: f * 0.8, to: f * 1.15, q, attack: rise / d, pan, rv: 0.4, buf });
  }
}

// Golpe grave (pelota, sello, bombo): cae de tono rapidísimo.
function thump({ t = 0, f = 110, v = 0.4, rv = 0.15, d = 0.18 }) {
  tone2({ f, f2: f * 0.42, t, d, v, a: 0.002, rv, jitter: 0.03 });
  noise2({ t, d: 0.035, v: v * 0.25, from: 1800, to: 900, q: 0.7, attack: 0.05 });
}

// Bocina de estadio / bronces: dos serruchos desafinados apenas, con el filtro que se abre.
function horn({ f, t = 0, d = 0.35, v = 0.06, pan = 0, rv = 0.35 }) {
  tone2({ f, t, d, v, type: 'sawtooth', a: 0.03, lp: 1500, pan: pan - 0.15, rv, jitter: 0.004 });
  tone2({ f: f * 1.006, t, d, v, type: 'sawtooth', a: 0.03, lp: 1500, pan: pan + 0.15, rv, jitter: 0.004 });
}

// Colchón: un acorde suave y largo que deja "aire" detrás de los festejos.
const pad = (freqs, { t = 0, d = 1.2, v = 0.04, rv = 0.55 } = {}) =>
  freqs.forEach((f, i) => tone2({ f, t, d, v, type: 'sawtooth', a: 0.12, lp: 1100, rv, pan: (i % 2 ? 0.3 : -0.3) }));

const whoosh = (opts = {}) => noise2({ d: 0.3, v: 0.1, from: 250, to: 3600, q: 0.6, attack: 0.55, rv: 0.25, ...opts });

const SOUNDS = {
  click: () => {
    tone2({ f: 1150, f2: 620, d: 0.04, type: 'triangle', v: 0.22, rv: 0.04, jitter: 0.04 });
    noise2({ d: 0.018, v: 0.05, from: 5200, to: 4200, q: 1.4, attack: 0.1 });
  },
  hover: () => tone2({ f: 1750, d: 0.025, v: 0.045, jitter: 0.05 }),
  nav: () => {
    noise2({ d: 0.17, v: 0.085, from: 450, to: 3000, q: 0.7, attack: 0.45, pan: -0.25, panTo: 0.25, rv: 0.12 });
    tone2({ f: 520, f2: 780, d: 0.1, v: 0.1, rv: 0.1 });
  },
  open: () => {
    tone2({ f: 560, f2: 840, d: 0.07, v: 0.18 });
    tone2({ f: 840, f2: 1260, t: 0.045, d: 0.09, v: 0.13, rv: 0.2 });
  },
  close: () => {
    tone2({ f: 900, f2: 600, d: 0.07, v: 0.15 });
    tone2({ f: 600, f2: 420, t: 0.04, d: 0.09, v: 0.11, rv: 0.15 });
  },
  confirm: () => {
    bell({ f: 880, d: 0.5, v: 0.2, pan: -0.1 });
    bell({ f: 1320, t: 0.07, d: 0.6, v: 0.16, pan: 0.1 });
  },
  success: () => {
    bells([523, 659, 784], { step: 0.075, d: 0.7, v: 0.18 });
    bell({ f: 1568, t: 0.22, d: 0.9, v: 0.06, rv: 0.4 });
  },
  error: () => {
    tone2({ f: 240, f2: 200, d: 0.13, type: 'triangle', v: 0.22, lp: 1200 });
    tone2({ f: 180, f2: 150, t: 0.12, d: 0.22, type: 'triangle', v: 0.22, lp: 900, rv: 0.1 });
  },
  create: () => {
    whoosh();
    bells([523, 659, 784, 1047], { step: 0.085, t: 0.05, d: 0.8, v: 0.17, rv: 0.35 });
    pad([523, 659, 784], { t: 0.4, d: 1.2 });
  },
  newgame: () => {
    whoosh({ d: 0.4 });
    thump({ t: 0.05, f: 90, v: 0.35, rv: 0.3 });
    bells([392, 523, 659, 784, 1047], { step: 0.085, t: 0.08, d: 0.85, v: 0.17, rv: 0.4 });
    pad([392, 523, 659, 784], { t: 0.5, d: 1.6 });
    bells([2093, 2637], { step: 0.07, t: 0.62, d: 1, v: 0.05, rv: 0.5 });
  },
  sign: () => {
    noise2({ d: 0.2, v: 0.08, from: 1500, to: 5000, q: 0.6, attack: 0.5, pan: -0.3, panTo: 0.1 });
    thump({ t: 0.2, f: 130, v: 0.55, rv: 0.35 });
    noise2({ t: 0.2, d: 0.05, v: 0.15, from: 2600, to: 1200, q: 0.8, attack: 0.05 });
    bells([1047, 1319, 1568, 2093], { step: 0.07, t: 0.3, d: 0.7, v: 0.13, rv: 0.4 });
  },
  transfer: () => {
    noise2({ d: 0.35, v: 0.12, from: 250, to: 3600, q: 0.6, attack: 0.5, pan: -0.75, panTo: 0.75, rv: 0.25 });
    bells([659, 880, 1175], { step: 0.09, t: 0.18, d: 0.6, v: 0.16, rv: 0.3 });
  },
  release: () => tone2({ f: 520, f2: 260, d: 0.3, type: 'triangle', v: 0.15, lp: 1500, rv: 0.2, pan: 0.2, panTo: -0.3 }),
  delete: () => {
    noise2({ d: 0.28, v: 0.09, from: 2400, to: 300, q: 0.6, attack: 0.1 });
    tone2({ f: 300, f2: 90, d: 0.3, v: 0.18, rv: 0.1 });
  },
  achievement: () => {
    bells([784, 988, 1175, 1568], { step: 0.08, d: 0.9, v: 0.17, rv: 0.45 });
    bell({ f: 2093, t: 0.36, d: 1.2, v: 0.08, rv: 0.5, pan: -0.3 });
    bell({ f: 2637, t: 0.44, d: 1.1, v: 0.06, rv: 0.5, pan: 0.3 });
    pad([784, 988, 1175], { t: 0.3, d: 1.4 });
  },
  reveal: () => {
    tone2({ f: 600, f2: 1000, d: 0.07, v: 0.2 });
    bell({ f: 1320, t: 0.06, d: 0.4, v: 0.08, rv: 0.2 });
  },
  on: () => bells([660, 990], { step: 0.05, d: 0.3, v: 0.16, rv: 0.12 }),
  off: () => bells([660, 440], { step: 0.05, d: 0.3, v: 0.14, rv: 0.12 }),
  // Inicio: un pitazo corto y uno largo.
  stadiumWhistle: () => {
    whistle({ d: 0.13 });
    whistle({ t: 0.2, d: 0.48 });
  },
  stadiumGoal: ({ pitch = 0, heat = 40 } = {}) => {
    const k = 2 ** (pitch / 12);
    roar({ d: 2.2 + heat * 0.015, v: 0.15 + heat * 0.0012 });
    thump({ f: 100 * k, v: 0.5, rv: 0.3, d: 0.25 });
    [349, 466, 587, 698].forEach((f, i) => horn({ f: f * k, t: 0.04 + i * 0.05, d: 0.4, v: 0.055, pan: (i - 1.5) * 0.2 }));
    if (pitch >= 5) bells([1397, 1760].map((f) => f * k), { step: 0.06, t: 0.25, d: 0.8, v: 0.08, rv: 0.45 });
  },
  stadiumBig: ({ pitch = 0 } = {}) => {
    const k = 2 ** (Math.min(pitch, 7) / 12);
    roar({ d: 2.8, v: 0.18, rise: 0.25 });
    [523, 659, 784, 1047, 1319].forEach((f, i) => horn({ f: f * k, t: 0.05 + i * 0.07, d: 0.45, v: 0.05, pan: (i - 2) * 0.2 }));
    bell({ f: 1047 * k, t: 0.42, d: 1.1, v: 0.09, rv: 0.55 });
  },
  stadiumHeart: () => {
    tone2({ f: 62, f2: 44, d: 0.14, v: 0.5, lp: 300, rv: 0.08, jitter: 0.02 });
    tone2({ f: 58, f2: 40, t: 0.17, d: 0.16, v: 0.38, lp: 300, rv: 0.08, jitter: 0.02 });
  },
  stadiumCrickets: () => {
    for (let i = 0; i < 6; i++) tone2({ f: 4300 + (i % 2) * 120, t: (i % 3) * 0.05 + Math.floor(i / 3) * 0.42, d: 0.035, v: 0.04, type: 'triangle', pan: 0.6, rv: 0.2 });
  },
  // "Aaaay…": la tribuna se desinfla (dos formantes de voz que bajan).
  stadiumYawn: () => {
    noise2({ d: 1.1, v: 0.08, from: 700, to: 360, q: 3, attack: 0.25, rv: 0.4, pan: -0.3 });
    noise2({ d: 1.0, v: 0.045, from: 1250, to: 820, q: 4, attack: 0.25, rv: 0.4, pan: 0.3, buf: 1 });
  },
  // "¡Uuuuh!": la tribuna no lo puede creer, y después explota.
  stadiumUpset: () => {
    noise2({ d: 0.75, v: 0.12, from: 420, to: 1050, q: 2.5, attack: 0.6, rv: 0.35 });
    roar({ t: 0.35, d: 1.8, v: 0.11 });
    bells([1175, 1480, 1760], { step: 0.08, t: 0.4, d: 0.6, v: 0.12, rv: 0.4 });
  },
  // Final: corto, corto, largo. Y la gente que aplaude.
  stadiumFinal: () => {
    whistle({ d: 0.14 });
    whistle({ t: 0.24, d: 0.14 });
    whistle({ t: 0.48, d: 0.75 });
    roar({ t: 0.5, d: 1.8, v: 0.07, rise: 0.4 });
  },
  stadiumFinalCold: () => {
    whistle({ d: 0.14, v: 0.07 });
    whistle({ t: 0.24, d: 0.14, v: 0.07 });
    whistle({ t: 0.48, d: 0.7, v: 0.07 });
    [440, 392, 330].forEach((f, i) => tone2({ f, t: 0.6 + i * 0.16, d: 0.35, type: 'triangle', v: 0.08, lp: 1400, rv: 0.3 }));
  },
  stadiumYellow: () => {
    whistle({ d: 0.2, v: 0.09 });
    noise2({ t: 0.22, d: 0.03, v: 0.12, from: 4200, to: 3000, q: 1, attack: 0.1 });
  },
  // Roja: pitazo largo y la tribuna que silba bajito.
  stadiumRed: () => {
    whistle({ d: 0.42, v: 0.1 });
    noise2({ t: 0.35, d: 1.2, v: 0.09, from: 320, to: 250, q: 2, attack: 0.3, rv: 0.4, pan: -0.4 });
    [380, 250, 175].forEach((f, i) => tone2({ f, t: 0.45 + i * 0.065, d: 0.22, type: 'triangle', v: 0.16, lp: 900, rv: 0.2 }));
  },
  stadiumKick: () => thump({ f: 150, v: 0.32, d: 0.11, rv: 0.12 }),
};

// ---------- Ambiente de tribuna ----------
// Un murmullo continuo que sube y baja con la temperatura del partido (0-100) y explota con cada gol.
let crowd = null;
function crowdNodes() {
  const c = audio();
  if (!c) return null;
  if (crowd) return crowd;
  if (!noiseBuf) noiseBuf = makeNoise(c);
  if (!noiseBufB) noiseBufB = makeNoise(c);
  const gain = c.createGain();
  gain.gain.value = 0.0001;
  gain.connect(master);
  // Dos tribunas, una en cada oído, con su propio vaivén y un poco de reverb de estadio.
  const sides = [[noiseBuf, 650, -0.55, 0.31], [noiseBufB, 820, 0.55, 0.43]];
  const srcs = [], lfos = [], bands = [];
  for (const [buf, f, pan, rate] of sides) {
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const band = c.createBiquadFilter();
    band.type = 'bandpass'; band.frequency.value = f; band.Q.value = 0.5;
    const low = c.createBiquadFilter();
    low.type = 'lowpass'; low.frequency.value = 2200;
    // Un vaivén lento para que suene a gente y no a ruido.
    const side = c.createGain();
    const lfo = c.createOscillator(), lfoGain = c.createGain();
    lfo.frequency.value = rate; lfoGain.gain.value = 0.25;
    side.gain.value = 0.75;
    lfo.connect(lfoGain).connect(side.gain);
    let tail = src.connect(band).connect(low).connect(side);
    if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; tail = tail.connect(p); }
    tail.connect(gain);
    src.start(0, Math.random() * 1.5); lfo.start();
    srcs.push(src); lfos.push(lfo); bands.push(band);
  }
  const send = c.createGain();
  send.gain.value = 0.25;
  gain.connect(send).connect(reverb());
  crowd = { c, srcs, lfos, gain, bands, level: 0 };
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
    crowd.bands.forEach((b, i) => b.frequency.linearRampToValueAtTime((600 + heat * 4) * (i ? 1.25 : 1), t + 0.5));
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
    setTimeout(() => { try { n.srcs.forEach((x) => x.stop()); n.lfos.forEach((x) => x.stop()); } catch { /* ya parado */ } }, 900);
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
    if (!SOUNDS[name] || !audio()) return;
    try {
      playSound(name, opts);
    } catch {
      /* el audio nunca debe romper la app */
    }
  },
};
