// El resumen del año («Wrapped»): historias a pantalla completa, una tarjeta por vez. Tocás a la derecha para
// seguir y a la izquierda para volver. Cierra con la gala de premios: Revelación, Guante, Bota, DT y el Balón
// de Oro con suspenso (se van descartando los candidatos hasta que queda uno).
// Los datos salen de state.meta.awards[año] (core/awards.js), que se calculan una sola vez al cerrar el año.
import { h, toast } from './dom.js';
import { crest, avatar } from './components.js';
import { icon } from './icons.js';
import { sfx } from './sound.js';
import { confetti } from './fx.js';
import { motion } from './settings.js';
import { app } from './app-context.js';
import { placaWrapped } from './placas.js';
import { awardsOf, awardLabel, AWARD_KINDS, giveYearAwards, markAwardsSeen, winnerOf } from '../core/awards.js';
import { leagueBatchRunning } from '../core/leagueBatch.js';

const fmt = (n, d = 0) => Number(n ?? 0).toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
const money = (n) => `$${fmt(n)}`;
const still = () => motion() === 'off';

function teamCrest(state, id, name, size = 'md') {
  return crest(state, state.teams.get(id) ?? { id: id ?? 'x', name: name ?? '?' }, size);
}
function personPic(state, id, name, size = 'lg') {
  return avatar(state, state.persons.get(id) ?? { id: id ?? 'x', name: name ?? '?' }, size);
}
const line = (i, ...children) => h('div', { class: 'wr-in', style: `--i:${i}` }, ...children);

// ---------- Tarjetas ----------
function intro(state, rec) {
  return { tone: 'night', el: [
    line(0, h('p', { class: 'wr-kicker' }, state.meta.name)),
    line(1, h('h2', { class: 'wr-huge' }, `Tu Año ${rec.year}`)),
    line(2, h('p', { class: 'wr-lead' }, 'Lo que pasó, quién la rompió y quién se lleva los premios.')),
    line(4, h('p', { class: 'wr-hint' }, 'Tocá para seguir ›')),
  ], share: null };
}

function numbersCard(state, rec) {
  const n = rec.numbers;
  const stat = (i, value, label) => line(i, h('div', { class: 'wr-stat' }, h('strong', null, value), h('span', null, label)));
  return { tone: 'blue', el: [
    line(0, h('p', { class: 'wr-kicker' }, 'El año en números')),
    h('div', { class: 'wr-stats' },
      stat(1, fmt(n.matches), n.matches === 1 ? 'partido' : 'partidos'),
      stat(2, fmt(n.goals), n.goals === 1 ? 'gol' : 'goles'),
      stat(3, fmt(n.average, 1), 'goles por partido'),
      stat(4, fmt(n.yellows + n.reds), `tarjetas (${fmt(n.reds)} rojas)`)),
    n.commonScore ? line(5, h('p', { class: 'wr-lead' }, 'El resultado que más se repitió: ', h('b', null, n.commonScore), `\u00a0(${plural(n.commonCount, 'vez', 'veces')}).`)) : null,
    n.attendance ? line(6, h('p', { class: 'wr-small' }, `${fmt(n.attendance)} personas pasaron por las canchas.`)) : null,
  ], share: { kicker: `Año ${rec.year} en números`, title: `${fmt(n.goals)} goles`, lines: [
    { text: 'Partidos', value: fmt(n.matches) }, { text: 'Goles por partido', value: fmt(n.average, 1) },
    { text: 'Tarjetas', value: fmt(n.yellows + n.reds) }, ...(n.commonScore ? [{ text: 'Resultado más repetido', value: n.commonScore }] : [])] } };
}

