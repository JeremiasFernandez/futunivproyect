// Placas para compartir: dibuja una imagen cuadrada (1080×1080) con los resultados de
// una fecha o con la tabla de posiciones. Todo se dibuja en el navegador, sin servidor.
import { imageOf } from '../core/selectors.js';
import { automaticArt } from '../core/identityArt.js';
import { APP_NAME } from '../core/constants.js';

const S = 1080;
const PAD = 72;
const DISPLAY = "'Barlow Condensed', 'Arial Narrow', 'Roboto Condensed', sans-serif";
const BODY = "'Barlow', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const YELLOW = '#ffc928';
const TEXT = '#f3f6ff';
const DIM = '#a8b5d9';

// Carga una imagen sin "manchar" el canvas: los escudos por enlace se piden con CORS,
// y si el servidor no lo permite se usa el escudo automático del club.
function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.src = src;
  });
}

// Primero el escudo que puso el usuario; si no se puede dibujar, el automático.
async function loadCrest(state, team) {
  const own = team && imageOf(state, team);
  return (own && await loadImage(own)) || loadImage(automaticArt(team, true));
}

function ellipsize(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(cut + '…').width > maxWidth) cut = cut.slice(0, -1);
  return cut + '…';
}

// Dibuja un nombre achicando la letra antes de cortarlo con puntos suspensivos.
function fitName(ctx, text, maxWidth, size, weight = 600) {
  for (let f = size; f >= size * 0.68; f -= 1) {
    setFont(ctx, { size: f, weight });
    if (ctx.measureText(text).width <= maxWidth) return text;
  }
  return ellipsize(ctx, text, maxWidth);
}

function setFont(ctx, { size, weight = 400, italic = false, family = BODY, spacing = null }) {
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
  try { ctx.letterSpacing = spacing ? `${spacing}px` : '0px'; } catch { /* navegador sin letterSpacing */ }
}

function background(ctx) {
  const grad = ctx.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, '#16235a');
  grad.addColorStop(0.55, '#0a1230');
  grad.addColorStop(1, '#050a1c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  // Franjas diagonales suaves, como el fondo del juego.
  ctx.save();
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = '#ffffff';
  ctx.translate(S / 2, 0);
  ctx.rotate(-0.22);
  for (let i = -12; i < 12; i++) ctx.fillRect(i * 150, -S, 70, S * 3);
  ctx.restore();
}

function header(ctx, kicker, title) {
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = YELLOW;
  ctx.textAlign = 'left';
  setFont(ctx, { size: 30, weight: 700, family: DISPLAY, spacing: 5 });
  ctx.fillText(ellipsize(ctx, kicker.toUpperCase(), S - PAD * 2), PAD, 108);
  ctx.fillStyle = TEXT;
  setFont(ctx, { size: 86, weight: 800, italic: true, family: DISPLAY });
  ctx.fillText(ellipsize(ctx, title.toUpperCase(), S - PAD * 2), PAD, 196);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(PAD, 228, S - PAD * 2, 2);
}

function footer(ctx, universeName) {
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(PAD, S - 108, S - PAD * 2, 2);
  ctx.textAlign = 'left';
  ctx.fillStyle = DIM;
  setFont(ctx, { size: 28, weight: 600 });
  ctx.fillText(ellipsize(ctx, universeName, 620), PAD, S - 54);
  ctx.textAlign = 'right';
  ctx.fillStyle = YELLOW;
  setFont(ctx, { size: 38, weight: 800, italic: true, family: DISPLAY, spacing: 2 });
  ctx.fillText(APP_NAME.toUpperCase(), S - PAD, S - 50);
}

function drawCrest(ctx, img, x, y, size) {
  if (img) { ctx.drawImage(img, x, y, size, size); return; }
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.fill();
}

function newCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  return canvas;
}

