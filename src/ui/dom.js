// Utilidades mínimas de DOM. Todo el texto se inserta como nodos de texto (nunca innerHTML).
import { sfx } from './sound.js';
import { icon } from './icons.js';

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (['value', 'checked', 'disabled', 'selected', 'required', 'multiple'].includes(key)) el[key] = value;
    else if (key === 'htmlFor') el.setAttribute('for', value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(el, child);
    else el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function replace(el, ...children) {
  el.replaceChildren();
  append(el, children);
}

// ---------- Avisos ----------
// sound: nombre del sonido a reproducir; por defecto 'success' / 'error' según el tipo; null = silencio.
export function toast(message, kind = 'info', { sound } = {}) {
  const name = sound === undefined ? (kind === 'ok' ? 'success' : kind === 'error' ? 'error' : null) : sound;
  if (name) sfx.play(name);
  let host = document.getElementById('toasts');
  if (!host) {
    host = h('div', { id: 'toasts', 'aria-live': 'polite' });
    document.body.append(host);
  }
  const el = h('div', { class: `toast toast-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, kind === 'ok' ? icon('check', 18) : null, h('span', null, message));
  host.append(el);
  while (host.children.length > 3) host.firstChild.remove(); // nunca se apilan más de 3 avisos
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3200);
}

// ---------- Modales ----------
const modalStack = [];

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalStack.length) modalStack[modalStack.length - 1].close();
});

export function openModal({ title, content, wide = false }) {
  const previouslyFocused = document.activeElement;
  const titleId = `modal-title-${modalStack.length}-${Date.now()}`;
  let closed = false;
  const modal = {
    close() {
      if (closed) return;
      closed = true;
      backdrop.remove();
      modalStack.splice(modalStack.indexOf(modal), 1);
      sfx.play('close');
      if (!modalStack.length) document.body.classList.remove('modal-open');
      if (previouslyFocused && previouslyFocused.focus) previouslyFocused.focus();
      modal.onClose && modal.onClose();
    },
    onClose: null,
  };
  const backdrop = h(
    'div',
    { class: 'modal-backdrop', onmousedown: (e) => e.target === backdrop && modal.close() },
    h(
      'div',
      { class: `modal${wide ? ' modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
      h('div', { class: 'modal-head' }, h('h2', { id: titleId }, title), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cerrar', onclick: () => modal.close() }, '×')),
      h('div', { class: 'modal-body' }, content),
    ),
  );
  document.body.append(backdrop);
  document.body.classList.add('modal-open');
  sfx.play('open');
  modalStack.push(modal);
  const first = backdrop.querySelector('input:not([type=file]), select, textarea, .modal-body button');
  if (first) first.focus();
  return modal;
}

// Diálogo de confirmación. Devuelve una promesa con true/false.
export function confirmDialog({ title, message, confirmLabel = 'Confirmar', danger = false, typeToConfirm = null }) {
  return new Promise((resolve) => {
    let decided = false;
    const finish = (value) => {
      decided = true;
      modal.close();
      resolve(value);
    };
    const input = typeToConfirm ? h('input', { type: 'text', autocomplete: 'off', inputmode: /^\d{3}$/.test(typeToConfirm) ? 'numeric' : undefined, 'aria-label': 'Confirmación', oninput: sync }) : null;
    const okBtn = h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, type: 'button', disabled: !!typeToConfirm, onclick: () => finish(true) }, confirmLabel);
    function sync() {
      okBtn.disabled = input.value.trim() !== typeToConfirm;
    }
    const content = h(
      'div',
      { class: 'stack' },
      ...(Array.isArray(message) ? message : [message]).map((m) => h('p', null, m)),
      typeToConfirm ? h('label', { class: 'field' }, h('span', { class: 'field-label' }, `Para confirmar, escribí: ${typeToConfirm}`), input) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => finish(false) }, 'Cancelar'), okBtn),
    );
    const modal = openModal({ title, content });
    modal.onClose = () => {
      if (!decided) resolve(false);
    };
  });
}

// ---------- Formularios ----------
export function field(label, control, hint = null) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);
}

// Modal con formulario. onSubmit puede lanzar un error: se muestra dentro del formulario sin cerrarlo.
// Devuelve una promesa con el resultado de onSubmit, o null si se canceló.
export function formModal({ title, body, submitLabel = 'Guardar', onSubmit, keepOpen = () => false, wide = false, danger = false }) {
  return new Promise((resolve) => {
    let result = null;
    const errorBox = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const submitBtn = h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, type: 'submit' }, submitLabel);
    const form = h(
      'form',
      {
        class: 'stack',
        novalidate: true,
        onsubmit: async (e) => {
          e.preventDefault();
          if (submitBtn.disabled) return;
          errorBox.hidden = true;
          submitBtn.disabled = true;
          try {
            result = await onSubmit();
            if (!keepOpen(result)) modal.close();
          } catch (err) {
            errorBox.textContent = err && err.message ? err.message : 'No se pudo guardar.';
            errorBox.hidden = false;
          } finally {
            submitBtn.disabled = false;
          }
        },
      },
      body,
      errorBox,
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => modal.close() }, 'Cancelar'), submitBtn),
    );
    const modal = openModal({ title, content: form, wide });
    modal.onClose = () => resolve(result);
  });
}
