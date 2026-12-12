import { prestigeOf,setPrestige } from '../core/prestige.js';
import { h, openModal, toast, replace } from './dom.js';
import { app } from './app-context.js';
import { COACH_STABILITY, MATCH_BALANCE, matchBalance, manualResults } from '../core/simulation.js';
import { DEPARTURE_RATES, DEPARTURE_MODES, departureRate, departureMode } from '../core/decisions.js';
import { COACH_CREATION, coachCreation, exPlayerCoaches } from '../core/coachOrigins.js';
import { coachRetirementOn } from '../core/coachLife.js';
import { EVENT_FREQUENCIES, eventFrequency, autoEvents } from '../core/universeEvents.js';
import { sfx } from './sound.js';
import { icon } from './icons.js';
import { openCredits } from './credits.js';
import { APP_NAME, APP_VERSION } from '../core/constants.js';
import { MARKET_LEVELS, marketLevel } from '../core/transferMarket.js';

const KEY = 'tuligaza-settings-v1';
const DEFAULTS = { sound: true, volume: 60, hover: false, motion: 'auto', statistics: 'dynamic', teamCards: 'original', performance: false, dev: false };

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    /* sin almacenamiento: se usan los valores por defecto */
  }
  return { ...DEFAULTS };
}

export const settings = load();

// 'full' | 'reduced' | 'off', resolviendo la opción automática con la preferencia del sistema.
export function motion() {
  if (settings.performance) return 'off';
  if (settings.motion === 'auto') {
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    return reduce ? 'reduced' : 'full';
  }
  return settings.motion;
}

export function applySettings() {
  sfx.configure({ enabled: settings.sound, volume: settings.volume / 100, hover: settings.hover });
  document.documentElement.dataset.motion = motion();
  document.documentElement.dataset.teamCards = settings.teamCards;
  document.documentElement.dataset.perf = settings.performance ? 'on' : 'off';
}
// Modo rendimiento: para celulares o compus lentas. Solo cambia cómo se ve y cada cuánto se redibuja, nunca los partidos.
export const performanceMode = () => !!settings.performance;
// Modo desarrollador (escondido: se activa tocando 7 veces la versión en Acerca de). Suma atajos para probar, como
// simular un año o una copa entera de una: para jugar le sacan la gracia, por eso no están a la vista.
export const devMode = () => !!settings.dev;

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* no se pudo guardar: vale solo para esta sesión */
  }
  applySettings();
}

// ---------- Piezas ----------
// Cada opción es una fila: título y explicación a la izquierda, control a la derecha.
function option(title, hint, control, { wide = false } = {}) {
  return h('div', { class: `set-option${wide ? ' is-wide' : ''}` },
    h('div', { class: 'set-option-text' }, h('strong', null, title), hint ? h('small', null, hint) : null),
    h('div', { class: 'set-option-control' }, control));
}

function toggle(label, checked, onchange) {
  const input = h('input', { type: 'checkbox', class: 'switch', checked, 'aria-label': label, onchange: (e) => onchange(e.target.checked, e.target) });
  return input;
}

function select(label, entries, current, onchange) {
  return h('select', { 'aria-label': label, onchange: (e) => onchange(e.target.value, e.target) },
    entries.map(([value, text]) => h('option', { value, selected: value === current }, text)));
}

function group(title, ...rows) {
  return h('section', { class: 'set-group' }, title ? h('h3', null, title) : null, rows);
}

// Guarda una opción del universo. Si falla, avisa.
async function saveUniverse(mutate, { refresh = false } = {}) {
  try {
    await app.session.run((s) => { mutate(s); s.touchMeta(); });
    if (refresh) app.refresh();
  } catch {
    toast('No se pudo guardar el cambio.', 'error');
  }
}
const configToggle = (state, key, label, { on = (v) => v !== false } = {}) =>
  toggle(label, on(state.meta.config[key]), (value) => saveUniverse((s) => { s.meta.config[key] = value; }));

// La versión: tocarla 7 veces seguidas activa el modo desarrollador.
let taps = 0, tapTimer = null;
function versionTap() {
  return h('span', { class: 'set-version', style: 'cursor:default;user-select:none', onclick: () => {
    if (settings.dev) return;
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => { taps = 0; }, 1500);
    if (++taps < 7) return;
    taps = 0;
    settings.dev = true;
    persist();
    toast('Modo desarrollador activado.', 'ok');
    app.refresh?.();
    reopen();
  } }, `${APP_NAME} ${APP_VERSION}`);
}
// Vuelve a dibujar la pestaña abierta (para mostrar u ocultar la sección del modo desarrollador).
let reopen = () => {};

