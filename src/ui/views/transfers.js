import { mediaOf } from '../../core/prestige.js';
import { mediaBadge } from '../components.js';
import { valueText } from '../economyParts.js';
import { economyEnabled, economyOf, playerValue, canAfford, money } from '../../core/economy.js';
import { h, replace } from '../dom.js';
import { app } from '../app-context.js';
import { universeShell, transferTabs } from '../shell.js';
import { emptyState, personLink, teamLink, crest, avatar, posClass, showElo } from '../components.js';
import { moveWithChecks } from '../actions.js';
import { icon } from '../icons.js';
import { activeTeams, activePersons, teamOf, allTransfers } from '../../core/selectors.js';
import { isPlayerRole, ROLES } from '../../core/constants.js';

const KIND_TEXT = { transfer: 'Transferencia', signing: 'Fichaje', release: 'Baja', loan: 'Préstamo', loanEnd: 'Vuelta de préstamo' };
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const FREE = '__free__';
const PAGE = 40; // la lista y el historial se dibujan de a 40 (con cientos de jugadores, dibujar todo tarda segundos en un celular)

// Mercado de pases: elegís la figurita, elegís el destino y cerrás el trato.
export function transfersView() {
  const state = app.session.state;
  const teams = activeTeams(state).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const players = activePersons(state).filter((p) => isPlayerRole(p.role));
  const sel = { player: null, dest: undefined }; // dest: undefined sin elegir | FREE | teamId

  const dealPlayer = h('div', { class: 'deal-slot' });
  const dealDest = h('div', { class: 'deal-slot' });
  const confirmBtn = h('button', { class: 'btn btn-primary btn-lg', type: 'button', disabled: true, onclick: submit }, icon('transfer', 20), 'Transferir');
  const deal = h('section', { class: 'deal panel' }, h('h2', { class: 'sr-only' }, 'Nueva transferencia'), dealPlayer, h('div', { class: 'deal-arrow' }, icon('arrow', 36)), dealDest, confirmBtn);

  const playerList = h('div', { class: 'pick-list', role: 'group', 'aria-label': 'Jugadores' });
  const destGrid = h('div', { class: 'pick-grid', role: 'group', 'aria-label': 'Destino' });
  const filter = h('input', { type: 'search', placeholder: 'Filtrar jugadores por nombre', 'aria-label': 'Filtrar jugadores' });

  function fromTeam() {
    return sel.player ? teamOf(state, sel.player) : null;
  }

  let shown = PAGE;
  function drawPlayers() {
    const q = norm(filter.value.trim());
    const groups = new Map();
    for (const p of players) {
      if (q && !norm(p.name).includes(q)) continue;
      const key = (teamOf(state, p.id) || { id: FREE }).id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }
    replace(playerList);
    const order = [...teams.map((t) => t.id), FREE];
    let left = shown, total = 0;
    for (const key of order) total += groups.get(key)?.length ?? 0;
    for (const key of order) {
      const list = groups.get(key);
      if (!list || left <= 0) continue;
      const part = list.sort((a, b) => a.name.localeCompare(b.name, 'es')).slice(0, left);
      left -= part.length;
      playerList.append(
        h('h3', { class: 'pick-group' }, key === FREE ? 'Agentes libres' : state.teams.get(key).name),
        ...part.map((p) =>
          h('button', { class: `pick pick-player ${posClass(p.role)}`, type: 'button', 'data-id': p.id, 'aria-pressed': String(sel.player === p.id), onclick: () => pickPlayer(p.id) },
            avatar(state, p, 'md'), h('span', { class: 'pick-text' }, h('strong', null, p.name), h('small', null, ROLES[p.role].label)), mediaBadge(mediaOf(state,p))),
        ),
      );
    }
    if (!total) playerList.append(h('p', { class: 'muted pick-empty' }, 'Ningún jugador coincide.'));
    else if (total > shown) playerList.append(h('button', { type: 'button', class: 'btn btn-small pick-more', onclick: () => { shown += PAGE * 2; drawPlayers(); } },
      `Ver más (${total - shown})`), h('p', { class: 'muted small pick-empty' }, 'O buscalo por nombre.'));
  }

  // Elegir no redibuja la lista entera: solo marca el botón.
  function pickPlayer(id) {
    sel.player = id; sel.dest = undefined;
    for (const b of playerList.querySelectorAll('.pick-player')) b.setAttribute('aria-pressed', String(b.dataset.id === id));
    drawDest(); drawDeal();
  }

  function drawDest() {
    replace(destGrid);
    if (!sel.player) {
      destGrid.append(h('p', { class: 'muted pick-empty' }, 'Primero elegí un jugador.'));
      return;
    }
    const from = fromTeam();
    for (const t of teams) {
      const here = from && from.id === t.id;
      destGrid.append(h('button', { class: 'pick pick-team', type: 'button', disabled: here, 'aria-pressed': sel.dest === t.id, onclick: () => { sel.dest = t.id; drawDest(); drawDeal(); } }, crest(state, t, 'md'), h('span', { class: 'pick-text' }, h('strong', null, t.name), here ? h('small', null, 'Su club actual') : null)));
    }
    if (from) destGrid.append(h('button', { class: 'pick pick-team pick-free', type: 'button', 'aria-pressed': sel.dest === FREE, onclick: () => { sel.dest = FREE; drawDest(); drawDeal(); } }, h('span', { class: 'free-icon' }, icon('free', 26)), h('span', { class: 'pick-text' }, h('strong', null, 'Agente libre'), h('small', null, 'Liberar al jugador'))));
  }

  function drawDeal() {
    const p = sel.player ? state.persons.get(sel.player) : null;
    const from = fromTeam();
    replace(dealPlayer, p ? [avatar(state, p, 'xl'), h('strong', null, p.name), h('small', null, from ? from.name : 'Agente libre'), valueText(state, p) ? h('span', { class: 'deal-value' }, valueText(state, p)) : null] : [h('div', { class: 'deal-empty' }, icon('free', 34)), h('small', null, 'Elegí un jugador')]);
    const destTeam = sel.dest && sel.dest !== FREE ? state.teams.get(sel.dest) : null;
    if (destTeam) replace(dealDest, [crest(state, destTeam, 'xl'), h('strong', null, destTeam.name), h('small', null, 'Destino')]);
    else if (sel.dest === FREE) replace(dealDest, [h('div', { class: 'deal-empty' }, icon('free', 34)), h('strong', null, 'Agente libre'), h('small', null, 'Destino')]);
    else replace(dealDest, [h('div', { class: 'deal-empty' }, icon('teams', 34)), h('small', null, 'Elegí el destino')]);
    if (destTeam && from && p && economyEnabled(state) && !from.soloPlayerId && !destTeam.soloPlayerId) {
      const fee = playerValue(state, p, { team: from });
      const after = economyOf(state, destTeam).money - fee;
      dealDest.append(h('span', { class: `deal-value${canAfford(state, destTeam, fee) ? '' : ' is-down'}`, title: 'La caja del club después del pase' }, `Caja: ${money(after)}`));
    }
    confirmBtn.disabled = !(p && sel.dest);
    const text = sel.dest === FREE ? 'Liberar' : from ? 'Transferir' : 'Fichar';
    replace(confirmBtn, icon('transfer', 20), text);
    dealPlayer.classList.toggle('is-filled', !!p);
    dealDest.classList.toggle('is-filled', !!sel.dest);
  }

  async function submit() {
    if (!sel.player || !sel.dest) return;
    await moveWithChecks(sel.player, sel.dest === FREE ? null : sel.dest);
  }

  filter.addEventListener('input', () => { shown = PAGE; drawPlayers(); });
  drawPlayers();
  drawDest();
  drawDeal();

  const xs = allTransfers(state);
  const row = (x) => h('li', null, h('span', { class: `chip chip-${x.kind}` }, KIND_TEXT[x.kind]), personLink(state, x.personId), h('span', { class: 'muted small' }, ROLES[x.role].label), h('span', { class: 'move-route' }, teamLink(state, x.fromTeamId), h('span', { class: 'muted' }, ' → '), teamLink(state, x.toTeamId)), x.fee ? h('strong', { class: 'move-fee' }, money(x.fee)) : null);
  const rows = h('ul', { class: 'list list-rows' });
  let histShown = 0;
  const moreHist = h('button', { type: 'button', class: 'btn btn-small', onclick: () => moreRows() });
  function moreRows() {
    rows.append(...xs.slice(histShown, histShown + PAGE).map(row));
    histShown = Math.min(xs.length, histShown + PAGE);
    moreHist.textContent = `Ver ${Math.min(PAGE, xs.length - histShown)} más (quedan ${xs.length - histShown})`;
    moreHist.hidden = histShown >= xs.length;
  }
  if (xs.length) moreRows();
  const history = h(
    'section',
    { class: 'panel' },
    h('h2', null, `Historial de movimientos (${xs.length})`),
    xs.length
      ? [rows, h('div', { class: 'more-row' }, moreHist)]
      : emptyState('Sin movimientos todavía', 'Las transferencias, fichajes y bajas quedan registradas acá, con el jugador siempre en su mismo perfil.', null, 'transfer'),
  );

  const ready = players.length && teams.length;
  return universeShell({
    active: 'transfers',
    content: [
      transferTabs(state.meta.id, 'transfers'),
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'kicker' }, 'Mercado'), h('h1', null, 'Transferencias'))),
      ready
        ? [deal, h('div', { class: 'two-col market' }, h('section', { class: 'panel' }, h('h2', null, '1 · Elegí al jugador'), filter, playerList), h('section', { class: 'panel' }, h('h2', null, '2 · Elegí el destino'), destGrid))]
        : h('section', { class: 'panel' }, emptyState('El mercado todavía no abrió', !teams.length ? 'Necesitás al menos un equipo y un jugador para registrar transferencias.' : 'Todavía no hay jugadores en este universo. Agregalos desde el perfil de un equipo.', null, 'transfer')),
      history,
    ],
  });
}
