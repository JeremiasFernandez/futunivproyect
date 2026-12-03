// ---------- Constantes de la vida de los clubes ----------
// Sin dependencias: las usan la economía, las decisiones y la vida de los clubes.

export const clubLifeEnabled = (state) => state.meta.config.clubLife !== false;

// ADN del club: rasgos que se ganan con la historia.
export const CLUB_DNA = {
  grande: { label: 'Grande', emoji: '👑', text: 'Ganó 5 títulos o más.' },
  copero: { label: 'Copero', emoji: '🏆', text: 'Ganó 3 copas o más.' },
  cantera: { label: 'Cantera', emoji: '🌱', text: 'Sacó 3 juveniles o más. Sube pibes más seguido.' },
  billetera: { label: 'Billetera', emoji: '💸', text: 'Gastó en pases más que lo que vale su plantel y medio.' },
  exportador: { label: 'Exportador', emoji: '📦', text: 'Vendió más que lo que vale su plantel y medio. Vende un 10 % más caro.' },
  ascensor: { label: 'Ascensor', emoji: '🛗', text: 'Subió y bajó de categoría 3 veces o más.' },
  barrio: { label: 'Club de barrio', emoji: '🏘️', text: 'Hinchada chica pero fiel: cada hincha deja un 15 % más.' },
  maldito: { label: 'Maldito', emoji: '🌑', text: 'Lleva 10 temporadas o más sin ganar nada.' },
  mufa: { label: 'Mufa histórica', emoji: '🐈‍⬛', text: 'Perdió 3 finales o más.' },
};
export const hasDna = (team, id) => !!team?.club?.dna?.includes(id);

// Estilos de presidente. wages/sponsors multiplican; risk = cuánta deuda se banca para fichar (en años de sueldo).
export const PRESIDENT_STYLES = {
  populista: { label: 'Populista', emoji: '📣', text: 'Promete todo. La hinchada lo banca, la caja no tanto.', wages: 1.05, sponsors: 1, risk: 0.8, build: 1.2, approval: 10 },
  ahorrativo: { label: 'Ahorrativo', emoji: '🧮', text: 'Cuida cada peso: paga menos sueldos y arriesga poco.', wages: 0.9, sponsors: 1, risk: 0.2, build: 0.6, approval: -5 },
  derrochon: { label: 'Derrochón', emoji: '🍾', text: 'Gasta como si no hubiera mañana.', wages: 1.15, sponsors: 1, risk: 1.2, build: 1.5, approval: 0 },
  empresario: { label: 'Empresario', emoji: '💼', text: 'Consigue sponsors como nadie.', wages: 1, sponsors: 1.2, risk: 0.5, build: 1, approval: -3 },
  hincha: { label: 'Hincha de toda la vida', emoji: '❤️', text: 'Uno más de la tribuna: la gente lo quiere.', wages: 1, sponsors: 0.95, risk: 0.5, build: 1, approval: 15 },
};
export const DEFAULT_STYLE = { label: 'Sin presidente', emoji: '🏛️', text: '', wages: 1, sponsors: 1, risk: 0.5, build: 1, approval: 0 };
export const presidentStyle = (team) => PRESIDENT_STYLES[team?.club?.president?.style] ?? DEFAULT_STYLE;

// Épocas del club.
export const CLUB_ERAS = {
  dorada: { label: 'Era dorada', emoji: '✨', text: 'Dos títulos o más en las últimas cuatro temporadas.' },
  crisis: { label: 'Crisis', emoji: '🔥', text: 'Descenso, deudas impagables o una hinchada furiosa.' },
  reconstruccion: { label: 'Reconstrucción', emoji: '🧱', text: 'Saliendo de una crisis.' },
  sequia: { label: 'Sequía', emoji: '🏜️', text: 'Ocho temporadas o más sin títulos.' },
  calma: { label: 'Tranquilidad', emoji: '🌤️', text: 'Ni fu ni fa.' },
};

// Capacidad del estadio (null si no hay estadio o la vida de clubes está apagada).
// Si hay un sector clausurado (incendio), entra menos gente.
export const stadiumCapacity = (state, team) => {
  if (!clubLifeEnabled(state)) return null;
  const st = team?.club?.stadium;
  if (!st?.capacity) return null;
  return st.damage?.matches > 0 ? Math.round(st.capacity * (1 - st.damage.pct)) : st.capacity;
};
