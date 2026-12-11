// Iconos de trazo (24x24) dibujados a mano. Se crean con createElementNS: nunca con HTML en texto.
const NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  teams: ['M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z'],
  share: ['M12 15V3', 'M8 7l4-4 4 4', 'M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6'],
  transfer: ['M4 8h13M13 4l4 4-4 4', 'M20 16H7M11 12l-4 4 4 4'],
  free: ['M9 11a4 4 0 100-8 4 4 0 000 8z', 'M2 21c0-4 3-6 7-6s7 2 7 6', 'M19 8v6M16 11h6'],
  gear: [
    'M12 15a3 3 0 100-6 3 3 0 000 6z',
    'M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
  ],
  volume: ['M11 5L6 9H2v6h4l5 4V5z', 'M15.5 8.5a5 5 0 010 7', 'M19 5a10 10 0 010 14'],
  mute: ['M11 5L6 9H2v6h4l5 4V5z', 'M22 9l-6 6M16 9l6 6'],
  trophy: ['M8 21h8M12 17v4', 'M7 4h10v5a5 5 0 01-10 0V4z', 'M17 5h3v2a3 3 0 01-3 3M7 5H4v2a3 3 0 003 3'],
  chart: ['M3 4v16h18', 'M6 15l4-6 4 3 5-7'],
  check: ['M5 12l5 5 9-10'],
  plus: ['M12 5v14M5 12h14'],
  ball: ['M12 21a9 9 0 100-18 9 9 0 000 18z', 'M12 8l3.5 2.5-1.3 4.1H9.8L8.5 10.5z', 'M12 8V3M15.5 10.5l4.7-1.5M14.2 14.6l3 4M9.8 14.6l-3 4M8.5 10.5L3.8 9'],
  back: ['M15 5l-7 7 7 7'],
  pitch: ['M3 5h18v14H3z', 'M12 5v14', 'M12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z'],
  list: ['M8 6h13M8 12h13M8 18h13', 'M3 6h.01M3 12h.01M3 18h.01'],
  inbox: ['M3 13l3-8h12l3 8', 'M3 13v6h18v-6', 'M3 13h5l1 3h6l1-3h5'],
  star: ['M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6L12 16.8 6.7 19.6l1.1-6L3.4 9.4l6-.8z'],
  edit: ['M4 20h4L19 9l-4-4L4 16v4z', 'M13.5 6.5l4 4'],
  trash: ['M4 7h16M10 11v6M14 11v6', 'M6 7l1 13h10l1-13M9 7V4h6v3'],
  play: ['M7 4l13 8-13 8z'],
  arrow: ['M5 12h14M13 6l6 6-6 6'],
  copy: ['M8 8h12v12H8z', 'M4 16V4h12'],
  menu: ['M4 6h16M4 12h16M4 18h16'],
  chevron: ['M9 5l7 7-7 7'],
  crown: ['M3 8l4 4 5-7 5 7 4-4-2 11H5z'],
  whistle: ['M3 12a5 5 0 105-5H3', 'M8 7h8l5 3v3'],
};

export function icon(name, size = 20, cls = '') {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (cls) svg.setAttribute('class', cls);
  for (const d of PATHS[name] || []) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
