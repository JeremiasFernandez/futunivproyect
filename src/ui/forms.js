import { shownTeamElo } from '../core/elo.js';
import { labelFields } from './teamOrganization.js';
import { isImageURL } from '../core/assets.js';
import { automaticArt } from '../core/identityArt.js';
import { h, field, formModal, confirmDialog, toast } from './dom.js';
import { app } from './app-context.js';
import { fileToDataUrl } from './images.js';
import { avatar } from './components.js';
import { icon } from './icons.js';
import { ROLES, ROLE_KINDS, ROLE_ORDER, isPlayerRole, DEFAULT_ELO } from '../core/constants.js';
import { watchTeam } from './actions.js';
import { DomainError } from '../core/errors.js';
import { imageOf } from '../core/selectors.js';
import { createTeam, updateTeam } from '../core/teams.js';
import { createPerson, createMembersFromLines, MEMBER_COMMANDS, updatePerson } from '../core/people.js';

// Selector de imagen. getValue(): undefined = sin cambios, null = quitar, string = imagen nueva.
export function imagePicker({ current, previewFor, allowUrl=false }) {
  let generation=0,pending=false;
  let value; // undefined | null | string
  const preview = h('div', { class: 'picker-preview' });
  const removeBtn = h('button', { class: 'btn btn-small', type: 'button', onclick: () => { generation++;pending=false;urlField.value='';value = null;errorEl.hidden=true; draw(); } }, 'Quitar imagen');
  const errorEl = h('span', { class: 'field-hint field-hint-error', hidden: true });
  const input = h('input', {
    type: 'file',
    accept: 'image/*',
    class: 'sr-only',
    onchange: async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      const ticket=++generation;pending=true;
      try {
        errorEl.hidden = true;
        const data=await fileToDataUrl(file);
        if(ticket!==generation) return;
        value=data;urlField.value='';
        draw();
      } catch (err) {
        if(ticket!==generation) return;
        errorEl.textContent = err.message;
        errorEl.hidden = false;
      } finally { if(ticket===generation) pending=false; }
    },
  });
  const urlField=h('input',{type:'text',inputmode:'url',placeholder:'https://…',value:isImageURL(current)?current:'','aria-label':'URL de imagen',
    oninput:()=>{
      const ticket=++generation, url=urlField.value.trim();
      pending=false; errorEl.hidden=true;
      if(!url){value=null;draw();return;}
      const fail=()=>{if(ticket!==generation)return;pending=false;errorEl.hidden=false;errorEl.textContent='No se pudo visualizar esa imagen. Se conserva la alternativa.';draw();};
      if(!isImageURL(url)){fail();return;}
      pending=true;
      const probe=new Image();probe.referrerPolicy='no-referrer';
      const timer=setTimeout(()=>{fail();if(ticket===generation) generation++;},10000);
      probe.onload=()=>{clearTimeout(timer);if(ticket!==generation)return;pending=false;value=url;draw();};
      probe.onerror=()=>{clearTimeout(timer);fail();};probe.src=url;
    }});
  function shown() {
    return value === undefined ? current : value;
  }
  function draw() {
    const src = shown();
    preview.replaceChildren(src ? h('img', { src, referrerpolicy:'no-referrer',onerror:()=>preview.replaceChildren(previewFor()),alt: 'Vista previa' }) : previewFor());
    removeBtn.hidden = !src;
  }
  draw();
  const el = h(
    'div',
    { class: 'picker' },
    preview,
    h('div', { class: 'picker-actions' }, h('label', { class: 'btn btn-small' }, 'Elegir imagen', input),allowUrl?field('Enlace directo a la imagen',urlField):null, removeBtn, errorEl),
  );
  return { el, getValue: () => {if(pending) throw new Error('Esperá a que cargue la vista previa.');return value;} };
}

