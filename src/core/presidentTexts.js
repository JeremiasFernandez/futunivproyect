// ---------- Textos de presidentes ----------
// Todo lo que se lee de presidentes, ideales, rasgos, elecciones y notas de mandato está acá,
// junto, para la futura traducción. Sin dependencias.

export const IDEAL_TEXTS = {
  economico: { label: 'Económico', emoji: '🧮', text: 'Cuida la caja: gasta poco en DT y en jugadores, y mantiene el balance.' },
  resultadista: { label: 'Resultadista', emoji: '📣', text: 'Populista y gastador: compra caro y paga lo que sea con tal de ganar.' },
  equilibrado: { label: 'Equilibrado', emoji: '⚖️', text: 'Busca buena economía y buen proyecto deportivo. A veces juega con el balance al límite.' },
};
export const EDGE_TEXT = 'Este mandato juega con el balance al límite.';

export const PRESIDENT_TRAIT_TEXTS = {
  corrupto: { label: 'Corrupto', emoji: '🕵️', text: 'Se queda con plata de la caja todas las temporadas. Muy difícil que lo reelijan.' },
  hincha: { label: 'Hincha del club', emoji: '❤️', text: 'Ídolo o leyenda de la casa. Casi siempre gana las elecciones.' },
  mediatico: { label: 'Mediático', emoji: '🎤', text: 'Vive en la tele: consigue un 15 % más de sponsors.' },
  obras: { label: 'Constructor', emoji: '🏗️', text: 'Obsesionado con la cancha: amplía el estadio mucho más seguido.' },
  mercader: { label: 'Mercader', emoji: '🏷️', text: 'Negocia como nadie: vende jugadores un 10 % más caro.' },
  atornillado: { label: 'Atornillado', emoji: '🪑', text: 'No suelta el sillón: tiene más chances de ser reelecto.' },
  tacano: { label: 'Tacaño', emoji: '🪙', text: 'No suelta un peso: casi no gasta en fichajes ni en DT.' },
  tuitero: { label: 'Tuitero', emoji: '📱', text: 'Polariza: en las elecciones arrasa o lo echan a patadas.' },
  barra: { label: 'Amigo de la barra', emoji: '🥁', text: 'La tribuna lo banca en las elecciones, pero el club paga multas todas las temporadas.' },
  visionario: { label: 'Visionario', emoji: '🔭', text: 'Apuesta por las inferiores: el club sube más juveniles.' },
  jeque: { label: 'Jeque', emoji: '🛢️', text: 'Pone plata de su bolsillo todas las temporadas.' },
  faraon: { label: 'Faraón', emoji: '🏛️', text: 'Obsesionado con su monumento: agranda el estadio todas las temporadas, cueste lo que cueste.' },
  midas: { label: 'Rey Midas', emoji: '👑', text: 'Todo lo que toca se vuelve oro: sponsors y ventas de jugadores al doble.' },
  timbero: { label: 'Timbero', emoji: '🎰', text: 'Le gusta apostar: cada temporada hace un negocio que sale muy bien o muy mal.' },
  negociador: { label: 'Negociador', emoji: '🤝', text: 'Regatea todo: compra jugadores un 20 % más baratos.' },
  lavarropas: { label: 'Lavarropas', emoji: '🫧', text: 'La caja del club nunca termina una temporada en rojo… pero cada tanto sale en los diarios.' },
  mecenas: { label: 'Mecenas eterno', emoji: '🏟️', text: 'Banca todo: la caja nunca termina en rojo y las ampliaciones del estadio no le cuestan nada al club.' },
};

// Plata que mueven ciertos rasgos al cerrar cada temporada.
export const PRESIDENT_MONEY_TEXTS = {
  jeque: 'Aporte del presidente',
  barra: 'Multas por la barra',
  timberoWin: 'Negocio redondo del presidente',
  timberoLoss: 'Negocio fallido del presidente',
  lavarropas: 'Fondos de origen dudoso',
  mecenas: 'El presidente tapó el rojo',
  scandalTitle: (team) => `Investigan los fondos de ${team}`,
  scandalBody: (team, name) => `La caja de ${team} terminó el año en orden gracias a una plata que nadie sabe de dónde salió. ${name} no da explicaciones.`,
};

export const SIDE_TEXTS = { oficialismo: 'Oficialismo', oposicion: 'Oposición', tercera: 'Tercera fuerza' };

// Rangos de la nota de mandato (de menor a mayor).
export const GRADE_BANDS = [
  { min: 0, label: 'Desastroso', emoji: '💀' },
  { min: 25, label: 'Flojo', emoji: '👎' },
  { min: 45, label: 'Aceptable', emoji: '🤝' },
  { min: 60, label: 'Bueno', emoji: '👍' },
  { min: 80, label: 'Histórico', emoji: '🏛️' },
];

export const END_REASONS = { elecciones: 'Perdió las elecciones', escandalo: 'Cayó por un escándalo', migracion: 'Antes de las elecciones nuevas' };

const pct = (n) => `${Math.round(n * 100)} %`;
const listVotes = (cands) => cands.map((c) => `${c.name} (${SIDE_TEXTS[c.side].toLowerCase()}, ${IDEAL_TEXTS[c.ideal].label.toLowerCase()}) ${pct(c.votes)}`).join(', ');

export const ELECTION_NEWS = {
  reelectedLog: (name, votes) => `${name} fue reelecto con el ${pct(votes)}`,
  reelectedTitle: (team, name) => `${team}: ${name} sigue`,
  reelectedBody: (team, cands) => `Los socios de ${team} votaron por la continuidad. Resultados: ${listVotes(cands)}.`,
  wonLog: (name, ideal, third) => `Elecciones: ganó ${name} (${IDEAL_TEXTS[ideal].label}${third ? ', tercera fuerza' : ''})`,
  wonTitle: (team, third) => third ? `Batacazo en ${team}: gana la tercera fuerza` : `Cambio de mando en ${team}`,
  wonBody: (winner, oldName, cands) => `${winner.name} ganó las elecciones y es el nuevo presidente: termina la era de ${oldName}. Ideal: ${IDEAL_TEXTS[winner.ideal].label.toLowerCase()}. Resultados: ${listVotes(cands)}.`,
  theft: 'Gastos sin justificar',
  ousted: (why, oldName, name) => `${why}: renunció ${oldName} y asumió ${name}`,
};

export const MANDATE_TEXTS = {
  formula: [
    ['Deportivo', 'Arranca en 50. +20 por título (hasta +40). Hinchada: (nivel − 3) × 8. −15 por descenso, +10 por ascenso.'],
    ['Económico', 'Nivel de caja: Inhibido 0, En deuda 25, Ajustado 50, Saneado 75, Millonario 100. ±10 si mejoró o empeoró desde que asumió. −15 si es corrupto.'],
    ['Nota', 'Con economía: mitad deportivo, mitad económico. Sin economía: solo lo deportivo.'],
  ],
  noEconomy: 'Sin economía: la nota es solo deportiva.',
};