// ---------- Pestañas ----------
function screenTab() {
  const soundToggle = toggle('Activar sonidos', settings.sound, (value) => {
    if (!value) sfx.play('off');
    settings.sound = value;
    persist();
    sync();
    if (value) sfx.play('on');
  });
  const volume = h('input', { type: 'range', min: 0, max: 100, step: 5, value: settings.volume, 'aria-label': 'Volumen' });
  const volumeOut = h('output', { class: 'range-out' }, `${settings.volume}%`);
  volume.addEventListener('input', () => { settings.volume = Number(volume.value); volumeOut.textContent = `${settings.volume}%`; persist(); });
  volume.addEventListener('change', () => sfx.play('success'));
  const hoverToggle = toggle('Sonido al pasar el cursor', settings.hover, (value) => { settings.hover = value; persist(); sfx.play(value ? 'on' : 'off'); });
  const motionSelect = select('Animaciones', [['auto', 'Automáticas'], ['full', 'Completas'], ['reduced', 'Reducidas'], ['off', 'Sin animaciones']], settings.motion, (v) => { settings.motion = v; persist(); });
  // Con el modo rendimiento las animaciones van apagadas sí o sí.
  function syncMotion() { motionSelect.disabled = settings.performance; motionSelect.title = settings.performance ? 'Apagadas por el modo rendimiento' : ''; }
  syncMotion();
  function sync() { volume.disabled = !settings.sound; hoverToggle.disabled = !settings.sound; }
  sync();
  return [
    group('Sonido',
      option('Sonidos', 'Clics, goles, campeonatos y festejos.', soundToggle),
      option('Volumen', null, h('div', { class: 'range-row' }, volume, volumeOut)),
      option('Sonido al pasar el cursor', 'Un toquecito al pasar por los botones.', hoverToggle),
      h('button', { class: 'btn btn-small set-try', type: 'button', onclick: () => sfx.play('achievement') }, icon('volume', 16), 'Probar sonido')),
    group('Rendimiento',
      option('Modo rendimiento', 'Para celulares o compus lentas: apaga las animaciones, los desenfoques y las sombras pesadas. No cambia nada de los partidos.',
        toggle('Modo rendimiento', settings.performance, (value) => { settings.performance = value; persist(); syncMotion(); }))),
    group('Pantalla',
      option('Animaciones', 'Reducidas quita los efectos grandes y en movimiento. Sin animaciones los apaga del todo.',
        motionSelect),
      option('Estadísticas', 'Dinámico muestra las vistas con gráficos y tarjetas; compacto, las tablas de siempre.',
        select('Modo de estadísticas', [['dynamic', 'Dinámico'], ['compact', 'Compacto']], settings.statistics, (v) => { settings.statistics = v; persist(); app.refresh(); })),
      option('Tarjetas en celulares', 'Compacto achica las tarjetas en pantallas chicas.',
        select('Tarjetas en celulares', [['original', 'Original'], ['compact', 'Compacto']], settings.teamCards, (v) => { settings.teamCards = v; persist(); }))),
    group('Acerca de',
      option(versionTap(), 'Quién hizo el juego y qué se usó para armarlo.',
        h('button', { class: 'btn btn-small', type: 'button', onclick: openCredits }, icon('star', 16), 'Créditos'))),
    settings.dev ? group('Modo desarrollador',
      option('Modo desarrollador', 'Muestra los atajos para probar: «Simular hasta fin de año» y «Hasta el final» en ligas y copas.',
        toggle('Modo desarrollador', true, (value) => { if (!value) { settings.dev = false; persist(); toast('Modo desarrollador desactivado.', 'info'); app.refresh?.(); reopen(); } }))) : null,
    h('p', { class: 'set-note' }, icon('gear', 14), 'Estas opciones se guardan solo en este navegador y valen para todos tus universos.'),
  ];
}