// ---------- Equipo ----------
export async function openTeamForm({ team = null } = {}) {
  const state = app.session.state;
  const picker = imagePicker({
    allowUrl:true, current: team ? imageOf(state, team) : null,
    previewFor: () => team?h('img',{src:automaticArt(team,true),alt:'Escudo automático'}):h('span',null,'Escudo automático'),
  });
  const labels=labelFields(state,team);
  const nameInput = h('input', { type: 'text', value: team ? team.name : '', maxlength: 60, required: true, placeholder: 'Ej.: Racing de Avellaneda' });
  return formModal({
    title: team ? 'Editar equipo' : 'Crear club',
    submitLabel: team ? 'Guardar cambios' : 'Crear equipo',
    body: [
      field('Escudo', picker.el), labels.node,
      field('Nombre', nameInput),
      h('p', { class: 'note' }, icon('star', 16), team ? ` ELO actual: ${Math.round(shownTeamElo(team.elo))}. Cambia solo con los resultados de los partidos.` : ` Todos los clubes arrancan con ${DEFAULT_ELO} de ELO. Después sube o baja solo, según los resultados.`),
    ],
    onSubmit: async () => {
      const data = { name: nameInput.value, image: picker.getValue(), labelIds:labels.values() };
      const result = await app.session.run((s) => (team ? updateTeam(s, team.id, data) : createTeam(s, data)));
      if (team) toast('Equipo actualizado.', 'ok'); // al crear, la celebración ya avisa
      return result;
    },
  });
}

// ---------- Miembro ----------
function roleSelect(value, onlyPlayers = false) {
  const select = h('select', { required: true });
  for (const [kind, label] of Object.entries(ROLE_KINDS)) {
    const roles = ROLE_ORDER.filter((r) => ROLES[r].kind === kind && (!onlyPlayers || kind === 'player'));
    if (!roles.length) continue;
    select.append(h('optgroup', { label }, roles.map((r) => h('option', { value: r, selected: r === value }, ROLES[r].label))));
  }
  return select;
}

// Crea (teamId) o edita (person) a un miembro. Sin teamId ni person: crea un agente libre.
export async function openPersonForm({ person = null, teamId = null, defaultRole = 'delantero', coachOnly = false } = {}) {
  const state = app.session.state;
  const picker = imagePicker({
    allowUrl:true, current: person ? imageOf(state, person) : null,
    previewFor: () => person?h('img',{src:automaticArt(person,false),alt:'Retrato automático'}):h('span',null,'Retrato automático'),
  });
  const nameInput = h('input', { type: 'text', value: person ? person.name : '', maxlength: 80, required: true, placeholder: 'Nombre y apellido' });
  const roleInput = roleSelect(person ? person.role : defaultRole);
  if (coachOnly) roleInput.disabled = true;
  const initialElo = h('input',{type:'number',min:0,max:10000,step:'0.01',value:DEFAULT_ELO});
  const coachField = field('ELO inicial del DT',initialElo,'Los clubes nuevos arrancan en 500.');
  const second=h('select',{'aria-label':'Segundo cargo'},h('option',{value:''},'Sin segundo cargo'),
    ROLE_ORDER.map(r=>h('option',{value:r,selected:r===person?.secondRole},ROLES[r].label)));
  const labelInput = h('input', { type: 'text', value: person?.roleLabel || '', maxlength: 60, placeholder: 'Ej.: Preparador físico' });
  const descInput = h('textarea', { rows: 3, maxlength: 1000, placeholder: 'Opcional' }, person ? person.description : '');
  const labelField = field('Detalle del rol', labelInput, 'Opcional. Por ejemplo, la especialidad.');
  const eloNote = h('p',{class:'note'},'La Media depende del rendimiento y del prestigio federativo.');
  const sync = () => {
    for(const option of second.options) option.disabled=option.value===roleInput.value || (isPlayerRole(option.value) && isPlayerRole(roleInput.value));
    if(second.selectedOptions[0]?.disabled) second.value='';
    coachField.hidden = !!person || (roleInput.value !== 'dt' && second.value !== 'dt');
    initialElo.disabled = coachField.hidden;
    labelField.hidden = !ROLES[roleInput.value].allowsLabel;
    eloNote.hidden = !isPlayerRole(roleInput.value);
  };
  roleInput.addEventListener('change', sync);
  second.addEventListener('change',sync);
  sync();

  const title = coachOnly ? (teamId ? 'Crear y contratar DT' : 'Crear DT') : person ? `Editar a ${person.name}` : teamId ? 'Nuevo miembro' : 'Nuevo agente libre';
  return formModal({
    title,
    submitLabel: person ? 'Guardar cambios' : 'Agregar',
    body: [
      field('Foto', picker.el),
      field('Nombre', nameInput),
      field('Rol', roleInput),field('Segundo cargo',second),
      labelField,
      eloNote, coachField,
      field('Descripción', descInput),
    ],
    onSubmit: async () => {
      const data = {
        name: nameInput.value,
        role: roleInput.value, secondRole:second.value || null,
        ...(!coachField.hidden ? {coachElo: initialElo.value} : {}),
        roleLabel: labelInput.value,
        description: descInput.value,
        image: picker.getValue(),
      };
      let replaceDT = false;
      for (;;) {
        try {
          const after = watchTeam(person ? null : teamId);
          const result = await app.session.run((s) => (person ? updatePerson(s, person.id, { ...data, replaceDT }) : createPerson(s, { ...data, teamId, replaceDT })));
          app.flash([result.id]);
          toast(person ? 'Cambios guardados.' : 'Miembro agregado.', 'ok');
          after();
          return result;
        } catch (err) {
          if (err instanceof DomainError && err.code === 'DT_EXISTS' && !coachOnly && !replaceDT) {
            const ok = await confirmDialog({
              title: 'El club ya tiene director técnico',
              message: `${err.details.currentName} es el DT actual. Si seguís, pasa a ser agente libre y ${data.name || 'esta persona'} ocupa su lugar.`,
              confirmLabel: 'Reemplazar DT',
              danger: true,
            });
            if (!ok) throw new DomainError('No se hicieron cambios.', 'CANCELLED');
            replaceDT = true;
            continue;
          }
          throw err;
        }
      }
    },
  });
}

