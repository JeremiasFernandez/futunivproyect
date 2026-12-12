import { rollPlayerRarity } from './lives.js';
import { rollCoachRarity } from './coachLife.js';
import { rollPresidentRarity } from './presidents.js';
import { rarityOn } from './traitRarity.js';

// Universos creados antes de las rarezas de rasgos: al abrirlos, cada jugador, DT y presidente que ya
// existía tira los dados una sola vez (los que nacen después tiran al nacer). Devuelve true si cambió algo.
export function ensureRarity(state) {
  if (state.meta.rarity === 1 || !rarityOn(state)) return false;
  for (const person of state.persons.values()) {
    let changed = rollPlayerRarity(state, person);
    if (rollCoachRarity(state, person)) changed = true;
    if (changed) state.put('persons', person);
  }
  for (const team of state.teams.values()) if (rollPresidentRarity(state, team)) state.put('teams', team);
  state.meta.rarity = 1;
  state.touchMeta();
  return true;
}
