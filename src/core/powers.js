import { DomainError } from './errors.js';
import { createRng } from './prng.js';
import { getTeam } from './teams.js';
import { economyEnabled, bookClub, squadValue, wageBill, money } from './economy.js';
import { shiftFans } from './fans.js';
import { clubLifeEnabled } from './clubTraits.js';
import { oustPresident, grantStadium, damageStadium } from './clubLife.js';
import { publish } from './press.js';
import { isCoach, isPlayerRole } from './constants.js';
import { lifeOf, shiftMood, applyInjury, addMilestone, INJURY_TYPES } from './lives.js';
import { activeStintOf } from './selectors.js';
import { forceDeparture } from './decisions.js';
import { coachMilestone, coachLifeOf } from './coachLife.js';

// ---------- Poderes de dios ----------
// Gratis, directos y anónimos: el mundo nunca sabe que fuiste vos. Las noticias cuentan una causa
// terrenal (un juicio, un empresario, un incendio). El único registro de la verdad es el historial
// de poderes (state.meta.powers), que solo ve el usuario.

export const powersEnabled = (state) => state.meta.config.powers !== false;

export const CLUB_POWERS = {
  rain: { emoji: '💸', label: 'Lluvia de dólares', kind: 'help', text: 'Le cae plata a la caja: una herencia, una venta de terrenos, derechos de TV atrasados.', needs: 'economy' },
  patron: { emoji: '🤝', label: 'Mecenas', kind: 'help', text: 'Un empresario misterioso duplica los sponsors durante un tiempo.', needs: 'economy' },
  debt: { emoji: '📉', label: 'Endeudar', kind: 'debt', text: 'Le aparece una deuda por el monto que elijas. Si es grande, queda inhibido para fichar.', needs: 'economy' },
  party: { emoji: '🎉', label: 'Fiesta popular', kind: 'help', text: 'La hinchada se enamora de golpe del club.' },
  scandal: { emoji: '😡', label: 'Escándalo', kind: 'punish', text: 'Se destapa una interna: cae el presidente, asume otro y la hinchada explota.', needs: 'club' },
  afa: { emoji: '🧾', label: 'Inspección de la AFA', kind: 'punish', text: 'Multa y quita de puntos en la liga que está jugando.' },
  fire: { emoji: '🔥', label: 'Incendio en la tribuna', kind: 'punish', text: 'Se clausura una parte de la cancha durante algunos partidos de local.', needs: 'club' },
  stadium: { emoji: '🏗️', label: 'Ampliar el estadio', kind: 'help', text: 'Una obra que no le cuesta nada al club.', needs: 'club' },
};
export const DEBT_REASONS = ['Juicio laboral', 'Préstamo impagable', 'Fideicomiso que salió mal', 'Deuda con la AFA', 'Embargo judicial', 'Estafa de un dirigente'];
const RAIN_REASONS = ['Herencia de un socio', 'Venta de terrenos', 'Derechos de TV atrasados', 'Premio de una rifa', 'Donación anónima'];
const PATRONS = ['un empresario petrolero', 'un fondo de inversión árabe', 'un magnate de la soja', 'un ex jugador millonario', 'una empresa de apuestas'];

const pick = (rng, list) => list[rng.int(list.length)];
const positive = (n, what, max = 1e12) => {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v) || v <= 0 || v > max) throw new DomainError(`Elegí ${what} mayor que cero.`, 'BAD_AMOUNT');
  return v;
};

function activeLeague(state, teamId) {
  return [...state.seasons.values()].find((s) => s.status === 'active' && s.structure?.kind === 'league' && s.participantIds.includes(teamId)) ?? null;
}

// Cuánto es "mucha plata" para este club: una temporada de sueldos.
export function clubScale(state, team) {
  return Math.max(100_000, Math.round(wageBill(squadValue(state, team.id)) / 1000) * 1000);
}

export function recordPower(state, entry) {
  const log = state.meta.powers ?? [];
  const n = (state.meta.powerCount ?? 0) + 1;
  state.meta.powerCount = n;
  state.meta.powers = [{ id: 'g' + n, n, seq: state.meta.seq, ...entry }, ...log].slice(0, 300);
  state.touchMeta();
  return state.meta.powers[0];
}