function championsCard(state, rec) {
  const list = rec.champions.slice(0, 6);
  return { tone: 'gold', el: [
    line(0, h('p', { class: 'wr-kicker' }, rec.champions.length === 1 ? 'El campeón del año' : 'Los campeones del año')),
    h('ul', { class: 'wr-list' }, list.map((c, i) => line(i + 1, h('li', null, teamCrest(state, c.teamId, c.teamName),
      h('div', null, h('b', null, c.teamName), h('small', null, c.third ? `${c.compName} · Tercer puesto` : c.compName + (c.label ? ` · ${c.label}` : '')),
        c.figureName || c.coachName ? h('small', { class: 'wr-dim' }, [c.coachName ? `DT ${c.coachName}` : null, c.figureName ? `figura ${c.figureName}` : null].filter(Boolean).join(' · ')) : null),
      icon('trophy', 22))))),
    rec.champions.length > list.length ? line(8, h('p', { class: 'wr-small' }, `…y ${plural(rec.champions.length - list.length, 'título más', 'títulos más')}.`)) : null,
  ], sound: 'achievement',
  share: { kicker: `Año ${rec.year}`, title: rec.champions.length === 1 ? 'El campeón' : 'Los campeones', lines: list.map((c) => ({ teamId: c.teamId, text: c.teamName, value: c.compName })) } };
}

function movesCard(state, rec) {
  const up = rec.moves.filter((m) => m.up), down = rec.moves.filter((m) => !m.up);
  const row = (m, i) => line(i, h('li', null, teamCrest(state, m.teamId, m.teamName, 'sm'), h('div', null, h('b', null, m.teamName), m.toName ? h('small', null, `a ${m.toName}`) : null)));
  return { tone: 'green', el: [
    line(0, h('p', { class: 'wr-kicker' }, 'Subidas y bajadas')),
    up.length ? h('div', null, line(1, h('h3', { class: 'wr-up' }, '⬆️ Festejan el ascenso')), h('ul', { class: 'wr-list wr-list-sm' }, up.slice(0, 5).map((m, i) => row(m, i + 2)))) : null,
    down.length ? h('div', null, line(5, h('h3', { class: 'wr-down' }, '⬇️ Se van a la B')), h('ul', { class: 'wr-list wr-list-sm' }, down.slice(0, 5).map((m, i) => row(m, i + 6)))) : null,
  ], share: { kicker: `Año ${rec.year}`, title: 'Ascensos y descensos', lines: [...up.slice(0, 4).map((m) => ({ teamId: m.teamId, text: m.teamName, value: '⬆ Asciende' })),
    ...down.slice(0, 4).map((m) => ({ teamId: m.teamId, text: m.teamName, value: '⬇ Desciende' }))] } };
}

function swingsCard(state, rec) {
  const { up, down } = rec.swings;
  const block = (i, r, good) => line(i, h('div', { class: `wr-swing ${good ? 'is-good' : 'is-bad'}` }, teamCrest(state, r.id, r.teamName, 'lg'),
    h('div', null, h('small', null, good ? 'La sorpresa' : 'La decepción'), h('b', null, r.teamName),
      h('span', null, `${good ? '+' : ''}${fmt(r.delta)} de ELO (${fmt(r.from)} → ${fmt(r.to)})`))));
  return { tone: 'violet', el: [
    line(0, h('p', { class: 'wr-kicker' }, 'Para arriba y para abajo')),
    up ? block(1, up, true) : null,
    down ? block(3, down, false) : null,
  ], share: { kicker: `Año ${rec.year}`, title: 'Sorpresa y decepción', lines: [
    ...(up ? [{ teamId: up.id, text: `La sorpresa: ${up.teamName}`, value: `+${fmt(up.delta)}` }] : []),
    ...(down ? [{ teamId: down.id, text: `La decepción: ${down.teamName}`, value: fmt(down.delta) }] : [])] } };
}

