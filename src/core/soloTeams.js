import { getTeam } from './teams.js';
import { createPerson, updatePerson } from './people.js';
import { membersOf, activeStintOf } from './selectors.js';
import { closeStint, recordTransfer } from './stints.js';
import { isPlayerRole } from './constants.js';
import { teamInActiveSeason } from './compQueries.js';
import { DomainError } from './errors.js';

export function convertSolo(state,teamId,personId) {
  const team=getTeam(state,teamId);
  if(team.soloPlayerId) return team;
  const members=membersOf(state,teamId);
  let player=members.find(p=>p.id===personId);
  if(personId && !player) throw new DomainError('El integrante ya no pertenece al club.','BAD_MEMBER');
  if(!player) player=members.find(p=>p.name===team.name) ?? members.find(p=>isPlayerRole(p.role)) ?? members[0];
  for(const p of members.filter(p=>p!==player)){
    closeStint(state,activeStintOf(state,p.id),'release');
    recordTransfer(state,{personId:p.id,role:p.role,fromTeamId:teamId,toTeamId:null,kind:'release'});
  }
  if(player){
    if(!isPlayerRole(player.role)){
      // Esta conversión reemplaza los requisitos del plantel normal.
      team.soloPlayerId=player.id;
      updatePerson(state,player.id,{role:'delantero',secondRole:player.role,name:team.name});
    } else updatePerson(state,player.id,{name:team.name});
  } else player=createPerson(state,{name:team.name,role:'delantero',teamId});
  team.soloPlayerId=player.id;
  return state.put('teams',team);
}

export function disableSolo(state,teamId){
  const team=getTeam(state,teamId);
  if(teamInActiveSeason(state,teamId)) throw new DomainError('Terminá la temporada activa antes de volver a plantilla normal.','TEAM_IN_SEASON');
  delete team.soloPlayerId;
  return state.put('teams',team);
}
