import { MAX_LEAGUE_LEGS } from './fixtures.js';
import { applyLabelPlaces } from './labelPlaces.js';
import { QUALIFICATION_SCOPES, qualificationRoutes } from './qualification.js';
import { TITLE_MODES } from './titles.js';
import { newId } from './ids.js';
import { DomainError } from './errors.js';
import { COMP_KINDS, GROUP_OPTIONS, GROUP_ADVANCE_OPTIONS, KNOCKOUT_FORMATS, TIE_RULES, DEFAULT_LEAGUE_CONFIG, DEFAULT_KNOCKOUT_CONFIG } from './constants.js';
import { setEntityImage, validateImage } from './assets.js';
import { activeCompetitions, seasonsOf, openSeasonOf } from './compQueries.js';

const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function cleanName(state, name, ignoreId = null) {
  const n = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!n) throw new DomainError('La competición necesita un nombre.', 'NAME_REQUIRED');
  if (n.length > 60) throw new DomainError('El nombre de la competición es demasiado largo (máximo 60 caracteres).', 'NAME_TOO_LONG');
  const dup = activeCompetitions(state).find((c) => c.id !== ignoreId && norm(c.name) === norm(n));
  if (dup) throw new DomainError(`Ya existe una competición llamada "${dup.name}".`, 'NAME_TAKEN');
  return n;
}

function int(value, min, max, label) {
  const n = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isInteger(n) || n < min || n > max) {
    throw new DomainError(`${label} debe ser un número entero entre ${min} y ${max}.`, 'BAD_CONFIG');
  }
  return n;
}

function oneOf(value, options, label) {
  const v = typeof options[0] === 'number' ? Number(value) : value;
  if (!options.includes(v)) throw new DomainError(`Opción inválida en ${label}.`, 'BAD_CONFIG');
  return v;
}

// Valida y completa la configuración según el tipo de competición.
export const CUP_SLOT_RULES = { runnerUp: 'Pasa al subcampeón', league: 'Pasa al siguiente de la liga' };

