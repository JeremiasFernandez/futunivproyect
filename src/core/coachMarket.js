// ---------- Mercado de DT (V0.25.1) ----------
// Un club grande puede ir por el DT de un club más chico aunque tenga contrato: le paga una indemnización.
// Pasa por los mismos rumores que los jugadores (kind 'coach'). El ambicioso o el mercenario se va fácil; el leal o el
// que dirige a su club del corazón casi nunca. Con "Te piden permiso", el rumor de nivel 4 queda en Pedidos.
import { isCoach } from './constants.js';
import { createRng } from './prng.js';
import { activeStintOf, headCoachOf } from './selectors.js';
import { gloryRanks } from './coaches.js';
import { reputationOf, coachSalary, shiftReputation } from './coachReputation.js';
import { coachTrait, coachMilestone } from './coachLife.js';
import { isDevoted } from './fanClubs.js';
import { movePerson } from './transfers.js';
import { publish } from './press.js';
import { money, bookClub } from './economy.js';
import { addRumor, raiseRumor, endRumor, liveRumors, rumorById } from './rumors.js';

const ADVANCE = [0, 0.3, 0.3, 0.35];
const COLD = 12;

const roundFee = (n) => { if (n <= 0) return 0; const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return Math.round(n / p) * p; };

// Indemnización: lo que le queda de contrato (en sueldos) con un mínimo de un año.
export function coachRelease(state, stint) {
  const person = state.persons.get(stint.personId);
  const salary = stint.contract?.salary ?? coachSalary(reputationOf(state, person));
  return roundFee(salary * Math.max(1, stint.contract?.remaining ?? 1) * 1.2);
}

function eligible(team) {
  return team && !team.archived && !team.soloPlayerId && !team.national;
}

// Busca un DT mejor que el propio en un club más chico.
function scout(state, team, ctx, rng) {
  const ranks = gloryRanks(state);
  const r = ranks.get(team.id) ?? 1;
  if (r > 0.5) return null; // solo los clubes de la mitad de arriba salen a buscar
  if (liveRumors(state).some((x) => x.kind === 'coach' && x.teamId === team.id)) return null;
  const mine = headCoachOf(state, team.id);
  const mineRep = mine ? reputationOf(state, mine) : 0;
  const chased = new Set(liveRumors(state).filter((x) => x.kind === 'coach').map((x) => x.personId));
  const budget = ctx.budgetOf(team);
  let best = null;
  for (const st of state.stints.values()) {
    if (!isCoach(st) || st.toSeq != null || st.secondRole || st.contract?.renewal || st.teamId === team.id) continue;
    if ((ranks.get(st.teamId) ?? 1) < r + 0.2) continue;
    const p = state.persons.get(st.personId);
    if (!p || p.secondRole || p.archived || chased.has(p.id)) continue;
    const rep = reputationOf(state, p);
    if (rep < mineRep + 150) continue;
    if (budget < coachRelease(state, st) + coachSalary(rep) * 0.5) continue;
    const score = rep + rng.next() * 200;
    if (!best || score > best.score) best = { st, p, rep, score };
  }
  if (!best) return null;
  return addRumor(state, { kind: 'coach', personId: best.p.id, teamId: team.id, fromTeamId: best.st.teamId, level: 1,
    fee: coachRelease(state, best.st), note: mine ? `quiere reemplazar a ${mine.name}` : 'busca DT' });
}

function problem(state, r) {
  const p = state.persons.get(r.personId), team = state.teams.get(r.teamId);
  if (!p || p.archived || p.retired || !eligible(team)) return 'ya no se da';
  const st = activeStintOf(state, p.id);
  if (!st || st.teamId !== r.fromTeamId || !isCoach(st)) return `${p.name} ya no dirige a ese club`;
  if (st.contract?.renewal) return `${p.name} está renovando`;
  return null;
}

// ¿Quiere irse? El ambicioso y el mercenario, casi siempre; el leal y el que está en su club, casi nunca.
function willing(state, p, st) {
  if (isDevoted(p, st.teamId)) return 0.08;
  if (coachTrait(state, p, 'leal')) return 0.12;
  if (coachTrait(state, p, 'ambicioso') || coachTrait(state, p, 'mercenario')) return 0.75;
  return 0.4;
}

