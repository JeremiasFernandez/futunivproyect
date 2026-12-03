import { h } from './dom.js';
import { sfx } from './sound.js';
import { motion } from './settings.js';
import { icon } from './icons.js';
import { crest } from './components.js';

// Sorteo de grupos animado. El resultado ya está decidido y guardado (es reproducible);
// acá solo se muestra, equipo por equipo, con bombos arriba y grupos abajo.
export function openDraw(state, season, { onClose } = {}) {
  const st = season.structure;
  const comp = state.competitions.get(season.competitionId);
  const mode = motion();
  const chips = new Map();
  const potsEl = h('div', { class: 'draw-pots' }, st.draw.pots.map((pot) => h('div', { class: 'draw-pot' }, h('h3', null, pot.tier ? `Bombo ${pot.tier}` : 'Bombo único'), h('div', { class: 'draw-chips' }, pot.teamIds.map((id) => { const chip = h('div', { class: 'draw-chip', title: state.teams.get(id).name }, crest(state, state.teams.get(id), 'sm')); chips.set(id, chip); return chip; })))));
  const slots = st.groups.map((g) => g.teamIds.map(() => h('li', { class: 'draw-slot' })));
  const groupsEl = h('div', { class: 'draw-groups' }, st.groups.map((g, gi) => h('div', { class: 'draw-group' }, h('h3', null, g.name), h('ul', null, slots[gi]))));
  const status = h('p', { class: 'draw-status', role: 'status' }, 'Listo para sortear');
  let done = false;
  let skip = mode === 'off';
  const nextSlot = new Array(st.groups.length).fill(0);

  const place = (entry) => {
    const team = state.teams.get(entry.teamId);
    const slot = slots[entry.groupIndex][nextSlot[entry.groupIndex]++];
    slot.append(crest(state, team, 'sm'), h('span', null, team.name));
    slot.classList.add('is-filled');
    chips.get(entry.teamId).classList.add('is-drawn');
    status.textContent = `${team.name} → ${st.groups[entry.groupIndex].name}`;
  };
  const skipBtn = h('button', { class: 'btn btn-small', type: 'button', onclick: () => { skip = true; } }, 'Saltar animación');
  const closeBtn = h('button', { class: 'btn btn-primary', type: 'button', hidden: true, onclick: close }, 'Continuar');
  const screen = h(
    'div',
    { class: 'draw-screen', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Sorteo de ${comp.name}` },
    h('div', { class: 'draw-head' }, h('div', null, h('p', { class: 'kicker' }, comp.name), h('h2', null, 'Sorteo de grupos')), h('div', { class: 'actions' }, skipBtn, closeBtn)),
    potsEl,
    status,
    groupsEl,
  );
  function close() {
    document.removeEventListener('keydown', onKey);
    screen.remove();
    document.body.classList.remove('modal-open');
    if (onClose) onClose();
  }
  const onKey = (e) => { if (e.key === 'Escape') (done ? close() : (skip = true)); };
  document.addEventListener('keydown', onKey);
  document.body.append(screen);
  document.body.classList.add('modal-open');
  sfx.play('open');

  (async () => {
    const delay = mode === 'full' ? 420 : 140;
    for (const entry of st.draw.order) {
      place(entry);
      if (!skip) {
        sfx.play('reveal');
        await new Promise((r) => setTimeout(r, delay));
      }
    }
    done = true;
    skipBtn.hidden = true;
    closeBtn.hidden = false;
    closeBtn.focus();
    status.replaceChildren(icon('check', 18), ' Sorteo completo');
    sfx.play('success');
  })();
  return { close };
}