// ---------- Alta múltiple de jugadores ----------
export async function openBulkForm({ teamId }) {
  const names = h('textarea', { rows: 8, placeholder: '/a Juan Pérez\n/d Carlos Gómez\n/m Pedro Rodríguez\n/dt Marcelo López' });
  const role = roleSelect('mediocampista', true);
  const feedback = h('div', { role: 'status', hidden: true });
  return formModal({
    title: 'Agregar varios integrantes',
    submitLabel: 'Agregar integrantes',
    keepOpen: (result) => result.errors.length > 0,
    body: [
      field('Un integrante por línea', names, 'Podés escribir un nombre solo o usar un comando antes del nombre.'),
      field('Posición para las líneas sin comando', role),
      h('details', { class: 'bulk-commands' }, h('summary', null, 'Ver los 12 comandos'),
        h('dl', null, Object.entries(MEMBER_COMMANDS).map(([command, id]) => h('div', null, h('dt', null, `/${command}`), h('dd', null, ROLES[id].label))))),
      feedback,
    ],
    onSubmit: async () => {
      if (!names.value.trim()) throw new DomainError('Escribí al menos un nombre.', 'NAME_REQUIRED');
      const session = app.session;
      const after = watchTeam(teamId);
      let result;
      try {
        await session.run((s) => { result = createMembersFromLines(s, { teamId, text: names.value, defaultRole: role.value }); });
      } finally {
        if (result) {
          const { created, errors } = result;
          names.value = errors.map((error) => error.text).join('\n');
          feedback.hidden = !errors.length;
          feedback.replaceChildren(h('p', null, `${created.length} agregados · ${errors.length} pendientes de corregir`),
            h('ul', { class: 'bulk-errors' }, errors.map((error) => h('li', null, `Línea ${error.line} · ${error.message}`))));
          if (created.length && session === app.session) {
            app.flash(created.map((p) => p.id));
            after();
            app.refresh();
          }
        }
      }
      if (!result.errors.length) toast(`${result.created.length} integrantes agregados.`, 'ok');
      return result;
    },
  });
}

// ---------- Elegir destino para mover a una persona ----------
export function openMoveDialog({ person, onChoose }) {
  const state = app.session.state;
  const stint = state.index().activeByPerson.get(person.id);
  const teams = [...state.teams.values()].filter((t) => !t.archived && (!stint || t.id !== stint.teamId)).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const select = h('select', { required: true });
  select.append(h('option', { value: '', disabled: true, selected: true }, 'Elegí un equipo'));
  for (const t of teams) select.append(h('option', { value: t.id }, t.name));
  return formModal({
    title: stint ? `Transferir a ${person.name}` : `Fichar a ${person.name}`,
    submitLabel: stint ? 'Transferir' : 'Fichar',
    body: [field('Equipo de destino', select), !teams.length ? h('p', { class: 'muted' }, 'No hay otros equipos disponibles.') : null],
    onSubmit: async () => {
      if (!select.value) throw new DomainError('Elegí el equipo de destino.', 'NO_TEAM');
      return select.value;
    },
  }).then((teamId) => (teamId ? onChoose(teamId) : null));
}

