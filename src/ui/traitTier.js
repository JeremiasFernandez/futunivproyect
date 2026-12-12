import { h } from './dom.js';
import { TIERS } from '../core/traitRarity.js';

// ---------- Rareza de los rasgos (UI) ----------
// Bronce (raro), plata (extraordinario), dorado (legendario) y el mítico, con brillo propio.
export const TIER_ICON = { raro: '🥉', extraordinario: '🥈', legendario: '🥇', mitico: '🌟' };
export const tierClass = (def) => (def?.tier ? ` tier-${def.tier}` : '');
export const tierName = (def) => (def?.tier ? `${TIER_ICON[def.tier]} ${TIERS[def.tier].label}` : null);
export const tierTitle = (def, text) => (def?.tier ? `${TIERS[def.tier].label} · ${text}` : text);
export const tierTag = (def) => (def?.tier ? h('span', { class: `tier-tag tier-${def.tier}` }, tierName(def)) : null);