function step(state, r, team, ctx, rng) {
  const p = state.persons.get(r.personId), from = state.teams.get(r.fromTeamId);
  const st = activeStintOf(state, p.id);
  if (r.level === 1) { raiseRumor(state, r, 2); return; }
  if (r.level === 2) {
    if (rng.next() >= willing(state, p, st)) {
      endRumor(state, r, 'fell', `${p.name} prefirió quedarse en ${from.name}`);
      publish(state, `dt-se-queda-${r.id}`, 'Banquillos', `${p.name} le dice que no a ${team.name}`,
        `${team.name} lo tentó, pero ${p.name} sigue en ${from.name}.`, from.id, p.id, { minor: true });
      return;
    }
    r.fee = coachRelease(state, st);
    raiseRumor(state, r, 3);
    publish(state, `dt-tienta-${r.id}`, 'Banquillos', `${team.name} va por ${p.name}`,
      `${p.name} escucha la propuesta. ${from.name} pide ${money(r.fee)} de indemnización.`, team.id, p.id, { minor: true });
    return;
  }
  if (ctx.budgetOf(team) < r.fee) { endRumor(state, r, 'fell', `a ${team.name} no le alcanza la indemnización`); return; }
  raiseRumor(state, r, 4);
  if (ctx.askMode) { r.pending = true; state.touchMeta(); return; }
  completeCoachMove(state, r);
}

export function completeCoachMove(state, r) {
  const p = state.persons.get(r.personId), team = state.teams.get(r.teamId), from = state.teams.get(r.fromTeamId);
  const st = activeStintOf(state, p.id);
  if (st?.contract) { st.contract.exitReason = 'se lo llevó ' + team.name; state.put('stints', st); }
  try { movePerson(state, p.id, team.id, { replaceDT: true, fee: r.fee, kind: 'transfer' }); }
  catch (e) { endRumor(state, r, 'fell', e.message); return { stale: true, why: e.message }; }
  // La indemnización la cobra el club que se queda sin DT.
  bookClub(state, from, 'sales', r.fee, `Indemnización por ${p.name} (${team.name})`);
  bookClub(state, team, 'purchases', -r.fee, `Indemnización a ${from.name} por ${p.name}`);
  const fresh = state.persons.get(p.id);
  shiftReputation(state, fresh, 40);
  coachMilestone(state, fresh, { kind: 'transfer', teamId: team.id, text: `${team.name} lo fue a buscar a ${from.name}` });
  endRumor(state, r, 'done');
  publish(state, `dt-pase-${r.id}`, 'Banquillos', `${team.name} se lleva a ${p.name} de ${from.name}`,
    `Pagó ${money(r.fee)} de indemnización. ${from.name} tendrá que buscar otro DT.`, team.id, p.id, { minor: r.fee < 2_000_000 });
  return { moved: true, personId: p.id, toTeamId: team.id };
}

export function coachMarketAfterMatch(state, match, ctx) {
  for (const id of [match.homeId, match.awayId]) {
    const team = state.teams.get(id);
    if (!eligible(team)) continue;
    const rng = createRng(`${state.meta.seed}|mercado-dt|${id}|${match.id}`);
    for (const r of liveRumors(state)) {
      if (r.kind !== 'coach' || r.teamId !== id) continue;
      if (r.pending) { const why = problem(state, r); if (why) endRumor(state, r, 'fell', why); continue; }
      r.idle = (r.idle ?? 0) + 1;
      if (r.idle > COLD) { endRumor(state, r, 'fell', 'se enfrió'); continue; }
      if (rng.next() >= ADVANCE[r.level]) continue;
      const why = problem(state, r);
      if (why) { endRumor(state, r, 'fell', why); continue; }
      step(state, r, team, ctx, rng);
    }
    if (rng.next() < ctx.chance * 0.6) scout(state, team, ctx, rng);
  }
}

// ---------- Pedidos ----------
export function pendingCoachOffers(state) {
  // Solo lee (se usa al dibujar): los que ya no se pueden hacer se cierran al responder o al avanzar el mercado.
  return liveRumors(state).filter((r) => r.kind === 'coach' && r.pending && !problem(state, r));
}

export function answerCoachOffer(state, rumorId, accept) {
  const r = rumorById(state, rumorId);
  if (!r || r.end || !r.pending) return { stale: true };
  const why = problem(state, r);
  if (why) { endRumor(state, r, 'fell', why); return { stale: true, why }; }
  if (!accept) {
    endRumor(state, r, 'denied', 'lo frenaste');
    return { moved: false };
  }
  r.pending = false;
  return completeCoachMove(state, r);
}

export function answerAllCoachOffers(state, accept) {
  let n = 0;
  for (const r of pendingCoachOffers(state)) if (answerCoachOffer(state, r.id, accept).moved) n++;
  return n;
}
