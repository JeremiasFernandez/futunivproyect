import { h, confirmDialog } from './dom.js';
import { app } from './app-context.js';
import { lastScreenOutside } from './shell.js';
import { guard } from './actions.js';
import { removePerson } from '../core/people.js';
import { isCoach } from '../core/constants.js';
import { activeStintOf, incompleteAfterLeaving } from '../core/selectors.js';

// Desde el perfil o desde otra lista (como la de DT). Al terminar vuelve a la pantalla donde estabas:
// si era el perfil de esta persona, a la última que visitaste antes de entrar.
export async function deletePerson(person, { stay = false } = {}) {
  const state = app.session.state;
  const warn = incompleteAfterLeaving(state, person.id);
  const stint = activeStintOf(state, person.id);
  const message = [['¿Seguro que querés eliminar a ', h('strong', { class: 'confirm-name' }, person.name), '?'],
    'Se elimina del universo. Si ya tiene transferencias registradas, queda archivado para conservar la historia de los clubes.'];
  if (warn) message.push(`Además, a ${state.teams.get(warn.teamId).name} le faltará ${warn.missing.join(' y ')}.`);
  const ok = await confirmDialog({ title: `Eliminar ${isCoach(person) ? 'DT' : 'jugador'}`, message, confirmLabel: 'Eliminar', danger: true });
  if (!ok) return false;
  if (!await guard(() => app.session.run((s) => removePerson(s, person.id)), 'Eliminado.')) return false;
  if (stay) { await app.refresh(); return true; }
  const back = lastScreenOutside(`#/u/${state.meta.id}/person/${person.id}`)
    ?? (stint ? `#/u/${state.meta.id}/team/${stint.teamId}/members` : `#/u/${state.meta.id}/free`);
  location.replace(back);
  return true;
}
