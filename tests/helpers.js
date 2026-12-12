import { MemoryBackend } from '../src/storage/memory.js';
import { Library } from '../src/storage/library.js';
import { createTeam } from '../src/core/teams.js';
import { createPerson } from '../src/core/people.js';
import { adjustElo } from '../src/core/elo.js';

// Por defecto sin rasgos especiales (rarezas): los tests de antes no tienen que depender de esa tirada.
export async function newSession(name = 'Universo de prueba', { rarity = false } = {}) {
  const backend = new MemoryBackend();
  const library = new Library(backend);
  const entry = await library.create(name);
  const session = await library.open(entry.id);
  if (!rarity) session.state.meta.config.rareTraits = false;
  return { backend, library, entry, session };
}

// Crea un equipo completo (1 arquero + jugadores de campo) directamente sobre el estado.
export function fullTeam(state, name, elo = 500, field = 3) {
  const team = createTeam(state, { name });
  if (elo !== 500) adjustElo(state, 'team', team.id, elo - 500);
  createPerson(state, { name: `${name} GK`, role: 'arquero', teamId: team.id });
  for (let i = 1; i <= field; i++) createPerson(state, { name: `${name} J${i}`, role: 'delantero', teamId: team.id });
  return team;
}

export function throwsDomain(fn, code) {
  try {
    fn();
  } catch (err) {
    if (err.name !== 'DomainError') throw err;
    if (code && err.code !== code) throw new Error(`Se esperaba ${code} y fue ${err.code}`);
    return err;
  }
  throw new Error('Se esperaba un DomainError y no se lanzó nada');
}