// Comparte la imagen con el menú del celular; si no está, la descarga.
async function deliver(canvas, fileName) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('No se pudo generar la imagen.');
  const file = new File([blob], fileName, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'compartida';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelada';
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'descargada';
}

const safeName = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'placa';

async function ready() {
  try { await document.fonts?.ready; } catch { /* sin API de fuentes */ }
}

// Placa de una fecha: un renglón por partido, con escudos y marcador.
export async function placaFecha(state, { kicker, title, matches }) {
  await ready();
  const teams = matches.flatMap((m) => [state.teams.get(m.homeId), state.teams.get(m.awayId)]);
  const images = await Promise.all(teams.map((t) => loadCrest(state, t)));
  const canvas = newCanvas();
  const ctx = canvas.getContext('2d');
  background(ctx);
  header(ctx, kicker, title);

  const top = 268;
  const bottom = S - 150;
  const rowH = Math.min(118, (bottom - top) / Math.max(1, matches.length));
  const crestSize = Math.min(64, rowH - 26);
  matches.forEach((m, i) => {
    const y = top + rowH * i;
    const mid = y + rowH / 2;
    const home = state.teams.get(m.homeId);
    const away = state.teams.get(m.awayId);
    const r = m.result;
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(PAD, y + 4, S - PAD * 2, rowH - 8);

    drawCrest(ctx, images[i * 2], PAD + 18, mid - crestSize / 2, crestSize);
    drawCrest(ctx, images[i * 2 + 1], S - PAD - 18 - crestSize, mid - crestSize / 2, crestSize);

    const nameSize = Math.min(36, rowH * 0.33);
    ctx.textBaseline = 'middle';
    setFont(ctx, { size: nameSize, weight: 600 });
    const nameWidth = S / 2 - 86 - (PAD + 18 + crestSize + 18);
    ctx.textAlign = 'left';
    ctx.fillStyle = !r || r.home >= r.away ? TEXT : DIM;
    ctx.fillText(fitName(ctx, home?.name ?? '—', nameWidth, nameSize), PAD + 18 + crestSize + 18, mid);
    ctx.textAlign = 'right';
    ctx.fillStyle = !r || r.away >= r.home ? TEXT : DIM;
    ctx.fillText(fitName(ctx, away?.name ?? '—', nameWidth, nameSize), S - PAD - 18 - crestSize - 18, mid);

    ctx.textAlign = 'center';
    setFont(ctx, { size: Math.min(46, rowH * 0.42), weight: 800, italic: true, family: DISPLAY });
    ctx.fillStyle = r ? TEXT : DIM;
    ctx.fillText(r ? `${r.home} – ${r.away}` : 'vs', S / 2, mid);
    if (r?.pens) {
      setFont(ctx, { size: 20, weight: 600 });
      ctx.fillStyle = DIM;
      ctx.fillText(`pen. ${r.pens.home}–${r.pens.away}`, S / 2, mid + rowH * 0.3);
    }
  });

  footer(ctx, state.meta.name);
  return deliver(canvas, `${safeName(title)}.png`);
}