export function normalizeConfig(kind, input = {}) {
  const qualifyingLabelIds = [...new Set(input.qualifyingLabelIds || [])];
  const labels = qualifyingLabelIds.length ? {qualifyingLabelIds} : {};
  if (kind === 'league') {
    const c = { ...DEFAULT_LEAGUE_CONFIG, ...input };
    const phaseRoutes = (c.splitSeason ? c.phaseRoutes || [] : []).map(r=>({
      scope:oneOf(r.scope,Object.keys(QUALIFICATION_SCOPES),'tabla de origen'), first:int(r.first,1,64,'El primer puesto'),
      count:int(r.count,1,64,'La cantidad de cupos'), targetId:r.targetId,
    }));
    if (phaseRoutes.some(r=>!r.targetId || r.first+r.count-1>64)) throw new DomainError('Revisá el destino y el rango de cada vía.', 'BAD_CONFIG');
    const rules = {
      ...labels,
      ...(phaseRoutes.length ? {phaseRoutes} : {}),
      pointsWin: int(c.pointsWin, -100, 100, 'Los puntos por victoria'),
      pointsDraw: int(c.pointsDraw, -100, 100, 'Los puntos por empate'),
      pointsLoss: int(c.pointsLoss, -100, 100, 'Los puntos por derrota'),
      ...(c.splitSeason === true ? { splitSeason: true, carryPoints: c.carryPoints === true, titleMode: oneOf(c.titleMode ?? 'both', Object.keys(TITLE_MODES), 'sistema de títulos') } : {}),
      legs: c.splitSeason === true ? 1 : int(c.legs, 1, MAX_LEAGUE_LEGS, 'La cantidad de vueltas'),
      qualifyCount: int(c.qualifyCount, 0, 64, 'La cantidad de clasificados'),
      qualifyTargetId: c.qualifyTargetId || null,
      secondaryEnabled: c.secondaryEnabled === true,
      secondaryCount: int(c.secondaryCount, c.secondaryEnabled ? 1 : 0, 64, 'La cantidad de clasificados secundarios'),
      secondaryTargetId: c.secondaryTargetId || null,
      relegateCount: int(c.relegateCount, 0, 64, 'La cantidad de descensos'),
      relegateTargetId: c.relegateTargetId || null,
    };
    for (const scope of ['annual','opening','closing']) {
      const used = new Set();
      for (const r of qualificationRoutes(rules).filter(r=>r.scope===scope || (scope!=='annual' && r.scope==='both'))) {
        for (let pos=r.first;pos<r.first+r.count;pos++) {
          if (used.has(pos)) throw new DomainError('Hay puestos superpuestos en '+QUALIFICATION_SCOPES[scope]+'.','BAD_CONFIG');
          used.add(pos);
        }
      }
    }
    return rules;
  }
  if (kind === 'knockout') {
    const c = { ...DEFAULT_KNOCKOUT_CONFIG, ...input };
    const groups = oneOf(c.groups, GROUP_OPTIONS, 'cantidad de grupos');
    if (c.groupAdvanceByGroup != null && (!Array.isArray(c.groupAdvanceByGroup) || c.groupAdvanceByGroup.length !== groups)) {
      throw new DomainError('Elegí cuántos equipos clasifican de cada grupo.', 'BAD_CONFIG');
    }
    return {
      ...labels, groups,
      groupLegs: int(c.groupLegs, 1, MAX_LEAGUE_LEGS, 'La cantidad de vueltas en grupos'),
      groupAdvance: oneOf(c.groupAdvance, GROUP_ADVANCE_OPTIONS, 'clasificados por grupo'),
      ...(groups && c.groupAdvanceByGroup ? { groupAdvanceByGroup: c.groupAdvanceByGroup.map((n) => oneOf(n, GROUP_ADVANCE_OPTIONS, 'clasificados por grupo')) } : {}),
      groupPointsWin: int(c.groupPointsWin, -100, 100, 'Los puntos por victoria en grupos'),
      groupPointsDraw: int(c.groupPointsDraw, -100, 100, 'Los puntos por empate en grupos'),
      groupPointsLoss: int(c.groupPointsLoss, -100, 100, 'Los puntos por derrota en grupos'),
      format: oneOf(c.format, Object.keys(KNOCKOUT_FORMATS), 'formato de enfrentamientos'),
      ...(c.finalFormat === undefined ? {} : { finalFormat: oneOf(c.finalFormat, Object.keys(KNOCKOUT_FORMATS).filter((f) => f !== 'two_legs_single_final'), 'formato de la final') }),
      tieRule: oneOf(c.tieRule, Object.keys(TIE_RULES), 'desempate'),
      finalTieRule: oneOf(c.finalTieRule, Object.keys(TIE_RULES), 'desempate de la final'),
      // El campeón de la copa clasifica a otra competición. Si ya estaba clasificado, el cupo
      // pasa al subcampeón ('runnerUp') o al siguiente de la liga que clasifica ahí ('league').
      ...(c.cupTargetId ? { cupTargetId: c.cupTargetId, cupSlotRule: oneOf(c.cupSlotRule ?? 'runnerUp', Object.keys(CUP_SLOT_RULES), 'cupo libre') } : {}),
      // Copa que se juega cada varios años: solo cuentan los clasificados de la última temporada de cada liga.
      ...(c.lastYearOnly === true ? { lastYearOnly: true } : {}),
      // Partido por el tercer puesto (opcional): sus estrellas como título (siempre menos que la copa) y, si se quiere, un cupo.
      ...(c.thirdPlace === true ? {
        thirdPlace: true,
        thirdPlaceLevel: int(c.thirdPlaceLevel ?? 0, 0, 4, 'La importancia del tercer puesto'),
        ...(c.thirdPlaceTargetId ? { thirdPlaceTargetId: c.thirdPlaceTargetId } : {}),
      } : {}),
    };
  }
  throw new DomainError('Tipo de competición inválido.', 'BAD_KIND');
}

// Los destinos de clasificación y descenso deben existir, no ser la misma competición, y el descenso va a una liga.
export function checkLinks(state, selfId, config) {
  for (const route of config.phaseRoutes || []) {
    const target=state.competitions.get(route.targetId);
    if (!target || target.archived || target.id===selfId) throw new DomainError('Elegí otra competición activa como destino.', 'BAD_TARGET');
  }
  for (const [key, label, leagueOnly] of [['qualifyTargetId', 'de clasificación', false], ['secondaryTargetId', 'de clasificación secundaria', false], ['relegateTargetId', 'de descenso', true]]) {
    const id = config[key];
    if (!id) continue;
    const target = state.competitions.get(id);
    if (!target || target.archived) throw new DomainError(`El destino ${label} ya no existe.`, 'BAD_TARGET');
    if (id === selfId) throw new DomainError(`El destino ${label} no puede ser la misma competición.`, 'BAD_TARGET');
    if (leagueOnly && target.kind !== 'league') throw new DomainError('Los equipos solo pueden descender a otra liga.', 'BAD_TARGET');
  }
}

