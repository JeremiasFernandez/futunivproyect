import { h } from './dom.js';
import { sfx } from './sound.js';
import { motion } from './settings.js';
import { icon } from './icons.js';
import { toast } from './dom.js';

const COLORS = ['#FFC928', '#26C469', '#4CB8FF', '#FF4B5C', '#9B7BFF', '#FFFFFF', '#FF9F43'];
let current = null;

// Confeti liviano: un canvas, ~90 partículas, ~1.6 segundos. Se frena solo y no bloquea clics.
export function confetti(durationMs = 1700) {
  const canvas = h('canvas', { class: 'confetti', 'aria-hidden': 'true' });
  const dpr = 1; // a resolución CSS: en celulares con pantallas densas el doble de píxeles trababa la animación
  const W = (canvas.width = window.innerWidth * dpr);
  const H = (canvas.height = window.innerHeight * dpr);
  document.body.append(canvas);
  const g = canvas.getContext('2d');
  const count = window.innerWidth < 700 ? 60 : 90;
  const parts = Array.from({ length: count }, () => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.5;
    const speed = (8 + Math.random() * 11) * dpr;
    return { x: W / 2, y: H * 0.46, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, w: (6 + Math.random() * 7) * dpr, h: (4 + Math.random() * 6) * dpr, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: COLORS[(Math.random() * COLORS.length) | 0] };
  });
  const start = performance.now();
  let raf = 0;
  const frame = (now) => {
    const t = now - start;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    const fade = Math.max(0, Math.min(1, (durationMs - t) / 500));
    g.globalAlpha = fade;
    for (const p of parts) {
      p.vy += 0.45 * dpr;
      p.vx *= 0.992;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      const cos = Math.cos(p.r), sin = Math.sin(p.r);
      g.setTransform(cos, sin, -sin, cos, p.x, p.y);
      g.fillStyle = p.c;
      g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (t < durationMs) raf = requestAnimationFrame(frame);
    else canvas.remove();
  };
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    canvas.remove();
  };
}

// Rayos del festejo: se dibujan una sola vez en una imagen chica y después solo se rota la imagen.
// (Un degradé cónico gigante con máscara se volvía a pintar en cada cuadro y trababa los celulares).
const raysCache = new Map();
function raysImage(rgb) {
  if (raysCache.has(rgb)) return raysCache.get(rgb);
  let url = '';
  try {
    const S = 512, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = `rgba(${rgb}, 0.26)`;
    const step = (15 * Math.PI) / 180, wedge = (7 * Math.PI) / 180;
    for (let a = 0; a < Math.PI * 2; a += step) {
      g.beginPath();
      g.moveTo(S / 2, S / 2);
      g.arc(S / 2, S / 2, S * 0.75, a, a + wedge);
      g.closePath();
      g.fill();
    }
    g.globalCompositeOperation = 'destination-in';
    const fade = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    fade.addColorStop(0, '#000');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fade;
    g.fillRect(0, 0, S, S);
    url = c.toDataURL('image/png');
  } catch { /* sin canvas: sin rayos */ }
  raysCache.set(rgb, url);
  return url;
}

// Momento especial a pantalla completa (crear club, fichajes, universo nuevo...). Se cierra solo o con un toque.
export function celebrate({ kicker = '', title, subtitle = '', visual = null, sound = 'create', tone = 'gold', championship = false, rays = true, onClosed }) {
  if (current) current.dismiss();
  sfx.play(sound);
  const mode = motion();
  if (mode === 'off' && !championship) {
    toast(subtitle ? `${title} · ${subtitle}` : title, 'ok', { sound: null });
    if (onClosed) setTimeout(onClosed, 600);
    return;
  }
  let stopConfetti = null;
  let timer = 0;
  const onKey = (e) => e.key === 'Escape' && dismiss();
  const overlay = h(
    'div',
    { class: `celebrate celebrate-${tone}${championship ? ' championship' : ''}`, role: championship ? 'dialog' : 'status', 'aria-label': championship ? 'Celebración del campeón' : null, 'aria-live': 'polite', onclick: () => dismiss() },
    mode === 'full' && rays ? h('div', { class: 'celebrate-rays', 'aria-hidden': 'true', style: `background-image:url(${raysImage(tone === 'sky' ? '76, 184, 255' : '255, 201, 40')})` }) : null,
    h('div', { class: 'celebrate-card' }, visual ? h('div', { class: 'celebrate-visual' }, visual) : null, kicker ? h('p', { class: 'celebrate-kicker' }, kicker) : null, h('h2', { class: 'celebrate-title' }, title), subtitle ? h('p', { class: 'celebrate-sub' }, subtitle) : null),
  );
  const previousFocus = document.activeElement;
  const close = championship ? h('button',{class:'btn btn-primary',type:'button'},'Continuar') : null;
  if (close) overlay.querySelector('.celebrate-card').append(close);
  function dismiss() {
    if (current?.dismiss !== dismiss) return;
    current = null;
    clearTimeout(timer);
    if (championship && previousFocus?.isConnected) previousFocus.focus();
    document.removeEventListener('keydown', onKey);
    if (stopConfetti) stopConfetti();
    overlay.classList.add('is-leaving');
    setTimeout(() => { overlay.remove(); onClosed?.(); }, 240);
  }
  current = { dismiss };
  document.body.append(overlay);
  document.addEventListener('keydown', onKey);
  if (mode === 'full') stopConfetti = confetti();
  if (close) close.focus();
  if (!championship) timer = setTimeout(dismiss, mode === 'full' ? 2300 : 1500);
}

// Logro: tarjeta que baja desde arriba con brillo y sonido.
export function achievement({ title, text = '' }) {
  sfx.play('achievement');
  let host = document.getElementById('achievements');
  if (!host) {
    host = h('div', { id: 'achievements', 'aria-live': 'polite' });
    document.body.append(host);
  }
  const card = h('div', { class: 'achievement', role: 'status' }, h('div', { class: 'achievement-icon' }, icon('trophy', 26)), h('div', null, h('p', { class: 'achievement-kicker' }, 'Logro desbloqueado'), h('p', { class: 'achievement-title' }, title), text ? h('p', { class: 'achievement-text' }, text) : null));
  host.append(card);
  while (host.children.length > 2) host.firstChild.remove();
  setTimeout(() => card.classList.add('is-leaving'), 4200);
  setTimeout(() => card.remove(), 4600);
}

// Inclinación 3D de las figuritas según el puntero (solo con animaciones completas y mouse).
let tiltRaf = 0;
export function initTilt() {
  if (!window.matchMedia || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  document.addEventListener('pointermove', (e) => {
    if (motion() !== 'full') return;
    const el = e.target.closest && e.target.closest('.tilt');
    if (!el) return;
    cancelAnimationFrame(tiltRaf);
    tiltRaf = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      el.style.setProperty('--ry', `${((px - 0.5) * 12).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${((0.5 - py) * 12).toFixed(2)}deg`);
      el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    });
  });
  document.addEventListener('pointerout', (e) => {
    const el = e.target.closest && e.target.closest('.tilt');
    if (el && !el.contains(e.relatedTarget)) {
      el.style.removeProperty('--ry');
      el.style.removeProperty('--rx');
    }
  });
}
