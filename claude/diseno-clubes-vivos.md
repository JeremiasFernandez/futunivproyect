# Clubes vivos: presidentes, ideales, rasgos y elecciones

Estado: construido el 09/12/2026.

- Código: `src/core/presidents.js` (elecciones, robo, nota) y `src/core/clubTraits.js` (ideales, rasgos, migración).
- Textos: `src/core/presidentTexts.js`.
- UI: `src/ui/presidentParts.js` y `src/ui/traitDeckParts.js`.
- Pruebas: `tests/presidents.test.js`.

## Ideales (reemplazan a los 5 estilos)

Cada presidente tiene un ideal. `presidentStyle(team)` lo traduce a los mismos parámetros que ya usaban la economía, el mercado y el estadio, así que no hay mecánicas paralelas.

| Ideal | wages | sponsors | risk | build | approval | coach | coachRep |
|---|---|---|---|---|---|---|---|
| 🧮 Económico | 0,90 | 1,05 | −0,1 | 0,6 | −5 | ×0,7 | −200 |
| 📣 Resultadista | 1,15 | 1,00 | 1,2 | 1,4 | +8 | ×1,5 | +300 |
| ⚖️ Equilibrado | 1,00 | 1,10 | 0,5 (0,9 «al límite») | 1,0 | 0 | ×1,0 | 0 |

- **wages / sponsors:** multiplican los sueldos y los sponsors de cada partido.
- **risk:** cuánta deuda se banca para fichar, medida en años de sueldo (`canAfford` del mercado). Si es negativo, exige un colchón: el económico casi no compra.
- **build:** las ganas de ampliar el estadio.
- **approval:** puntos de aprobación en las elecciones.
- **coach:** multiplica cuánto se anima a pagarle a un DT (`canAfford` de `coaches.js`).
- **coachRep:** reputación de más (o de menos) que busca al elegir DT. Solo aplica con la economía activada.
- **Equilibrado «al límite»:** 1 de cada 3 mandatos equilibrados juega con el balance al límite (risk 0,9). Se decide con una semilla propia al asumir.
- **Sin economía:** wages, sponsors, risk, coach y coachRep no tienen efecto. El ideal pesa en la nota deportiva, y build y approval siguen como antes.

## Rasgos de presidente

No son excluyentes con el ideal. Un presidente nace con 0 a 2.

| Rasgo | Chance al nacer | Efecto |
|---|---|---|
| 🕵️ Corrupto | 12 % | Roba cada temporada el 8 % de la masa salarial más el 5 % de la caja positiva («Gastos sin justificar», en Deudas). Si va por la reelección, gana como mucho el 5 %. Resta 15 a la nota económica. |
| ❤️ Hincha del club | 8 % (2 % en la tercera fuerza) | Gana como mínimo el 85 %. Si el club tiene un ídolo retirado (vínculo ≥ Ídolo), el candidato es esa persona. Suma +15 de approval. |
| 🎤 Mediático | 10 % | Sponsors ×1,15. |
| 🏗️ Constructor (clave `obras`) | 8 % | build ×1,6. |
| 🏷️ Mercader | 8 % | Vende jugadores un 10 % más caro. |
| 🪑 Atornillado | 8 % | +15 puntos de chance si va por la reelección (tope 95 %). |

- Si un candidato es hincha y corrupto a la vez, queda en 30 %.
- La corrupción de un candidato de afuera no se conoce: solo pesa la del presidente en ejercicio.

**Desbloqueo (cuadrilla):** los rasgos de presidente están en el mismo álbum, que pasa de 20 a 26 figuritas.

- Se rascan en la ficha del club, en el panel 🏛️ Presidencia.
- Se regalan y se sacan desde ✨ Poderes del club → 🎁 Rasgos del presidente, o tocando la figurita en el álbum, que abre un buscador de clubes.
- Cada presidente puede tener hasta 2 regalados, como las personas. Los rasgos propios no se sacan.

## Elecciones

Cada 4 temporadas de liga, igual que antes, hay elecciones con 3 candidatos:

1. **Oficialismo:** el presidente actual.
2. **Oposición:** siempre con un ideal distinto al del oficialismo.
3. **Tercera fuerza:** cualquiera de los 3 ideales.

**Chances** (cambio del 09/12/2026: ahora mandan la nota del mandato y los votos ordenados):

- **Tercera fuerza:** 6 %, o 15 % si el club está en crisis. Si es hincha del club, como mucho 12 %: sigue siendo la menos probable.
- **Oficialismo contra oposición:** se reparten el resto según la nota del mandato: `parte del oficialismo = clamp(0,5 + (nota − 50) / 30 × 0,45 + approval del ideal / 200, 0,05, 0,95)`.
  - Mandato parejo (nota 50): 50 % y 50 %, elección peleada.
  - Mandato bueno (nota 74): cerca del 86 %, gana el oficialismo.
  - Mandato malo (nota 26): cerca del 14 %, gana la oposición.
- **Rasgos:** el hincha (85 %), el corrupto (5 %) y el atornillado (+15) fijan su chance, y el resto se reparte en proporción.

**Votos:**

- Oficialismo y oposición se llevan casi todo. La tercera fuerza saca entre 4 y 14 % y siempre queda tercera, nunca por encima del segundo.
- Si gana el favorito, la diferencia sigue a las chances: pareja si estaba pareja, amplia si era clarísimo. Si gana el que no era favorito, gana por poco.
- Si la tercera fuerza da el batacazo, queda primera (38 a 45 %) y los otros dos se reparten el resto.