function matchesTab(state) {
  return [
    group('En la cancha',
      option('Cuánto pesa el nivel en los partidos',
        'Controla todo lo que no es suerte: el ELO de clubes y jugadores, el DT, el ánimo, la edad, los rasgos y la localía. Un favorito claro (300 de ELO más) que juega de local gana más o menos el 55 % de sus partidos en Demasiado, 50 % en Mucho, 45 % en Normal y 43 % en Poco. En 100 % aleatorio todo es suerte y no hay localía. Vale para los partidos que se jueguen desde ahora.',
        select('Cuánto pesa el nivel en los partidos', Object.entries(MATCH_BALANCE), matchBalance(state), (v) => saveUniverse((s) => { s.meta.config.matchBalance = v; })), { wide: true }),
      option('Cargar resultados a mano', 'Sí: cada partido suma un botón «Cargar resultado» para poner cómo salió de verdad (por ejemplo, si lo jugaste con amigos). Podés elegir los goleadores y, en las copas, los penales. Simular sigue funcionando igual.',
        select('Cargar resultados a mano', [['no', 'No'], ['yes', 'Sí']], manualResults(state) ? 'yes' : 'no', (v) => saveUniverse((s) => { s.meta.config.manualResults = v === 'yes'; }, { refresh: true }))),
      option('Lesiones', 'Los jugadores pueden lesionarse y perderse fechas. Los más grandes, los calentones y los que recién vuelven se lesionan más. Los jugadores únicos nunca.',
        configToggle(state, 'injuries', 'Lesiones'))),
    group('Federación',
      option('Prestigio federativo (%)', 'Cuánto pesa el fútbol de este universo: sube la media de los jugadores y la cantidad de hinchas.',
        h('input', { type: 'number', min: 1, max: 100, step: 0.01, value: prestigeOf(state), 'aria-label': 'Prestigio federativo', onchange: async (e) => {
          const input = e.target;
          try { await app.session.run((s) => setPrestige(s, input.valueAsNumber)); await app.refresh(); }
          catch (error) { input.value = prestigeOf(app.session.state); toast(error.message, 'error'); }
        } }))),
  ];
}

function peopleTab(state) {
  return [
    group('Jugadores',
      option('Facilidad para irse de un club',
        'Los bajoneados, los odiados por la hinchada, los peleados con el DT o los que se sienten grandes para su club pueden querer irse. Con las salidas prendidas, cada club sube en promedio un juvenil cada dos temporadas. Desactivado: nadie se mueve, no hay peleas con el DT ni juveniles nuevos.',
        select('Facilidad para irse de un club', Object.entries(DEPARTURE_RATES), departureRate(state), (v) => saveUniverse((s) => { s.meta.config.departures = v; }, { refresh: true })), { wide: true }),
      option('Quién decide las salidas y los pases', 'Con "Te piden permiso" las salidas, los pases entre clubes y las renovaciones de figuras aparecen en Mercado → Pedidos. Un club nunca se queda incompleto por una salida.',
        select('Quién decide las salidas y los pases', Object.entries(DEPARTURE_MODES), departureMode(state), (v) => saveUniverse((s) => { s.meta.config.departureMode = v; }))),
      option('Mercado entre clubes',
        'Los clubes compran y venden jugadores solos durante todo el año, según su plata, los puestos que les faltan y su ambición. Los jugadores tienen contrato por años: al vencer se renueva o se van libres. Con "Te piden permiso" (la opción de arriba), cada pase y cada renovación de una figura te llega a Pedidos.',
        select('Mercado entre clubes', Object.entries(MARKET_LEVELS), marketLevel(state), (v) => saveUniverse((s) => { s.meta.config.market = v; }, { refresh: true })), { wide: true }),
      option('Fichajes de agentes libres', 'Los clubes que compiten fichan jugadores sin club cuando les faltan: al empezar cada temporada eligen por turnos (los grandes van por los de mejor media, los chicos apuestan por los nuevos) y durante la temporada pueden sumar a alguien suelto. Un club incompleto se completa solo.',
        configToggle(state, 'freeAgents', 'Fichajes de agentes libres')),
      option('Retiro de jugadores', 'Cada jugador cumple un año por cada año del universo. Desde los 32 baja su nivel; desde los 35 puede colgar los botines, y a los 40 casi todos ya se retiraron (también los libres). Los de clubes de jugador único son eternos.',
        configToggle(state, 'retirement', 'Retiro de jugadores', { on: (v) => v === true }))),
    group('Técnicos',
      option('Estabilidad de los técnicos', 'Qué tan seguido hay renuncias y despidos.',
        select('Estabilidad de los técnicos', Object.entries(COACH_STABILITY), state.meta.config.coachStability ?? 'normal', (v) => saveUniverse((s) => { s.meta.config.coachStability = v; }))),
      option('DTs nuevos', 'Los DT que cargaste vos van primero cuando un club busca técnico. "Solo si faltan": el juego inventa un DT únicamente cuando no queda ninguno libre. "Nunca": no aparece ningún DT inventado; las vacantes se cubren con los DT que ya existen y con ex jugadores, y si no hay nadie el club espera.',
        select('DTs nuevos', Object.entries(COACH_CREATION), coachCreation(state), (v) => saveUniverse((s) => { s.meta.config.coachCreation = v; }))),
      option('Ex jugadores como DT', 'Algunos jugadores que se retiran se vuelven DT, y un ídolo retirado puede agarrar su club como interino. Con "No", ningún retirado pasa a ser DT.',
        select('Ex jugadores como DT', [['yes', 'Sí'], ['no', 'No']], exPlayerCoaches(state) ? 'yes' : 'no', (v) => saveUniverse((s) => { s.meta.config.exPlayerCoaches = v === 'yes'; }))),
      option('Retiro de técnicos', 'Desde los 64 años un DT puede dejar la dirección técnica, y a los 72 ya se retiraron todos. También se retiran los que pasan muchos años sin club. Apagado: ningún DT se retira, aunque los jugadores sí. Independiente del retiro de jugadores.',
        toggle('Retiro de técnicos', coachRetirementOn(state.meta.config), (value) => saveUniverse((s) => { s.meta.config.coachRetirement = value; })))),
  ];
}