function matchCard(state, rec) {
  const m = rec.match;
  return { tone: 'red', el: [
    line(0, h('p', { class: 'wr-kicker' }, 'El partido del año')),
    line(1, h('div', { class: 'wr-match' },
      h('div', null, teamCrest(state, m.homeId, m.homeName, 'lg'), h('b', null, m.homeName)),
      h('strong', { class: 'wr-score' }, `${m.home}–${m.away}`),
      h('div', null, teamCrest(state, m.awayId, m.awayName, 'lg'), h('b', null, m.awayName)))),
    m.pens ? line(2, h('p', { class: 'wr-small' }, `Penales ${m.pens.home}–${m.pens.away}`)) : null,
    line(3, h('p', { class: 'wr-lead' }, m.compName, m.upset ? ' · ¡Batacazo!' : '')),
    line(4, h('a', { class: 'btn btn-small wr-link', href: `#/u/${state.meta.id}/match/${m.matchId}`, onclick: () => closeWrapped() }, 'Ver el partido')),
  ], share: { kicker: `Año ${rec.year} · El partido del año`, title: `${m.home}–${m.away}`, lines: [
    { teamId: m.homeId, text: m.homeName, value: String(m.home) }, { teamId: m.awayId, text: m.awayName, value: String(m.away) }, { text: m.compName, value: '' }] } };
}

function transferCard(state, rec) {
  const t = rec.transfer;
  return { tone: 'teal', el: [
    line(0, h('p', { class: 'wr-kicker' }, 'El fichaje del año')),
    line(1, personPic(state, t.personId, t.name, 'xl')),
    line(2, h('h2', { class: 'wr-big' }, t.name)),
    line(3, h('div', { class: 'wr-route' }, t.fromName ? teamCrest(state, t.fromId, t.fromName, 'sm') : null, h('span', null, '→'), teamCrest(state, t.toId, t.toName, 'sm'))),
    line(4, h('p', { class: 'wr-lead' }, t.fromName ? `De ${t.fromName} a ${t.toName}` : `Llegó a ${t.toName}`)),
    line(5, h('strong', { class: 'wr-money' }, money(t.fee))),
  ], share: { kicker: `Año ${rec.year} · El fichaje del año`, title: t.name, lines: [{ teamId: t.toId, text: t.fromName ? `${t.fromName} → ${t.toName}` : t.toName, value: money(t.fee) }] } };
}

function recordsCard(state, rec) {
  const s = rec.streak;
  return { tone: 'orange', el: [
    line(0, h('p', { class: 'wr-kicker' }, 'Récords y rachas')),
    h('ul', { class: 'wr-list wr-list-sm' }, rec.records.map((r, i) => line(i + 1, h('li', null, h('span', { class: 'wr-emoji' }, '📈'),
      h('div', null, h('b', null, r.name), h('small', null, `${r.holder} · ${fmt(r.value, Number.isInteger(r.value) ? 0 : 1)} ${r.unit}`.trim())))))),
    s ? line(5, h('div', { class: 'wr-swing is-good' }, teamCrest(state, s.teamId, s.teamName, 'md'),
      h('div', null, h('small', null, 'La racha invicta más larga'), h('b', null, s.teamName), h('span', null, `${s.value} partidos sin perder`)))) : null,
  ], share: { kicker: `Año ${rec.year}`, title: 'Récords y rachas', lines: [...rec.records.map((r) => ({ text: `${r.name}: ${r.holder}`, value: `${fmt(r.value, Number.isInteger(r.value) ? 0 : 1)}` })),
    ...(s ? [{ teamId: s.teamId, text: `Invicto: ${s.teamName}`, value: `${s.value} PJ` }] : [])] } };
}

function farewellCard(state, rec) {
  return { tone: 'night', el: [
    line(0, h('p', { class: 'wr-kicker' }, 'Gracias por tanto')),
    h('ul', { class: 'wr-list' }, rec.farewells.map((f, i) => line(i + 1, h('li', null, personPic(state, f.id, f.name, 'md'),
      h('div', null, h('b', null, f.name), h('small', null, `Se retiró a los ${f.age} en ${f.teamName}`),
        h('small', { class: 'wr-dim' }, `${plural(f.played, 'partido', 'partidos')} · ${plural(f.goals, 'gol', 'goles')} · ${plural(f.assists, 'asistencia', 'asistencias')}`)))))),
  ], share: { kicker: `Año ${rec.year}`, title: 'Las despedidas', lines: rec.farewells.map((f) => ({ text: f.name, value: `${f.played} PJ · ${f.goals} G` })) } };
}

