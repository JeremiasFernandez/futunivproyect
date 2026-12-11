import { createTeam } from './teams.js';
import { convertSolo } from './soloTeams.js';
import { createCompetition } from './competitions.js';
import { createSeason } from './seasons.js';
import { openSeasonOf } from './compQueries.js';
import { DomainError } from './errors.js';

// Formatos que se pueden elegir en la introducción.
export const START_FORMATS = {
  both: { label: 'Liga y Copa', league: true, cup: true },
  league: { label: 'Solo Liga', league: true, cup: false },
  cup: { label: 'Solo Copa', league: false, cup: true },
};
export const MIN_FRIENDS = 2;
export const MAX_FRIENDS = 64;

const formatOf = (format) => {
  if (!START_FORMATS[format]) throw new DomainError('Elegí si querés Liga, Copa o las dos.', 'BAD_FORMAT');
  return START_FORMATS[format];
};

// Crea la Liga y/o la Copa con nombres genéricos (si todavía no existen). Devuelve las competiciones del formato.
export function ensureDefaultCompetitions(state, format = 'both') {
  const want = formatOf(format);
  const live = [...state.competitions.values()].filter((c) => !c.archived);
  const out = [];
  if (want.league) out.push(live.find((c) => c.kind === 'league') ?? createCompetition(state, { name: 'Liga', kind: 'league' }));
  if (want.cup) out.push(live.find((c) => c.kind === 'knockout') ?? createCompetition(state, { name: 'Copa', kind: 'knockout' }));
  return out;
}

const key = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Revisa la lista de amigos sin tocar el universo: nombres limpios, repetidos y si alcanza para jugar.
export function readFriendNames(lines) {
  const names = [], seen = new Map(), repeated = new Set();
  for (const raw of lines) {
    const name = String(raw ?? '').trim().replace(/\s+/g, ' ');
    if (!name) continue;
    if (seen.has(key(name))) { repeated.add(seen.get(key(name))); continue; }
    seen.set(key(name), name);
    names.push(name);
  }
  let error = null;
  if (repeated.size) error = `Hay nombres repetidos: ${[...repeated].join(', ')}. Cambiá uno para diferenciarlos.`;
  else if (names.length < MIN_FRIENDS) error = names.length ? 'Sumá al menos un nombre más: hacen falta 2 para competir.' : 'Escribí al menos 2 nombres, uno por línea.';
  else if (names.length > MAX_FRIENDS) error = `Como máximo ${MAX_FRIENDS} nombres.`;
  return { names, repeated: [...repeated], error };
}

// Cada amigo es un club de un solo jugador. Además crea la Liga y/o la Copa y deja armada
// su primera temporada con todos adentro, lista para empezar.
export function createFriendClubs(state, lines, format = 'both') {
  formatOf(format);
  const { names, error } = readFriendNames(lines);
  if (error) throw new DomainError(error, names.length ? 'BAD_FRIENDS' : 'NAME_REQUIRED');
  const ids = names.map((name) => {
    const team = createTeam(state, { name });
    convertSolo(state, team.id);
    return team.id;
  });
  const comps = ensureDefaultCompetitions(state, format);
  // Liga y Copa: la copa se juega cuando termina la liga (calendario del año).
  if (comps.length === 2 && !comps[1].calendar) { comps[1].calendar = { start: 'after', after: [{ id: comps[0].id, phase: null }] }; state.put('competitions', comps[1]); }
  const seasons = comps
    .map((comp) => openSeasonOf(state, comp.id) ?? createSeason(state, comp.id, { participantIds: ids }));
  return { count: names.length, seasonIds: seasons.map((s) => s.id) };
}

// Marca que la introducción ya se respondió, para no volver a mostrarla en ese universo.
export function markIntroDone(state) {
  state.meta.introDone = true;
  state.touchMeta();
}

// La introducción aparece mientras el universo esté recién creado y sin responder.
export function needsIntro(state) {
  return !state.meta.introDone && state.teams.size === 0 && state.competitions.size === 0;
}
