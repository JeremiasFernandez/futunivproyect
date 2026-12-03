import { DomainError } from '../core/errors.js';
import { app } from './app-context.js';
import { h, toast, confirmDialog } from './dom.js';
import { icon } from './icons.js';
import { avatar, crest } from './components.js';
import { celebrate, achievement } from './fx.js';
import { movePerson } from '../core/transfers.js';
import { incompleteAfterLeaving, completeness } from '../core/selectors.js';

// Ejecuta una acción mostrando los errores de reglas como avisos. Devuelve true si salió bien.
export async function guard(fn, success = null) {
  try {
    await fn();
    if (success) toast(success, 'ok');
    return true;
  } catch (err) {
    if (err instanceof DomainError) toast(err.message, 'error');
    else {
      console.error(err);
      toast(`No se pudo completar la acción: ${err.message || err}`, 'error');
    }
    return false;
  }
}

// Detecta logros de plantel: llamar antes de la acción; la función devuelta se llama después.
export function watchTeam(teamId) {
  const read = () => {
    const st = app.session.state;
    if (!teamId || !st.teams.has(teamId)) return null;
    return completeness(st, teamId);
  };
  const before = read();
  // Se evalúa en el momento de llamarla (justo después de la acción); solo se retrasa el aviso en pantalla.
  return () => {
    const after = read();
    if (!before || !after) return;
    const name = app.session.state.teams.get(teamId).name;
    let ach = null;
    if (!before.complete && after.complete) ach = { title: '¡Plantel completo!', text: `${name} ya tiene arquero y jugadores de campo.` };
    else if (before.players < 11 && after.players >= 11) ach = { title: '¡Once inicial!', text: `${name} ya tiene 11 jugadores.` };
    if (ach) setTimeout(() => achievement(ach), 700);
  };
}

function moveVisual(state, person, team) {
  return h('div', { class: 'move-visual' }, avatar(state, person, 'xl'), icon('arrow', 34), crest(state, team, 'xl'));
}

// Mueve a una persona (transferencia, fichaje o baja) con confirmaciones y celebración.
// Devuelve el registro de la transferencia, o false si no se hizo.
export async function moveWithChecks(personId, toTeamId) {
  const state = app.session.state;
  const person = state.persons.get(personId);
  const warn = incompleteAfterLeaving(state, personId);
  if (warn) {
    const team = state.teams.get(warn.teamId);
    const ok = await confirmDialog({
      title: 'El equipo quedará incompleto',
      message: `Si ${person.name} se va, a ${team.name} le faltará ${warn.missing.join(' y ')}. Quedaría en borrador hasta que lo completes.`,
      confirmLabel: 'Continuar',
    });
    if (!ok) return false;
  }
  let replace = false;
  for (;;) {
    try {
      const after = watchTeam(toTeamId);
      const x = await app.session.run((s) => movePerson(s, personId, toTeamId, { replaceDT: replace }));
      const st = app.session.state;
      app.flash([personId]);
      app.refresh();
      const dest = toTeamId ? st.teams.get(toTeamId) : null;
      if (x.kind === 'release') {
        toast(`${person.name} ahora es agente libre.`, 'ok', { sound: 'release' });
      } else if (x.kind === 'signing') {
        celebrate({ kicker: 'Fichaje oficial', title: person.name, subtitle: `Se suma a ${dest.name}`, visual: moveVisual(st, person, dest), sound: 'sign', rays: false });
      } else {
        celebrate({ kicker: 'Transferencia', title: person.name, subtitle: `${st.teams.get(x.fromTeamId).name} → ${dest.name}`, visual: moveVisual(st, person, dest), sound: 'transfer', tone: 'sky', rays: false });
      }
      after();
      return x;
    } catch (err) {
      if (err instanceof DomainError && err.code === 'DT_EXISTS' && !replace) {
        const ok = await confirmDialog({
          title: 'El club ya tiene director técnico',
          message: `${err.details.currentName} es el DT actual. Si seguís, pasa a ser agente libre y ${person.name} ocupa su lugar.`,
          confirmLabel: 'Reemplazar DT',
          danger: true,
        });
        if (!ok) return false;
        replace = true;
        continue;
      }
      if (err instanceof DomainError) toast(err.message, 'error');
      else {
        console.error(err);
        toast(`No se pudo completar la acción: ${err.message || err}`, 'error');
      }
      return false;
    }
  }
}