// Premio simple: sobre cerrado, tocás y aparece el ganador.
function awardCard(state, rec, kind) {
  const a = rec.awards[kind];
  const info = AWARD_KINDS[kind];
  const detail = {
    rookie: () => `${a.age} años · nota ${fmt(a.rating, 2)} en ${plural(a.played, 'partido', 'partidos')}`,
    glove: () => `${plural(a.cleanSheets, 'valla invicta', 'vallas invictas')} · nota ${fmt(a.rating, 2)}`,
    boot: () => `${plural(a.goals, 'gol', 'goles')} en ${plural(a.played, 'partido', 'partidos')}`,
    coach: () => `${a.won} G · ${a.drawn} E · ${a.lost} P${a.titles ? ` · ${plural(a.titles, 'título', 'títulos')}` : ''}`,
  }[kind]();
  const winner = h('div', { class: 'wr-winner' },
    kind === 'coach' ? personPic(state, a.id, a.name, 'xl') : personPic(state, a.id, a.name, 'xl'),
    h('h2', { class: 'wr-big' }, a.name),
    h('p', { class: 'wr-team' }, teamCrest(state, a.teamId, a.teamName, 'sm'), a.teamName),
    h('p', { class: 'wr-lead' }, detail));
  const card = { tone: 'gold', locked: true, el: null, share: { kicker: `Año ${rec.year} · ${info.label}`, title: a.name, lines: [{ teamId: a.teamId, text: a.teamName, value: '' }, { text: detail, value: '' }] } };
  const envelope = h('button', { class: 'wr-envelope', type: 'button', onclick: (e) => { e.stopPropagation(); card.reveal(); } },
    h('span', { class: 'wr-trophy' }, info.emoji), h('span', null, 'Tocá para revelar'));
  const stage = h('div', { class: 'wr-stage' }, envelope);
  card.reveal = () => {
    if (!card.locked) return false;
    card.locked = false;
    sfx.play('reveal');
    setTimeout(() => sfx.play('achievement'), 180);
    stage.replaceChildren(winner);
    winner.classList.add('is-revealed');
    return true;
  };
  card.el = [line(0, h('p', { class: 'wr-kicker' }, 'Premios del año')), line(1, h('h2', { class: 'wr-award' }, `${info.emoji} ${info.label}`)), stage];
  return card;
}