function clubsTab(state) {
  return [
    group('Clubes',
      option('Economía', 'Los clubes cobran entradas, socios, sponsors y premios, y pagan sueldos. Los pases tienen precio y un club inhibido no puede fichar. La plata nunca cambia los partidos.',
        configToggle(state, 'economy', 'Economía de los clubes')),
      option('Vida de los clubes', 'ADN del club, presidentes con ideales, rasgos y elecciones, estadios que se agrandan, épocas, eventos sorpresa y semana de clásico. Tampoco cambia los partidos.',
        configToggle(state, 'clubLife', 'Vida de los clubes')),
      option('Poderes de dios', 'Botón ✨ Poderes en cada club, jugador y DT: lluvia de dólares, deudas, escándalos, sanciones de la AFA, bendiciones, maldiciones, rayos, milagros y más. Gratis y en secreto: el mundo nunca sabe que fuiste vos.',
        configToggle(state, 'powers', 'Poderes de dios'))),
    group('Prensa',
      option('Eventos y noticias', 'La Tribuna: resultados, fichajes, figuras, lesiones, tribunas y todo lo que pasa en el universo.',
        configToggle(state, 'pressEnabled', 'Sistema de eventos y noticias')),
      option('Eventos de vestuario', 'Cada tanto un jugador plantea algo (una oferta, un aumento, la capitanía, un pibe de las inferiores…) y el club elige entre dos opciones con consecuencias reales. Esperan en el buzón de arriba. Nunca pasan en clubes de un solo jugador.',
        select('Eventos de vestuario', Object.entries(EVENT_FREQUENCIES), eventFrequency(state), (v) => saveUniverse((s) => { s.meta.config.eventFrequency = v; }, { refresh: true }))),
      option('Eventos automáticos', 'Sí: el juego elige solo, 50 % y 50 %, y lo anota en el vestuario. No: decidís vos; si no contestás en 3 fechas, el club elige la opción prudente.',
        select('Eventos automáticos', [['no', 'No'], ['yes', 'Sí']], autoEvents(state) ? 'yes' : 'no', (v) => saveUniverse((s) => { s.meta.config.autoEvents = v === 'yes'; })))),
  ];
}

const TABS = [
  ['screen', 'Pantalla y sonido', 'volume', false, screenTab],
  ['matches', 'Partidos', 'ball', true, matchesTab],
  ['people', 'Jugadores y DT', 'free', true, peopleTab],
  ['clubs', 'Clubes y prensa', 'teams', true, clubsTab],
];
let lastTab = 'screen';

export function openSettings() {
  const session = app.session;
  const tabs = TABS.filter(([, , , universe]) => !universe || session);
  if (!tabs.some(([id]) => id === lastTab)) lastTab = tabs[0][0];
  const body = h('div', { class: 'set-body' });
  const scope = h('p', { class: 'set-scope' });
  const buttons = tabs.map(([id, label, art]) => h('button', { type: 'button', role: 'tab', class: 'set-tab', onclick: () => open(id) }, icon(art, 18), h('span', null, label)));
  function open(id) {
    lastTab = id;
    const tab = tabs.find(([t]) => t === id);
    buttons.forEach((b, i) => b.setAttribute('aria-selected', String(tabs[i][0] === id)));
    scope.hidden = !tab[3];
    scope.replaceChildren(icon('ball', 14), h('span', null, 'Solo para este universo: ', h('strong', null, session?.state.meta.name ?? '')));
    replace(body, tab[4](session?.state));
  }
  const modal = openModal({
    title: 'Configuración',
    wide: true,
    content: h('div', { class: 'set' },
      tabs.length > 1 ? h('nav', { class: 'set-tabs', role: 'tablist', 'aria-label': 'Secciones de la configuración' }, buttons) : null,
      scope, body,
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => modal.close() }, 'Listo'))),
  });
  open(lastTab);
  reopen = () => { if (body.isConnected) open(lastTab); };
  return modal;
}