// Placa de la tabla: posición, escudo, nombre, PJ, DG y puntos.
export async function placaTabla(state, { kicker, title, rows }) {
  await ready();
  const images = await Promise.all(rows.map((r) => loadCrest(state, state.teams.get(r.teamId))));
  const canvas = newCanvas();
  const ctx = canvas.getContext('2d');
  background(ctx);
  header(ctx, kicker, title);

  const top = 300;
  const bottom = S - 150;
  const rowH = Math.min(68, (bottom - top) / Math.max(1, rows.length));
  const crestSize = Math.min(42, rowH - 16);
  const colPj = S - PAD - 250;
  const colDg = S - PAD - 140;
  const colPts = S - PAD - 18;

  ctx.textBaseline = 'middle';
  ctx.fillStyle = DIM;
  setFont(ctx, { size: 24, weight: 700, spacing: 2 });
  ctx.textAlign = 'right';
  ctx.fillText('PJ', colPj, top - 26);
  ctx.fillText('DG', colDg, top - 26);
  ctx.fillStyle = YELLOW;
  ctx.fillText('PTS', colPts, top - 26);

  rows.forEach((row, i) => {
    const y = top + rowH * i;
    const mid = y + rowH / 2;
    const leader = i === 0;
    ctx.fillStyle = leader ? 'rgba(255,201,40,0.16)' : i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(PAD, y + 2, S - PAD * 2, rowH - 4);

    ctx.textAlign = 'right';
    ctx.fillStyle = leader ? YELLOW : DIM;
    setFont(ctx, { size: Math.min(30, rowH * 0.42), weight: 800, italic: true, family: DISPLAY });
    ctx.fillText(String(i + 1), PAD + 52, mid);

    drawCrest(ctx, images[i], PAD + 70, mid - crestSize / 2, crestSize);

    ctx.textAlign = 'left';
    ctx.fillStyle = TEXT;
    const teamName = state.teams.get(row.teamId)?.name ?? row.name ?? '—';
    const nameX = PAD + 70 + crestSize + 16;
    ctx.fillText(fitName(ctx, teamName, colPj - nameX - 24, Math.min(30, rowH * 0.42)), nameX, mid);

    ctx.textAlign = 'right';
    ctx.fillStyle = DIM;
    setFont(ctx, { size: Math.min(28, rowH * 0.4), weight: 500 });
    ctx.fillText(String(row.played ?? 0), colPj, mid);
    ctx.fillText(row.gd > 0 ? `+${row.gd}` : String(row.gd ?? 0), colDg, mid);
    ctx.fillStyle = leader ? YELLOW : TEXT;
    setFont(ctx, { size: Math.min(32, rowH * 0.46), weight: 800, italic: true, family: DISPLAY });
    ctx.fillText(String(row.points ?? 0), colPts, mid);
  });

  footer(ctx, state.meta.name);
  return deliver(canvas, `${safeName(title)}.png`);
}

// Placa de una tarjeta del resumen del año: un renglón por dato (con escudo si es de un club) y su valor.
export async function placaWrapped(state, { kicker, title, lines }) {
  await ready();
  const images = await Promise.all(lines.map((l) => (l.teamId ? loadCrest(state, state.teams.get(l.teamId)) : null)));
  const canvas = newCanvas();
  const ctx = canvas.getContext('2d');
  background(ctx);
  header(ctx, kicker, title);
  const top = 280;
  const bottom = S - 150;
  const rowH = Math.min(120, (bottom - top) / Math.max(1, lines.length));
  const crestSize = Math.min(64, rowH - 24);
  lines.forEach((l, i) => {
    const y = top + rowH * i;
    const mid = y + rowH / 2;
    ctx.fillStyle = i === 0 ? 'rgba(255,201,40,0.14)' : i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(PAD, y + 4, S - PAD * 2, rowH - 8);
    let x = PAD + 22;
    if (l.teamId) { drawCrest(ctx, images[i], x, mid - crestSize / 2, crestSize); x += crestSize + 20; }
    ctx.textBaseline = 'middle';
    const size = Math.min(38, rowH * 0.34);
    const valueWidth = l.value ? 260 : 0;
    ctx.textAlign = 'left';
    ctx.fillStyle = TEXT;
    ctx.fillText(fitName(ctx, l.text, S - PAD - 22 - valueWidth - x, size), x, mid);
    if (l.value) {
      ctx.textAlign = 'right';
      ctx.fillStyle = i === 0 ? YELLOW : TEXT;
      setFont(ctx, { size: Math.min(44, rowH * 0.4), weight: 800, italic: true, family: DISPLAY });
      ctx.fillText(ellipsize(ctx, l.value, valueWidth), S - PAD - 22, mid);
    }
  });
  footer(ctx, state.meta.name);
  return deliver(canvas, `${safeName(kicker + ' ' + title)}.png`);
}