export function useClubPower(state, teamId, power, params = {}) {
  if (!powersEnabled(state)) throw new DomainError('Los poderes están desactivados en Configuración.', 'POWERS_OFF');
  const def = CLUB_POWERS[power];
  if (!def) throw new DomainError('Ese poder no existe.', 'BAD_POWER');
  const team = getTeam(state, teamId);
  if (team.archived) throw new DomainError('El club está archivado.', 'ARCHIVED');
  if (def.needs === 'economy' && (!economyEnabled(state) || team.soloPlayerId)) throw new DomainError('Este poder necesita la economía activada (y un club con plantel).', 'NEEDS_ECONOMY');
  if (def.needs === 'club' && (!clubLifeEnabled(state) || team.soloPlayerId)) throw new DomainError('Este poder necesita la vida de los clubes activada.', 'NEEDS_CLUB');
  const seq = state.meta.seq;
  const rng = createRng(`${state.meta.seed}|poder|${power}|${team.id}|${(state.meta.powerCount ?? 0) + 1}`);
  let text, headline, body;

  switch (power) {
    case 'rain': {
      const amount = positive(params.amount, 'un monto');
      const why = pick(rng, RAIN_REASONS);
      bookClub(state, team, 'events', amount, why, seq);
      shiftFans(state, team, 6, seq, 'Llegó plata fresca');
      text = `Le diste ${money(amount)} (${why.toLowerCase()})`;
      headline = `${team.name} recibe ${money(amount)}`;
      body = `${why}: entran ${money(amount)} a la tesorería de ${team.name}. Los socios se frotan las manos.`;
      break;
    }
    case 'patron': {
      const seasons = Math.min(3, Math.max(1, Math.round(Number(params.seasons) || 1)));
      const name = pick(rng, PATRONS);
      team.patron = { name, matches: seasons * 38, mult: 1 };
      state.put('teams', team);
      shiftFans(state, team, 10, seq, 'Llega un mecenas');
      text = `Le mandaste un mecenas (${name}) por ${seasons} ${seasons === 1 ? 'temporada' : 'temporadas'}`;
      headline = `Un mecenas desembarca en ${team.name}`;
      body = `Detrás del acuerdo está ${name}: los sponsors de ${team.name} se duplican.`;
      break;
    }
    case 'debt': {
      const amount = positive(params.amount, 'cuánto le deben');
      const why = DEBT_REASONS.includes(params.reason) ? params.reason : pick(rng, DEBT_REASONS);
      bookClub(state, team, 'debts', -amount, why, seq);
      const scale = clubScale(state, team);
      shiftFans(state, team, -Math.min(30, 6 + 15 * amount / scale), seq, why);
      text = `Lo endeudaste en ${money(amount)} (${why.toLowerCase()})`;
      headline = `${team.name} debe ${money(amount)}`;
      body = `${why}: ${team.name} queda debiendo ${money(amount)}. Preocupación en los socios.`;
      break;
    }
    case 'party': {
      shiftFans(state, team, 40, seq, 'Una fiesta inolvidable en la cancha');
      text = 'Le hiciste una fiesta popular';
      headline = `Fiesta en ${team.name}`;
      body = `Banderazo, fuegos artificiales y una tribuna que no para de cantar: los hinchas de ${team.name} viven un momento soñado.`;
      break;
    }
    case 'scandal': {
      const { oldName, winner } = oustPresident(state, team, seq, 'Escándalo');
      shiftFans(state, team, -40, seq, 'Escándalo en la directiva');
      text = `Destapaste un escándalo: cayó ${oldName}`;
      headline = `Escándalo en ${team.name}: renuncia ${oldName}`;
      body = `Audios filtrados y una interna feroz terminan con la gestión de ${oldName}. Asume ${winner.name}. La hinchada, furiosa.`;
      break;
    }
    case 'afa': {
      const fine = Math.max(0, Math.round(Number(params.fine) || 0));
      const points = Math.max(0, Math.round(Number(params.points) || 0));
      if (!fine && !points) throw new DomainError('Elegí una multa, una quita de puntos o las dos.', 'BAD_AMOUNT');
      if (fine && (!economyEnabled(state) || team.soloPlayerId)) throw new DomainError('La multa necesita la economía activada.', 'NEEDS_ECONOMY');
      const league = points ? activeLeague(state, team.id) : null;
      if (points && !league) throw new DomainError(`${team.name} no está jugando una liga ahora: no hay puntos para quitar.`, 'NO_LEAGUE');
      if (fine) bookClub(state, team, 'debts', -fine, 'Multa de la AFA', seq);
      if (league) {
        league.penalties = { ...(league.penalties ?? {}), [team.id]: (league.penalties?.[team.id] ?? 0) + points };
        state.put('seasons', league);
      }
      shiftFans(state, team, -15, seq, 'Sanción de la AFA');
      const parts = [fine ? `una multa de ${money(fine)}` : null, points ? `${points} ${points === 1 ? 'punto' : 'puntos'} menos` : null].filter(Boolean).join(' y ');
      text = `La AFA lo sancionó con ${parts}`;
      headline = `La AFA sanciona a ${team.name}`;
      body = `Tras una inspección, ${team.name} recibe ${parts}${league ? ` en ${state.competitions.get(league.competitionId)?.name ?? 'la liga'}` : ''}.`;
      break;
    }
    case 'fire': {
      const matches = Math.min(20, Math.max(1, Math.round(Number(params.matches) || 5)));
      const pct = Math.min(0.9, Math.max(0.1, Number(params.pct) || 0.5));
      damageStadium(state, team, pct, matches, seq);
      shiftFans(state, team, -8, seq, 'Incendio en la tribuna');
      text = `Incendiaste la tribuna: ${Math.round(pct * 100)} % clausurado por ${matches} partidos`;
      headline = `Incendio en la cancha de ${team.name}`;
      body = `Un incendio destruyó parte de las tribunas: ${Math.round(pct * 100)} % del estadio queda clausurado por ${matches} partidos de local.`;
      break;
    }
    case 'stadium': {
      const seats = positive(params.seats, 'cuántos lugares', 500_000);
      const { add, capacity } = grantStadium(state, team, seats, seq);
      shiftFans(state, team, 8, seq, 'Estadio más grande');
      text = `Le ampliaste el estadio (+${add.toLocaleString('es-AR')} lugares)`;
      headline = `${team.name} estrena tribunas`;
      body = `Gracias a un acuerdo con el gobierno local, la cancha de ${team.name} crece hasta ${capacity.toLocaleString('es-AR')} lugares sin que el club ponga un peso.`;
      break;
    }
  }
  publish(state, `poder-${power}-${team.id}-${(state.meta.powerCount ?? 0) + 1}`, power === 'afa' || power === 'debt' ? 'Economía' : 'Club', headline, body, team.id, null);
  return recordPower(state, { target: { type: 'team', id: team.id }, power, emoji: def.emoji, kind: def.kind, label: def.label, text });
}