function ballonCard(state, rec) {
  const a = rec.awards.ballon;
  const title = awardLabel(state, 'ballon');
  const winner = winnerOf(rec, 'ballon');
  const rows = a.candidates.map((c, i) => h('li', { class: 'wr-cand', style: `--i:${i}` },
    h('span', { class: 'wr-cand-rank' }, i + 1),
    personPic(state, c.id, c.name, 'sm'),
    h('div', { class: 'wr-cand-main' }, h('b', null, c.name),
      h('small', null, `${c.teamName} · nota ${fmt(c.rating, 2)}${c.titles ? ` · ${plural(c.titles, 'título', 'títulos')}` : ''}`),
      h('div', { class: 'wr-bar' }, h('i', { style: `width:${Math.max(3, c.chance)}%` }))),
    h('strong', { class: 'wr-chance' }, `${c.chance} %`)));
  const upset = a.rank >= 4;
  const result = h('div', { class: 'wr-ballon-result' });
  const card = { tone: 'ballon', locked: true, el: null,
    share: { kicker: `Año ${rec.year}`, title, lines: [{ teamId: winner.teamId, text: `🏆 ${winner.name}`, value: `${winner.chance} %` },
      ...a.candidates.filter((c) => c.id !== winner.id).map((c) => ({ teamId: c.teamId, text: c.name, value: `${c.chance} %` }))] } };
  const button = h('button', { class: 'btn btn-primary wr-reveal', type: 'button', onclick: (e) => { e.stopPropagation(); card.reveal(); } }, '🥁 Revelar al ganador');
  card.reveal = () => {
    if (!card.locked || card.revealing) return false;
    card.revealing = true;
    button.disabled = true;
    button.textContent = 'Y el ganador es…';
    const losers = a.candidates.map((c, i) => i).filter((i) => a.candidates[i].id !== a.winnerId).reverse();
    const step = still() ? 250 : 950;
    losers.forEach((i, k) => setTimeout(() => {
      rows[i].classList.add('is-out');
      sfx.play('stadiumHeart');
    }, step * (k + 1)));
    setTimeout(() => {
      card.locked = false;
      rows[a.rank - 1].classList.add('is-winner');
      button.remove();
      sfx.play(upset ? 'stadiumUpset' : 'stadiumGoal');
      setTimeout(() => sfx.play('achievement'), 350);
      if (!still()) confetti(2400);
      result.replaceChildren(...[
        upset ? h('p', { class: 'wr-upset' }, '¡Batacazo!') : null,
        h('h2', { class: 'wr-big' }, winner.name),
        h('p', { class: 'wr-lead' }, upset ? `Nadie lo esperaba: tenía ${winner.chance} % de chances.` : `Se lo lleva con ${fmt(winner.rating, 2)} de nota media${winner.titles ? ` y ${plural(winner.titles, 'título', 'títulos')}` : ''}.`)].filter(Boolean));
      setTimeout(() => result.scrollIntoView({ block: 'end', behavior: still() ? 'auto' : 'smooth' }), 120);
    }, step * (losers.length + 1) + 300);
    return true;
  };
  card.el = [
    line(0, h('p', { class: 'wr-kicker' }, 'El gran premio')),
    line(1, h('h2', { class: 'wr-award' }, `🏆 ${title}`)),
    line(2, h('p', { class: 'wr-small' }, 'Los 5 con mejor nota media del año. Los títulos suman chances.')),
    h('ol', { class: 'wr-cands' }, rows),
    result, button,
  ];
  return card;
}

function outro(state, rec) {
  return { tone: 'night', el: [
    line(0, h('p', { class: 'wr-kicker' }, state.meta.name)),
    line(1, h('h2', { class: 'wr-huge' }, `Fin del Año ${rec.year}`)),
    line(2, h('p', { class: 'wr-lead' }, 'Los premios quedan en la vitrina de cada uno y en Estadísticas → Premios.')),
    line(3, h('button', { class: 'btn btn-primary', type: 'button', onclick: (e) => { e.stopPropagation(); closeWrapped(); } }, '¡A por el próximo año!')),
  ], share: null };
}

function buildCards(state, rec) {
  const out = [intro(state, rec), numbersCard(state, rec)];
  if (rec.champions.length) out.push(championsCard(state, rec));
  if (rec.moves.length) out.push(movesCard(state, rec));
  if (rec.swings && (rec.swings.up || rec.swings.down)) out.push(swingsCard(state, rec));
  if (rec.match) out.push(matchCard(state, rec));
  if (rec.transfer) out.push(transferCard(state, rec));
  if (rec.records.length || rec.streak) out.push(recordsCard(state, rec));
  if (rec.farewells.length) out.push(farewellCard(state, rec));
  for (const kind of ['rookie', 'glove', 'boot', 'coach']) if (rec.awards[kind]) out.push(awardCard(state, rec, kind));
  if (rec.awards.ballon) out.push(ballonCard(state, rec));
  out.push(outro(state, rec));
  return out;
}

// ---------- Visor ----------
let open = null;

export function wrappedOpen() { return !!open; }

export function closeWrapped() {
  if (!open) return;
  const { root, onKey, session, year } = open;
  open = null;
  document.removeEventListener('keydown', onKey, true);
  root.classList.add('is-leaving');
  setTimeout(() => root.remove(), still() ? 0 : 260);
  sfx.play('close');
  if (session && app.session === session) session.run((s) => markAwardsSeen(s, year)).catch(() => {});
}

