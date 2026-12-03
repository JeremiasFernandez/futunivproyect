import { seasonTitles } from './titles.js';
import { isCoach } from './constants.js';
import { HEAD_COACH, ROLES, isPlayerRole } from './constants.js';

// Revisa la integridad del universo. Devuelve una lista de problemas (vacía = todo bien).
// Se usa en las pruebas y servirá para validar universos importados.
export function checkInvariants(state) {
  const errors = [];
  for(const t of state.teams.values()) if(t.principalId) {
    const rival=state.teams.get(t.principalId);
    if(t.archived || !rival || rival.archived || rival===t || rival.principalId!==t.id) errors.push('Clásico principal inconsistente');
  }
  for (const person of state.persons.values()) {
    if(person.secondRole && (!ROLES[person.secondRole] || person.role===person.secondRole || (isPlayerRole(person.role) && isPlayerRole(person.secondRole)))) errors.push('Segundo cargo incompatible');
    if (person.coachElo != null && (!Number.isFinite(person.coachElo) || person.coachElo<0))
      errors.push(`DT ${person.id}: ELO inválido`);
  }
  for(const team of state.teams.values()) if(team.soloPlayerId && !team.archived){
    const ids=state.index().activeByTeam.get(team.id)??[];
    const player=state.persons.get(team.soloPlayerId);
    if(ids.length!==1 || ids[0]!==team.soloPlayerId || !isPlayerRole(player?.role) || team.name!==player?.name) errors.push('Plantel individual inconsistente');
  }
  const activePerPerson = new Map();
  const dtPerTeam = new Map();
  for (const s of state.stints.values()) {
    const person = state.persons.get(s.personId);
    if (s.contract) {
      const c=s.contract;
      // Duración total (con renovaciones) de al menos 1 temporada; un contrato activo en 0 solo si espera renovación.
      if (!isCoach(s) || !Number.isInteger(c.duration) || c.duration<1 || !Number.isInteger(c.remaining) ||
          c.remaining<0 || c.remaining>c.duration || (s.toSeq==null && !c.remaining && !c.renewal) ||
          !Number.isFinite(c.confidence) || c.confidence<0 || c.confidence>100 || !Array.isArray(c.seasons) || !c.goals)
        errors.push(`DT ${s.personId}: contrato inválido`);
    }
    if (!person) errors.push(`stint ${s.id}: persona inexistente`);
    if (!state.teams.has(s.teamId)) errors.push(`stint ${s.id}: equipo inexistente`);
    if (s.toSeq == null) {
      activePerPerson.set(s.personId, (activePerPerson.get(s.personId) || 0) + 1);
      const team = state.teams.get(s.teamId);
      if (team && team.archived) errors.push(`stint ${s.id}: activo en equipo archivado`);
      if (person && person.archived) errors.push(`stint ${s.id}: activo para persona archivada`);
      if (person && person.role !== s.role) errors.push(`stint ${s.id}: el rol no coincide con la persona`);
      if (isCoach(s)) dtPerTeam.set(s.teamId, (dtPerTeam.get(s.teamId) || 0) + 1);
    } else if (s.toSeq < s.fromSeq) errors.push(`stint ${s.id}: termina antes de empezar`);
  }
  for (const [pid, n] of activePerPerson) if (n > 1) errors.push(`persona ${pid}: ${n} stints activos`);
  for (const [tid, n] of dtPerTeam) if (n > 1) errors.push(`equipo ${tid}: ${n} DT activos`);
  for (const x of state.transfers.values()) {
    if (!state.persons.has(x.personId)) errors.push(`transferencia ${x.id}: persona inexistente`);
    if (x.fromTeamId && !state.teams.has(x.fromTeamId)) errors.push(`transferencia ${x.id}: origen inexistente`);
    if (x.toTeamId && !state.teams.has(x.toTeamId)) errors.push(`transferencia ${x.id}: destino inexistente`);
  }
  for (const e of [...state.teams.values(), ...state.persons.values()]) {
    if (e.imageId && !state.assets.has(e.imageId)) errors.push(`${e.id}: imagen inexistente`);
  }
  for (const c of state.competitions.values()) {
    if (c.imageId && !state.assets.has(c.imageId)) errors.push(`${c.id}: imagen inexistente`);
  }
  const openPerComp = new Map();
  for (const s of state.seasons.values()) {
    if (!state.competitions.has(s.competitionId)) errors.push(`temporada ${s.id}: competición inexistente`);
    for (const id of s.participantIds) if (!state.teams.has(id)) errors.push(`temporada ${s.id}: equipo inexistente ${id}`);
    if (s.status !== 'finished') openPerComp.set(s.competitionId, (openPerComp.get(s.competitionId) || 0) + 1);
    if (s.status === 'finished' && !seasonTitles(s).length) errors.push(`temporada ${s.id}: terminada sin campeón`);
    if (s.status === 'setup' && s.structure) errors.push(`temporada ${s.id}: en preparación pero con estructura`);
  }
  for (const [cid, n] of openPerComp) if (n > 1) errors.push(`competición ${cid}: ${n} temporadas sin terminar`);
  for (const m of state.matches.values()) {
    const s = state.seasons.get(m.seasonId);
    if (!s) { errors.push(`partido ${m.id}: temporada inexistente`); continue; }
    if (m.homeId === m.awayId) errors.push(`partido ${m.id}: un equipo contra sí mismo`);
    if (!s.participantIds.includes(m.homeId) || !s.participantIds.includes(m.awayId)) errors.push(`partido ${m.id}: equipo que no participa`);
    if (m.tieId && !state.ties.has(m.tieId)) errors.push(`partido ${m.id}: cruce inexistente`);
  }
  for (const t of state.ties.values()) {
    if (!state.seasons.has(t.seasonId)) errors.push(`cruce ${t.id}: temporada inexistente`);
    if (t.winnerId && t.winnerId !== t.a && t.winnerId !== t.b) errors.push(`cruce ${t.id}: ganador ajeno al cruce`);
  }
  return errors;
}