export const powersLog = (state) => state.meta.powers ?? [];

// ---------- Poderes sobre personas ----------
export const PLAYER_POWERS = {
  bless: { emoji: '🙏', label: 'Bendecir', kind: 'help', text: 'Durante los partidos que elijas juega como nunca, casi no se lesiona y anda feliz.' },
  curse: { emoji: '🧿', label: 'Maldecir', kind: 'punish', text: 'Durante los partidos que elijas es un desastre: rinde poco, se lesiona fácil y trae mala suerte.' },
  bolt: { emoji: '⚡', label: 'Rayo', kind: 'punish', text: 'Se lesiona ya mismo, con la gravedad que elijas.' },
  miracle: { emoji: '✨', label: 'Milagro', kind: 'help', text: 'Se cura de una lesión al instante o se saca años de encima.' },
  whisper: { emoji: '💬', label: 'Susurro', kind: 'mixed', text: 'Le susurrás al oído: lo ponés feliz, lo bajoneás, lo convencés de irse o de quedarse.' },
  pdebt: { emoji: '💰', label: 'Deuda personal', kind: 'debt', text: 'Se endeuda por el monto que elijas: va a buscar un contrato mejor y puede pedir irse. Al cambiar de club, la paga.' },
};
export const COACH_POWERS = {
  shield: { emoji: '🔒', label: 'Contrato blindado', kind: 'help', text: 'Durante los partidos que elijas no lo pueden echar, pase lo que pase.' },
  prodigy: { emoji: '🧠', label: 'Prodigio', kind: 'help', text: 'Lee los partidos como nadie: 8 de cada 10 veces elige el planteo (defensa, equilibrio o ataque) que le gana al del rival, sin importar su filosofía. Es para siempre; usalo de nuevo para sacárselo.' },
  hotSeat: { emoji: '🪓', label: 'Silla caliente', kind: 'punish', text: 'La directiva le exige todo (salir campeón en cada torneo) y lo echa con 2 partidos sin ganar. La hinchada lo mira con lupa: cada resultado pega el triple.' },
};
// Sirve igual para jugadores y DT (ver personPowersFor).
export const REJUVENATE = { emoji: '⏳', label: 'Rejuvenecer', kind: 'help', text: 'Le borrás años de encima: vuelve a tener la edad que elijas, hasta un mínimo de 20. Si estaba retirado, vuelve: el jugador queda libre para que lo fiche un club y el DT queda disponible para dirigir. Desde ahí sigue cumpliendo años como cualquiera.' };
export const REJUVENATE_MIN_AGE = 20;
const personAge = (state, person) => (isPlayerRole(person.role) ? lifeOf(state, person).age : coachLifeOf(state, person).age);

