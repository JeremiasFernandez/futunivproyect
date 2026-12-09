# Generar jugador y tope de 25 por plantel

Estado: construido el 08/12/2026. Código en `src/core/decisions.js` (`generatePlayerForTeam`, `nextGeneratedRole`, `canGeneratePlayer`), `src/core/selectors.js` (`SQUAD_LIMIT`, `squadSize`, `squadFull`) y `src/ui/views/teamProfile.js` (botón). Pruebas en `tests/generatePlayer.test.js`.

`diseno-jugadores-vivos.md` no está en el repo. Cuando vuelva, esto va en su sección "Generar jugador".

## Botón "Generar jugador"

Está en la ficha del club, junto a "Editar equipo". **Cada toque crea un jugador.**

**Puesto:**
- Si el plantel no tiene arquero, el jugador nuevo es arquero.
- Si no, va el puesto que más falte respecto del ideal: 2 arqueros, 5 defensores, 5 mediocampistas y 4 delanteros (`ROLE_NEED`, el mismo de los juveniles).
- Con todo cubierto, va el puesto con menos jugadores.
- Los empates se resuelven en el orden arquero, defensor, mediocampista, delantero. No hay azar.

**Nombre:** sale de `youthName`, el mismo generador que usan los juveniles, que evita repetir nombres del universo.

**Semilla:** cada generación tiene la suya, `seed|club|generar|contador`. El contador se guarda en `team.generated`. Así el resultado se puede reproducir y no toca el azar de los partidos.

**El jugador queda igual que uno creado a mano:** pasa por `createPerson`, con ELO 500 y la vida de siempre: rasgos de nacimiento, edad, ánimo y vínculo con el club.

**Clubes de jugador único:** el botón no aparece. El modo clásico no cambia.

## Tope de 25 jugadores por club

`SQUAD_LIMIT = 25`. Solo cuentan los jugadores, no el DT ni el resto del personal. El límite vale para todas las formas de entrar a un club:

| Cómo entra | Qué pasa si el club está lleno |
|---|---|
| Generar jugador | El botón se deshabilita y dice «Plantel completo: 25 jugadores» |
| Alta a mano (una) | Error `SQUAD_FULL` |
| Alta múltiple | Entran todos o ninguno: avisa cuántos lugares quedan |
| Alta por líneas | Cada línea que no entra queda marcada como error |
| Cambiar personal a jugador | Error `SQUAD_FULL` |
| Fichaje (Transferir / Fichar) | Error `SQUAD_FULL` |
| Juveniles | `MAX_SQUAD` pasó de 30 a 25: un club lleno no sube juveniles |
| Destino de pedidos de salida | Los clubes llenos no se eligen |
| Eventos del universo (ofertas, volver) | Los clubes llenos no se ofrecen |
| Fetiche que sigue a su DT | No se mueve |
| Mercado de agentes libres | Ya frenaba en 18, así que no cambia |

**Excepción:** un club incompleto, sin arquero o sin jugador de campo, siempre puede sumar lo que le falta.

Por eso el juvenil que reemplaza al único arquero que se retira sube después del retiro: el club queda incompleto por un momento y el reemplazo entra aunque hubiera 25.

**Universos viejos con más de 25:** nadie se va. Solo se bloquean las altas hasta que el plantel baje de 25 por salidas o retiros. El botón muestra, por ejemplo, «Plantel completo: 27 de 25».

**Juveniles que ya no entran:** en un club con 25 no sube ningún juvenil. Antes el tope de los juveniles era 30.

## Qué cambió en las pruebas viejas

- `domain.test.js` afirmaba «sin límite de tamaño», con 62 jugadores. Ahora verifica que el 26.º da `SQUAD_FULL` y que el personal no cuenta.
- `simulation.test.js` ("un plantel grande…") sigue probando un plantel de 38, armado como en un universo viejo, para asegurar que la simulación aguanta planteles de antes del tope.
