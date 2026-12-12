// ---------- Constantes de la vida de los clubes ----------
// Sin dependencias (salvo los textos): las usan la economía, las decisiones y la vida de los clubes.
import { IDEAL_TEXTS, PRESIDENT_TRAIT_TEXTS } from './presidentTexts.js';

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

// ---------- Presidentes: ideales y rasgos ----------
// Cada presidente tiene un ideal (económico, resultadista o equilibrado) y rasgos opcionales.
// presidentStyle(team) junta todo en los mismos parámetros de siempre:
// wages/sponsors multiplican; risk = cuánta deuda se banca para fichar (en años de sueldo; negativo = exige colchón);
// build = ganas de ampliar el estadio; approval = puntos de aprobación en las elecciones;
// coach = cuánto más (o menos) se anima a pagarle al DT; coachRep = reputación extra que busca en un DT;
// sale = multiplica lo que cobra al vender. Los textos están en presidentTexts.js.
export const IDEALS = {
  economico: { ...IDEAL_TEXTS.economico, wages: 0.9, sponsors: 1.05, risk: -0.1, build: 0.6, approval: -5, coach: 0.7, coachRep: -200 },
  resultadista: { ...IDEAL_TEXTS.resultadista, wages: 1.15, sponsors: 1, risk: 1.2, build: 1.4, approval: 8, coach: 1.5, coachRep: 300 },
  equilibrado: { ...IDEAL_TEXTS.equilibrado, wages: 1, sponsors: 1.1, risk: 0.5, build: 1, approval: 0, coach: 1, coachRep: 0 },
};
export const EDGE_RISK = 0.9; // el equilibrado "al límite"

// Rasgos de presidente: no excluyentes con el ideal. Cada uno toca un parámetro (o las elecciones).
export const PRESIDENT_TRAITS = {
  corrupto: { ...PRESIDENT_TRAIT_TEXTS.corrupto },
  hincha: { ...PRESIDENT_TRAIT_TEXTS.hincha, approval: 15 },
  mediatico: { ...PRESIDENT_TRAIT_TEXTS.mediatico, sponsors: 1.15 },
  obras: { ...PRESIDENT_TRAIT_TEXTS.obras, build: 1.6 }, // clave 'obras': 'constructor' choca con Object.prototype
  mercader: { ...PRESIDENT_TRAIT_TEXTS.mercader, sale: 1.1 },
  atornillado: { ...PRESIDENT_TRAIT_TEXTS.atornillado },
  tacano: { ...PRESIDENT_TRAIT_TEXTS.tacano, risk: -0.4, coach: 0.7 },
  tuitero: { ...PRESIDENT_TRAIT_TEXTS.tuitero },
  barra: { ...PRESIDENT_TRAIT_TEXTS.barra, approval: 10 },
  visionario: { ...PRESIDENT_TRAIT_TEXTS.visionario },
  // Especiales (solo por la tirada de rareza, traitRarity.js).
  jeque: { ...PRESIDENT_TRAIT_TEXTS.jeque, tier: 'raro' },
  faraon: { ...PRESIDENT_TRAIT_TEXTS.faraon, tier: 'extraordinario', build: 5 },
  midas: { ...PRESIDENT_TRAIT_TEXTS.midas, tier: 'legendario', sponsors: 2, sale: 2 },
  timbero: { ...PRESIDENT_TRAIT_TEXTS.timbero },
  negociador: { ...PRESIDENT_TRAIT_TEXTS.negociador, tier: 'raro' },
  lavarropas: { ...PRESIDENT_TRAIT_TEXTS.lavarropas, tier: 'extraordinario' },
  mecenas: { ...PRESIDENT_TRAIT_TEXTS.mecenas, tier: 'legendario' },
};

// Universos viejos: estilo → ideal (+ rasgo).
export const LEGACY_STYLES = {
  populista: { ideal: 'resultadista', traits: [] },
  derrochon: { ideal: 'resultadista', traits: [] },
  ahorrativo: { ideal: 'economico', traits: [] },
  empresario: { ideal: 'equilibrado', traits: [] },
  hincha: { ideal: 'equilibrado', traits: ['hincha'] },
};

// Pasa un presidente viejo (con style) al formato nuevo. Idempotente. Devuelve el mismo objeto.
export function migratePresident(pres) {
  if (!pres || pres.ideal) return pres;
  const legacy = LEGACY_STYLES[pres.style] ?? { ideal: 'equilibrado', traits: [] };
  pres.ideal = legacy.ideal;
  pres.traits = [...new Set([...(pres.traits ?? []), ...legacy.traits])];
  pres.from ??= pres.since ?? 0;
  pres.legacyStyle = pres.style;
  delete pres.style;
  return pres;
}

export const presidentTraitsOf = (pres) => (pres?.traits ?? []).filter((k) => Object.hasOwn(PRESIDENT_TRAITS, k));
export const hasPresidentTrait = (team, key) => presidentTraitsOf(currentPresident(team)).includes(key);
// El presidente del club, ya migrado (sin escribir nada si era viejo: se guarda al cerrar la liga).
export function currentPresident(team) {
  const pres = team?.club?.president;
  if (!pres) return null;
  return pres.ideal ? pres : migratePresident({ ...pres, traits: [...(pres.traits ?? [])] });
}

export const DEFAULT_STYLE = { label: 'Sin presidente', emoji: '🏛️', text: '', wages: 1, sponsors: 1, risk: 0.5, build: 1, approval: 0, coach: 1, coachRep: 0, sale: 1 };
export function presidentStyle(team) {
  const pres = currentPresident(team);
  const ideal = IDEALS[pres?.ideal];
  if (!ideal) return DEFAULT_STYLE;
  const out = { ...DEFAULT_STYLE, ...ideal };
  if (pres.edge && pres.ideal === 'equilibrado') out.risk = EDGE_RISK;
  for (const key of presidentTraitsOf(pres)) {
    const t = PRESIDENT_TRAITS[key];
    if (t.sponsors) out.sponsors *= t.sponsors;
    if (t.build) out.build *= t.build;
    if (t.sale) out.sale *= t.sale;
    if (t.approval) out.approval += t.approval;
    if (t.risk) out.risk += t.risk;
    if (t.coach) out.coach *= t.coach;
  }
  return out;
}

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