export const WHISPERS = { happy: 'Ponerlo feliz', sad: 'Bajonearlo', leave: 'Que pida irse', stay: 'Que se quede (y no pida irse por un buen tiempo)' };
export const SEVERITIES = { leve: 'Leve (1 a 2 partidos)', media: 'Media (2 a 7 partidos)', grave: 'Grave (8 a 24 partidos)' };

export function personPowersFor(state, person) {
  if (!person || person.archived) return {};
  const out = {};
  if (isPlayerRole(person.role) && !person.retired) Object.assign(out, PLAYER_POWERS);
  if (isCoach(person) && activeStintOf(state, person.id)) Object.assign(out, COACH_POWERS);
  else if (isCoach(person)) out.prodigy = COACH_POWERS.prodigy;
  if ((isPlayerRole(person.role) || isCoach(person)) && (person.retired || personAge(state, person) > REJUVENATE_MIN_AGE)) out.rejuvenate = REJUVENATE;
  return out;
}

export function usePersonPower(state, personId, power, params = {}) {
  if (!powersEnabled(state)) throw new DomainError('Los poderes están desactivados en Configuración.', 'POWERS_OFF');
  const person = state.persons.get(personId);
  const def = personPowersFor(state, person)[power];
  if (!def) throw new DomainError('Ese poder no se puede usar con esta persona.', 'BAD_POWER');
  const seq = state.meta.seq;
  const stint = activeStintOf(state, person.id);
  const teamId = stint?.teamId ?? null;
  const club = teamId ? state.teams.get(teamId).name : null;
  const rng = createRng(`${state.meta.seed}|poder|${power}|${person.id}|${(state.meta.powerCount ?? 0) + 1}`);
  let text, news = null;
  const matchesParam = (d) => Math.min(38, Math.max(1, Math.round(Number(params.matches) || d)));

  if (power === 'bless' || power === 'curse') {
    const life = lifeOf(state, person);
    const matches = matchesParam(power === 'bless' ? 5 : 5);
    life.spell = { kind: power, matches };
    shiftMood(life, power === 'bless' ? 25 : -25, seq, power === 'bless' ? 'Anda con una confianza bárbara' : 'Nada le sale');
    state.put('persons', person);
    text = `${power === 'bless' ? 'Lo bendijiste' : 'Lo maldijiste'} por ${matches} partidos`;
    news = power === 'bless'
      ? [`${person.name}, en estado de gracia`, `${person.name} llega a los próximos partidos en su mejor momento: entrena como nunca y contagia${club ? ` a todo ${club}` : ''}.`]
      : [`Mala racha para ${person.name}`, `Problemas personales y mala suerte: ${person.name} atraviesa un momento oscuro${club ? ` en ${club}` : ''}.`];
  } else if (power === 'bolt') {
    const life = lifeOf(state, person);
    const severity = SEVERITIES[params.severity] ? params.severity : 'media';
    const options = INJURY_TYPES.filter((t) => t.severity === severity);
    const type = options[rng.int(options.length)];
    const matches = type.min + rng.int(type.max - type.min + 1);
    applyInjury(state, person, life, { name: type.name, severity, matches, teamId }, seq, null);
    state.put('persons', person);
    text = `Le tiraste un rayo: ${type.name.toLowerCase()} (${matches} partidos afuera)`;
    if (severity !== 'grave') news = [`Se lesionó ${person.name}`, `${person.name} sufrió una ${type.name.toLowerCase()} en el entrenamiento y estará afuera ${matches === 1 ? 'un partido' : `${matches} partidos`}.`];
  } else if (power === 'miracle') {
    const life = lifeOf(state, person);
    if (params.mode === 'young') {
      const years = Math.min(15, Math.max(1, Math.round(Number(params.years) || 3)));
      const before = life.age;
      life.age = Math.max(17, life.age - years);
      shiftMood(life, 15, seq, 'Se siente como un pibe');
      text = `Le sacaste ${before - life.age} años (ahora tiene ${life.age})`;
      news = [`${person.name} parece un pibe`, `A los ${before} años, ${person.name} corre como a los ${life.age}. Los médicos no lo pueden creer.`];
    } else {
      if (!life.injury || life.injury.remaining <= 0) throw new DomainError(`${person.name} no está lesionado.`, 'NOT_INJURED');
      const name = life.injury.name;
      life.injury = null; life.rusty = 0;
      shiftMood(life, 15, seq, 'Recuperación milagrosa');
      addMilestone(life, { seq, kind: 'recovered', text: `Se recuperó de golpe de ${name.toLowerCase()}` });
      text = `Lo curaste de ${name.toLowerCase()}`;
      news = [`Recuperación milagrosa de ${person.name}`, `${person.name} se recuperó de ${name.toLowerCase()} mucho antes de lo previsto y ya está disponible.`];
    }
    state.put('persons', person);
  } else if (power === 'rejuvenate') {
    const before = personAge(state, person);
    const age = Math.min(Math.max(REJUVENATE_MIN_AGE, before - 1), Math.max(REJUVENATE_MIN_AGE, Math.round(Number(params.age) || REJUVENATE_MIN_AGE)));
    const comeback = !!person.retired;
    // Vuelve del retiro: queda libre (los clubes fichan agentes libres y las vacantes de DT se cubren con los libres).
    if (comeback) person.retired = false;
    const role = isPlayerRole(person.role) ? 'jugar' : 'dirigir';
    // Un ex jugador que hoy es DT tiene las dos vidas: se rejuvenecen juntas.
    if (isPlayerRole(person.role) || person.life) {
      const life = lifeOf(state, person);
      life.age = Math.min(life.age, age);
      delete life.retirePending;
      shiftMood(life, 15, seq, 'Se siente como un pibe');
      if (isPlayerRole(person.role)) addMilestone(life, { seq, kind: comeback ? 'comeback' : 'young', teamId, text: comeback ? `Volvió del retiro con ${age} años` : `Volvió a tener ${age} años` });
    }
    if (isCoach(person)) {
      const life = coachLifeOf(state, person);
      life.age = age;
      coachMilestone(state, person, { seq, kind: 'renewal', teamId, text: comeback ? `Volvió del retiro con ${age} años` : `Volvió a tener ${age} años` });
    }
    state.put('persons', person);
    text = comeback ? `Lo sacaste del retiro con ${age} años (tenía ${before})` : `Lo rejuveneciste: de ${before} a ${age} años`;
    news = comeback ? [`¡Vuelve ${person.name}!`, `Nadie lo esperaba: ${person.name} anuncia que vuelve a ${role}. Tiene ${before} años, pero parece de ${age}.`] : [`${person.name}, como nuevo`, `A los ${before} años, ${person.name} parece de ${age}. Nadie se explica cómo${club ? ` y en ${club} no lo pueden creer` : ''}.`];
  } else if (power === 'whisper') {
    const life = lifeOf(state, person);
    const mode = WHISPERS[params.mode] ? params.mode : 'happy';
    // Directo: lo lleva casi al techo o casi al piso, esté como esté.
    if (mode === 'happy') { shiftMood(life, Math.max(40, 95 - life.mood), seq, 'Anda feliz de la vida'); text = 'Le susurraste: ahora anda feliz'; }
    if (mode === 'sad') { shiftMood(life, -Math.max(40, life.mood - 8), seq, 'Anda con la cabeza en otro lado'); text = 'Le susurraste: ahora anda bajoneado'; }
    if (mode === 'stay') {
      life.request = null; life.cooldown = 40; shiftMood(life, 10, seq, 'Se siente cómodo en el club');
      if (teamId) addMilestone(life, { seq, kind: 'stay', teamId, text: `Decidió quedarse en ${club}` });
      text = 'Le susurraste: se queda y no pide irse por un buen tiempo';
    }
    state.put('persons', person);
    if (mode === 'leave') {
      const r = forceDeparture(state, person, 'Siente que es momento de cambiar de aire', seq);
      text = r.left ? `Le susurraste: se fue${r.to ? ` a ${r.to.name}` : ' y quedó libre'}` : `Le susurraste: pidió irse${r.to ? ` a ${r.to.name}` : ''}`;
    }
  } else if (power === 'pdebt') {
    const amount = positive(params.amount, 'un monto');
    const life = lifeOf(state, person);
    life.debt = (life.debt ?? 0) + amount;
    shiftMood(life, -15, seq, 'Problemas de plata');
    addMilestone(life, { seq, kind: 'debt', teamId, text: `Se endeudó en ${money(amount)}` });
    state.put('persons', person);
    text = `Lo endeudaste en ${money(amount)}`;
    news = [`${person.name}, con problemas de plata`, `Un negocio que salió mal deja a ${person.name} con una deuda de ${money(amount)}. En su entorno dicen que busca un contrato mejor.`];
  } else if (power === 'shield') {
    const matches = matchesParam(10);
    stint.contract.shield = matches;
    state.put('stints', stint);
    coachMilestone(state, person, { seq, kind: 'renewal', teamId, text: `La directiva de ${club} le dio respaldo total` });
    text = `Le blindaste el contrato por ${matches} partidos`;
    news = [`Respaldo total a ${person.name}`, `La directiva de ${club} ratificó a ${person.name}: "Se queda pase lo que pase".`];
  } else if (power === 'prodigy') {
    const life = coachLifeOf(state, person);
    life.prodigy = !life.prodigy;
    if (!life.prodigy) delete life.prodigy;
    state.put('persons', person);
    if (life.prodigy) {
      coachMilestone(state, person, { seq, kind: 'renewal', teamId, text: 'Se ganó fama de prodigio: lee los partidos como nadie' });
      text = 'Lo convertiste en prodigio';
      news = [`${person.name}, el que lee los partidos`, `Los analistas no lo pueden creer: ${person.name} adivina el planteo del rival casi siempre${club ? ` y ${club} lo disfruta` : ''}.`];
    } else text = 'Le sacaste el don de prodigio';
  } else if (power === 'hotSeat') {
    stint.contract.hotSeat = true;
    stint.contract.confidence = Math.max(0, (stint.contract.confidence ?? 50) - 25);
    state.put('stints', stint);
    coachMilestone(state, person, { seq, kind: 'interim', teamId, text: `En la cuerda floja en ${club}: le exigen todo` });
    text = 'Lo pusiste en la silla caliente';
    news = [`${person.name}, en la cuerda floja`, `En ${club} se acabó la paciencia: la directiva le exige salir campeón y un par de malos resultados pueden costarle el puesto.`];
  }
  if (news) publish(state, `poder-${power}-${person.id}-${(state.meta.powerCount ?? 0) + 1}`, isCoach(person) ? 'Banquillos' : 'Figuras', news[0], news[1], teamId, person.id);
  return recordPower(state, { target: { type: 'person', id: person.id }, power, emoji: def.emoji, kind: def.kind === 'mixed' ? (params.mode === 'happy' || params.mode === 'stay' ? 'help' : 'punish') : def.kind, label: def.label, text });
}
