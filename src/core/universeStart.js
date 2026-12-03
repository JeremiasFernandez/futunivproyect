import { createTeam } from './teams.js';
import { convertSolo } from './soloTeams.js';
import { createCompetition } from './competitions.js';
import { DomainError } from './errors.js';

// Todo universo nuevo arranca con una Liga y una Copa con nombres genéricos, para que se entienda rápido qué es cada cosa.
export function ensureDefaultCompetitions(state) {
  const live = [...state.competitions.values()].filter((c) => !c.archived);
  if (!live.some((c) => c.kind === 'league')) createCompetition(state, { name: 'Liga', kind: 'league' });
  if (!live.some((c) => c.kind === 'knockout')) createCompetition(state, { name: 'Copa', kind: 'knockout' });
}

// Cada nombre de amigo se convierte en un club de un solo jugador (editable después).
export function createFriendClubs(state, lines) {
  const names = lines.map((n) => n.trim()).filter(Boolean);
  if (!names.length) throw new DomainError('Escribí al menos un nombre.', 'NAME_REQUIRED');
  ensureDefaultCompetitions(state);
  for (const name of names) {
    const team = createTeam(state, { name });
    convertSolo(state, team.id);
  }
  return names.length;
}

// Marca que la pantalla de intención ya se respondió, para no volver a mostrarla en ese universo.
export function markIntroDone(state) {
  state.meta.introDone = true;
  state.touchMeta();
}
