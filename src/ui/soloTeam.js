import { h,field,formModal } from './dom.js';
import { app } from './app-context.js';
import { membersOf } from '../core/selectors.js';
import { convertSolo } from '../core/soloTeams.js';
import { isPlayerRole } from '../core/constants.js';

export function offerSolo(team){
  const members=membersOf(app.session.state,team.id);
  const preferred=members.find(p=>p.name===team.name)??members.find(p=>isPlayerRole(p.role))??members[0];
  const select=h('select',null,members.map(p=>h('option',{value:p.id,selected:p===preferred},p.name)));
  return formModal({title:'Convertir a '+team.name,submitLabel:'Convertir a jugador único',
    body:[h('p',null,members.length?'El integrante elegido llevará el nombre del club. Los demás quedarán libres y conservarán su historial.':'Se creará un jugador con el nombre del club. Podrá competir por su cuenta.'),
      members.length?field('Integrante que representa al club',select):null,
      members.some(p=>p.secondRole && !isPlayerRole(p.role))?h('p',null,'Al adaptar un integrante con dos cargos no deportivos se conservará el principal junto a la posición de delantero.'):null],
    onSubmit:()=>app.session.run(s=>convertSolo(s,team.id,select.value))});
}