**Consecuencias:** las mismas de antes.

- Si cambia el presidente: +5 de hinchada.
- Noticia, que ahora incluye los votos de los 3 candidatos.
- Entrada en el log del club.
- Un presidente cargado como persona queda libre y el ganador entra como persona nueva, salvo que sea una leyenda retirada: en ese caso queda enlazado a su perfil.

**Escándalo (poder):** cae el presidente y asume otro con un ideal distinto. El mandato que termina pasa al historial.

**Azar:** semillas propias (`…|elecciones`, `…|presidente`, `…|escandalo`). No se agregan tiradas al azar de los partidos.

## Nota de mandato

| Parte | Cálculo |
|---|---|
| Deportivo (0 a 100) | 50 + 20 por título en el mandato (máximo +40) + (nivel de hinchada − 3) × 8 − 15 por descenso + 10 por ascenso |
| Económico (0 a 100) | Nivel de caja: Inhibido 0, En deuda 25, Ajustado 50, Saneado 75, Millonario 100. ±10 si mejoró o empeoró desde que asumió. −15 si es corrupto |
| Nota | Con economía: (deportivo + económico) / 2. Sin economía: solo deportivo |

| Nota | Rango |
|---|---|
| 0 a 24 | 💀 Desastroso |
| 25 a 44 | 👎 Flojo |
| 45 a 59 | 🤝 Aceptable |
| 60 a 79 | 👍 Bueno |
| 80 o más | 🏛️ Histórico |

- La nota abarca toda la presidencia, con reelecciones incluidas, desde `from`.
- El estado inicial queda guardado en `president.start`.
- El "estado con los hinchas" del panel muestra solo el nivel de la hinchada.

**Dónde se ve:**

- **Ficha del club (panel 🏛️ Presidencia):**
  - Presidente, ideal, rasgos y rascas.
  - Mandato, títulos, hinchas, notas deportiva y económica, y nota final.
  - Plata robada, si hay.
  - Fórmula desplegable.
  - Últimas elecciones.
  - Los últimos 5 presidentes anteriores.
- **Perfil de la persona:** un panel Presidencia con sus mandatos, el actual y los pasados.

## Datos

- `club.president`: `{ personId, legendId, name, ideal, traits, gifted?, edge?, since, from, titles, terms, start, stolen? }`.
- `club.presidents`: historial con un máximo de 10 entradas, cada una con `{ name, personId, legendId, ideal, traits, from, to, terms, titles, sport, eco, grade, stolen, reason, seq }`.
- `club.lastElection`: `{ seq, leagues, winner, candidates[{ side, name, ideal, traits, legendId, votes }] }`.
- Todo vive en `team.club`, así que sobrevive a guardar, exportar e importar.

## Migración de universos viejos

| Estilo viejo | Ideal nuevo | Rasgo |
|---|---|---|
| populista | Resultadista | — |
| derrochón | Resultadista | — |
| ahorrativo | Económico | — |
| empresario | Equilibrado | — |
| hincha | Equilibrado | Hincha del club |

- Al leer, `currentPresident` migra una copia sin escribir nada.
- Al cerrar la próxima liga, `ensurePresident` migra el presidente guardado: pone `ideal`, `traits`, `from` y `start`, y deja el estilo viejo en `legacyStyle`.
- El log, las elecciones anteriores y el resto de la historia no se tocan.
- El modo clásico no se toca.


## Transmisión de partidos (09/12/2026)

El motor no cambia: los dados de siempre y la misma duración (unos 5 segundos un partido y 3 por partido en una fecha; un partido con un momento grande puede durar hasta 1 segundo más). Lo nuevo es cómo se cuenta.

- **`src/ui/matchDrama.js`** (sin pantalla, con tests): recorre los pasos del partido y da, para cada uno:
  - una temperatura de 0 a 100, que se traduce en un clima (frío, normal, caliente o fuego);
  - el momento a mostrar: remontada épica, lo dio vuelta, lo empató, sobre la hora, lluvia de goles, locura, hat-trick, goleada, paliza, expulsado, aburrido, tensión, batacazo, partido histórico, ganó por penales o para el olvido;
  - el tono del gol: cada gol del partido suena un semitono más agudo, hasta el 11.º.

  Solo mira lo que ya pasó, así que nunca adelanta lo que viene.
- **`src/ui/broadcast.js`:** tablero con los colores de los dos clubes (`clubColor.js`), una línea de tiempo con los eventos y el último evento del lado del equipo que lo protagoniza.
  - **Gol:** toma el tablero con el color del equipo y tira confeti. Si el gol trae un momento, el gol grita el momento («¡REMONTADA ÉPICA!») con sus colores.
  - **Momentos sin gol:** se muestran en una franja.
  - **Clima:** luces de estadio, brasas en «fuego», gris en «frío», y en la tensión final el reloj late y el borde pulsa en rojo.
  - **Penales:** tiro por tiro, con puntos.
  - **Final:** el ganador brilla y el perdedor se apaga.
- **Fecha:** versión liviana, con solo los momentos grandes. Al terminar aparecen hasta 4 chips con lo destacado, cada uno con link a su partido.
- **Sonido:**
  - un ambiente de tribuna continuo que sube con la temperatura y explota en cada gol;
  - el gol con altura variable;
  - un latido en la tensión, grillos y bostezo en el aburrimiento, un sonido de sorpresa en el batacazo y un pitazo triste en el 0-0.
- **Movimiento reducido:** quedan los carteles y los colores, sin sacudidas ni partículas.