// Si un destino fue eliminado, el vínculo se limpia en vez de bloquear la edición.
// Solo se limpian los vínculos ya guardados; si el usuario elige uno nuevo inexistente, se rechaza.
function pruneDeadLinks(state, config, provided = {}) {
  if (!provided.phaseRoutes && config.phaseRoutes) config.phaseRoutes=config.phaseRoutes.filter(r=>{
    const target=state.competitions.get(r.targetId);
    return target && !target.archived;
  });
  for (const key of ['qualifyTargetId', 'secondaryTargetId', 'relegateTargetId', 'cupTargetId', 'thirdPlaceTargetId']) {
    if (provided[key] !== undefined) continue;
    const t = config[key] && state.competitions.get(config[key]);
    if (config[key] && (!t || t.archived)) config[key] = null;
  }
  return config;
}

function checkCupLink(state, selfId, config) {
  for (const [key, who] of [['cupTargetId', 'el campeón de la copa'], ['thirdPlaceTargetId', 'el tercero de la copa']]) {
    if (!config[key]) continue;
    const target = state.competitions.get(config[key]);
    if (!target || target.archived || target.id === selfId) throw new DomainError(`Elegí otra competición activa para ${who}.`, 'BAD_TARGET');
  }
}

export function getCompetition(state, id) {
  const c = state.competitions.get(id);
  if (!c || c.archived) throw new DomainError('La competición no existe.', 'COMP_NOT_FOUND');
  return c;
}

export function createCompetition(state, input) {
  if (!COMP_KINDS[input.kind]) throw new DomainError('Elegí si es una liga o una eliminatoria.', 'BAD_KIND');
  const name = cleanName(state, input.name);
  const config = normalizeConfig(input.kind, input.config);
  if (input.kind === 'knockout') delete config.qualifyTargetId;
  if (input.kind === 'league') checkLinks(state, null, config);
  else checkCupLink(state, null, config);
  validateImage(input.image);
  const comp = { id: newId('c_'), name, kind: input.kind, imageId: null, config, archived: false, createdSeq: state.nextSeq() };
  setEntityImage(state, comp, input.image);
  return state.put('competitions', comp);
}

// Cambiar las reglas afecta a las temporadas que se creen de ahora en más; las ya creadas conservan las suyas.
export function updateCompetition(state, id, patch) {
  const comp = getCompetition(state, id);
  const name = patch.name !== undefined ? cleanName(state, patch.name, id) : comp.name;
  const config = pruneDeadLinks(state, patch.config ? normalizeConfig(comp.kind, { ...comp.config, titleMode: comp.config.titleMode ?? (comp.config.splitSeason ? 'annual' : 'both'), ...patch.config }) : { ...comp.config }, patch.config || {});
  if (comp.kind === 'league') checkLinks(state, id, config);
  else checkCupLink(state, id, config);
  if (!config.cupTargetId) { delete config.cupTargetId; delete config.cupSlotRule; }
  if (!config.thirdPlace) { delete config.thirdPlaceLevel; delete config.thirdPlaceTargetId; }
  else if (!config.thirdPlaceTargetId) delete config.thirdPlaceTargetId;
  validateImage(patch.image);
  comp.name = name;
  const draft = openSeasonOf(state,id);
  const changedLabels = JSON.stringify(comp.config.qualifyingLabelIds || []) !== JSON.stringify(config.qualifyingLabelIds || []);
  if (changedLabels && draft?.status === 'setup') {
    draft.config = {...draft.config,qualifyingLabelIds:[...(config.qualifyingLabelIds || [])]};
    applyLabelPlaces(state,draft);
    state.put('seasons',draft);
  }
  comp.config = config;
  setEntityImage(state, comp, patch.image);
  return state.put('competitions', comp);
}

// Con temporadas jugadas se archiva (el historial no se pierde); sin ellas se borra del todo.
export function removeCompetition(state, id) {
  const comp = getCompetition(state, id);
  if (state.meta.divisions?.some(l => l.id === id))
    throw new DomainError('Quitá la liga del sistema de divisiones antes de eliminarla.', 'DIVISIONS');
  if (openSeasonOf(state, id)) {
    throw new DomainError('Tiene una temporada sin terminar. Descartala o terminala antes de eliminar la competición.', 'SEASON_OPEN');
  }
  if (seasonsOf(state, id).length) {
    comp.archived = true;
    state.put('competitions', comp);
    return { archived: true };
  }
  setEntityImage(state, comp, null);
  state.remove('competitions', id);
  return { archived: false };
}
