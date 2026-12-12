// Constantes del dominio. Sin dependencias.

export const APP_NAME = 'Futuniv';
// Tiene que coincidir con la version de package.json (lo cubre tests/credits.test.js).
export const APP_VERSION = '0.25.3';

export const SCHEMA_VERSION = 3;
export const TIERS = ['S', 'A', 'B', 'C', 'D', 'E'];

// El orden de las claves es el orden estricto de la pestaña MIEMBROS.
export const ROLES = {
  presidente: { id: 'presidente', label: 'Presidente', plural: 'Presidente', kind: 'board' },
  vicepresidente: { id: 'vicepresidente', label: 'Vicepresidente', plural: 'Vicepresidente', kind: 'board' },
  delantero: { id: 'delantero', label: 'Delantero', plural: 'Delanteros', kind: 'player' },
  mediocampista: { id: 'mediocampista', label: 'Mediocampista', plural: 'Mediocampistas', kind: 'player' },
  defensor: { id: 'defensor', label: 'Defensor', plural: 'Defensores', kind: 'player' },
  arquero: { id: 'arquero', label: 'Arquero', plural: 'Arqueros', kind: 'player' },
  dt: { id: 'dt', label: 'Director técnico', plural: 'Director técnico', kind: 'staff', exclusive: true },
  ayudante_dt: { id: 'ayudante_dt', label: 'Ayudante de DT', plural: 'Ayudante de DT', kind: 'staff' },
  cuerpo_tecnico: { id: 'cuerpo_tecnico', label: 'Cuerpo técnico', plural: 'Cuerpo técnico', kind: 'staff', allowsLabel: true },
  ayudante_tecnico: { id: 'ayudante_tecnico', label: 'Ayudante técnico', plural: 'Ayudante técnico', kind: 'staff' },
  aguatero: { id: 'aguatero', label: 'Aguatero', plural: 'Aguatero', kind: 'other' },
  otro: { id: 'otro', label: 'Otro', plural: 'Otros integrantes', kind: 'other', allowsLabel: true },
};

export const isCoach = person => person?.role === 'dt' || person?.secondRole === 'dt';

export const ROLE_ORDER = Object.keys(ROLES);
export const ROLE_KINDS = {
  player: 'Jugadores',
  board: 'Directiva',
  staff: 'Cuerpo técnico',
  other: 'Otros',
};
export const GOALKEEPER = 'arquero';
export const HEAD_COACH = 'dt';

export const isPlayerRole = (role) => ROLES[role]?.kind === 'player';

// ---------- ELO ----------
// Equipos y jugadores empiezan en 500. Solo cambia por resultados de partidos (ver core/elo.js).
export const DEFAULT_ELO = 500;
export const ELO_LEVEL_SIZE = 100; // cada 100 puntos de ELO es un "nivel" (solo presentación)
export const ELO_SCALE = 400;
export const TEAM_ELO_K = 8; // cambios chicos: un partido entre iguales mueve ±4
export const PLAYER_ELO_K = 40; // Una nota 8 contra un rival equivalente suma 10 puntos en 90 minutos.
export const HOME_ADVANTAGE_ELO = 30;
// El ELO de los clubes se muestra estirado alrededor de 500: cada punto real vale 4 en pantalla.
// Los partidos siguen usando el valor guardado, así que estirar la escala no cambia ningún resultado.
export const TEAM_ELO_STRETCH = 4;

// ---------- Competiciones ----------
export const COMP_KINDS = { league: 'Liga', knockout: 'Eliminatoria' };
export const GROUP_OPTIONS = [0, 2, 3, 4, 8, 16];
export const GROUP_ADVANCE_OPTIONS = [1, 2, 4, 8, 16];
export const KNOCKOUT_FORMATS = {
  single: 'Partido único, de local el mejor sembrado',
  two_legs: 'Ida y vuelta',
  two_legs_playoff: 'Ida y vuelta con desempate neutral',
  two_legs_neutral_second: 'Ida y vuelta, con la vuelta en cancha neutral',
  two_legs_single_final: 'Ida y vuelta, con la final a partido único',
  single_neutral: 'Partido único en cancha neutral',
};
export const TIE_RULES = {
  none: 'Sin prórroga ni penales (avanza el mejor sembrado)',
  extra_pens: 'Prórroga y luego penales',
  pens: 'Penales directamente',
};
export const DEFAULT_LEAGUE_CONFIG = {
  pointsWin: 3, pointsDraw: 1, pointsLoss: 0, legs: 2,
  qualifyCount: 0, qualifyTargetId: null, secondaryEnabled: false, secondaryCount: 0, secondaryTargetId: null, relegateCount: 0, relegateTargetId: null,
};
export const DEFAULT_KNOCKOUT_CONFIG = {
  groups: 0, groupLegs: 1, groupAdvance: 2, groupPointsWin: 3, groupPointsDraw: 1, groupPointsLoss: 0,
  format: 'single', tieRule: 'extra_pens', finalTieRule: 'extra_pens',
};