export function openWrapped(session, year) {
  const state = session.state;
  const rec = awardsOf(state)[year];
  if (!rec || open) return false;
  const cards = buildCards(state, rec);
  let at = 0;
  const bars = h('div', { class: 'wr-bars' }, cards.map(() => h('i', null, h('b'))));
  const body = h('div', { class: 'wr-body' });
  const share = h('button', { class: 'wr-tool', type: 'button', title: 'Compartir esta tarjeta', 'aria-label': 'Compartir esta tarjeta', onclick: async (e) => {
    e.stopPropagation();
    const data = cards[at].share;
    if (!data) return;
    share.disabled = true;
    try {
      const how = await placaWrapped(state, data);
      if (how === 'descargada') toast('Imagen descargada.', 'ok');
      else if (how === 'compartida') toast('Imagen compartida.', 'ok');
    } catch (err) { toast(err?.message || 'No se pudo generar la imagen.', 'error'); } finally { share.disabled = false; }
  } }, icon('share', 18));
  const close = h('button', { class: 'wr-tool', type: 'button', title: 'Cerrar', 'aria-label': 'Cerrar el resumen', onclick: (e) => { e.stopPropagation(); closeWrapped(); } }, '✕');
  const card = h('div', { class: 'wr-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Resumen del Año ${year}` }, bars,
    h('div', { class: 'wr-top' }, h('span', { class: 'wr-brand' }, `Año ${year}`), share, close), body);
  const root = h('div', { class: 'wrapped' }, card);
  const show = (i, dir = 1) => {
    at = Math.max(0, Math.min(cards.length - 1, i));
    const c = cards[at];
    card.dataset.tone = c.tone;
    body.replaceChildren(h('div', { class: `wr-page ${dir < 0 ? 'from-left' : ''}` }, c.el));
    [...bars.children].forEach((b, k) => b.classList.toggle('is-done', k <= at));
    share.hidden = !c.share;
    if (c.sound) setTimeout(() => sfx.play(c.sound), 200);
  };
  const next = () => {
    const c = cards[at];
    if (c.locked && c.reveal) { c.reveal(); return; }
    if (c.revealing && c.locked) return;
    if (at === cards.length - 1) { closeWrapped(); return; }
    sfx.play('nav');
    show(at + 1);
  };
  const back = () => { if (at > 0) { sfx.play('nav'); show(at - 1, -1); } };
  card.addEventListener('click', (e) => {
    if (e.target.closest('a, button')) return;
    const r = card.getBoundingClientRect();
    if (e.clientX - r.left < r.width * 0.3) back(); else next();
  });
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeWrapped(); }
    else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') { if (e.target.closest?.('button') && e.key !== 'ArrowRight') return; e.preventDefault(); next(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
  };
  document.addEventListener('keydown', onKey, true);
  open = { root, onKey, session, year };
  document.body.append(root);
  sfx.play('open');
  show(0);
  return true;
}

// Después de cada pantalla: si terminó un año, se entregan los premios y se abre el resumen (una sola vez).
// Espera a que no haya festejos, ventanas ni partidos en vivo encima.
let checking = false;
export async function maybeWrapped(session) {
  if (checking || open || !session) return;
  checking = true;
  try {
    let year = null;
    await session.run((s) => { year = giveYearAwards(s); });
    const rec = awardsOf(session.state);
    const pending = year ?? Object.values(rec).filter((r) => !r.seen).map((r) => r.year).sort((a, b) => b - a)[0];
    if (pending == null) return;
    const busy = () => leagueBatchRunning(session) || document.querySelector('.modal-backdrop, .celebrate, .broadcast, .tour-dim, .tour-offer, .tour-end');
    const start = Date.now();
    while (busy()) {
      if (app.session !== session || Date.now() - start > 10 * 60 * 1000) return;
      await new Promise((r) => setTimeout(r, 700));
    }
    if (app.session !== session || open) return;
    await new Promise((r) => setTimeout(r, still() ? 0 : 500));
    if (app.session === session && !busy()) openWrapped(session, pending);
  } catch (error) {
    console.error(error);
  } finally {
    checking = false;
  }
}
