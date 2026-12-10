// ---------- Color de cada club ----------
// Para teñir la transmisión con los colores de los dos equipos. Escudo automático: su color principal.
// Escudo propio (imagen subida): el color dominante de la imagen, calculado una vez y guardado en memoria.
// Siempre se ajusta para que se lea bien sobre fondo oscuro.
import { automaticColor } from '../core/identityArt.js';
import { imageOf } from '../core/selectors.js';

const cache = new Map(); // dataUrl → color (o promesa)

function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const hue = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, s, l];
}
const hsl = ([h, s, l]) => `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;

// Vivo y legible sobre la noche de la transmisión.
export function tune(hex) {
  const [h, s, l] = hexToHsl(hex);
  if (s < 0.12) return [h, 0.08, Math.min(0.86, Math.max(0.7, l))]; // blancos, grises y negros → plateado
  return [h, Math.max(0.55, Math.min(0.9, s)), Math.max(0.48, Math.min(0.62, l))];
}

function dominant(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const size = 24, c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        const bins = new Map();
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          const [h, s, l] = hexToHsl('#' + [data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join(''));
          if (l < 0.12 || l > 0.92) continue;
          const key = s < 0.15 ? 'gris' : Math.round(h / 20);
          const w = 0.3 + s; // los colores con saturación pesan más que los grises
          const bin = bins.get(key) ?? { w: 0, r: 0, g: 0, b: 0 };
          bin.w += w; bin.r += data[i] * w; bin.g += data[i + 1] * w; bin.b += data[i + 2] * w;
          bins.set(key, bin);
        }
        const best = [...bins.values()].sort((a, b) => b.w - a.w)[0];
        if (!best) return resolve(null);
        resolve('#' + [best.r, best.g, best.b].map((v) => Math.round(v / best.w).toString(16).padStart(2, '0')).join(''));
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// Devuelve el color al instante (el automático) y, si el club tiene escudo propio, llama a onReady con el real.
export function clubColor(state, team, onReady) {
  const fallback = tune(automaticColor(team, true));
  const url = imageOf(state, team);
  if (!url || typeof document === 'undefined') return fallback;
  const known = cache.get(url);
  if (Array.isArray(known)) return known;
  const job = known ?? dominant(url).then((hex) => { const c = hex ? tune(hex) : fallback; cache.set(url, c); return c; });
  cache.set(url, job);
  job.then((c) => onReady?.(c));
  return fallback;
}

// Si los dos colores se parecen demasiado, el visitante pasa a un tono que contraste.
export function separate(home, away) {
  const diff = Math.abs(((home[0] - away[0] + 540) % 360) - 180);
  const bothGrey = home[1] < 0.15 && away[1] < 0.15;
  if ((diff < 28 && home[1] >= 0.15 && away[1] >= 0.15) || bothGrey) return home[2] > 0.6 ? [away[0], away[1], 0.42] : [0, 0.08, 0.84];
  return away;
}

export const cssColor = hsl;
