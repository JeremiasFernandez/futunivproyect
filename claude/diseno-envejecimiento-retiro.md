# Envejecimiento, declive y retiro de jugadores

Estado: construido el 08/12/2026. Código en `src/core/lives.js` (sección "Envejecimiento, declive y retiro"), `src/core/simulation.js` (ELO en partidos), `src/ui/shell.js` (aviso) y `src/ui/settings.js`. Pruebas en `tests/lives.test.js`.

`diseno-jugadores-vivos.md` no está en el repo. Cuando vuelva, esta sección reemplaza lo que decía sobre edad y retiro.

## Por qué se cambió

Había jugadores de 50 años en actividad. Las causas eran estas:

1. El retiro venía **apagado por defecto** (`config.retirement` tenía que ser `true`). Era la causa principal.
2. La edad subía **una vez por liga terminada** y solo para los que la jugaban. Un libre no envejecía, y uno con dos ligas por año cumplía dos años.
3. Un jugador **libre nunca se retiraba**.
4. Si el club quedaba incompleto, el retiro **se perdía** en vez de quedar pendiente.
5. La chance era (edad − 34) × 20 %, demasiado baja a los 35 y 36.
6. El ELO y la media no bajaban con la edad. Solo bajaba la forma en el partido (`ageCurve`).

## Reglas nuevas

**Edad.** Cada jugador cumple **un año por cada año del universo** (`season.year`), al terminar la primera liga de ese año.
- Cumplen todos los jugadores que no están retirados, también los libres.
- Se guarda en `life.agedYear`.
- Un universo sin años usa la regla vieja: una vez por liga.

**Declive desde los 32.** En cada cumpleaños pierde ELO, y la media baja junto porque sale del ELO:

| Edad | 32 | 33 | 34 | 35 | 36 | 37+ |
|---|---|---|---|---|---|---|
| ELO | −10 | −15 | −20 | −30 | −40 | −50 |

En los partidos, desde los 32, lo que gana de ELO se achica un 8 % por año y lo que pierde crece igual. Los topes son la mitad de lo ganado y un 50 % más de lo perdido (`agedEloChange`). `ageCurve` y `formFactor` siguen igual.

**Retiro.** Se tira una vez por cumpleaños, con la semilla de siempre (`seed|persona|retiro|edad`):

| Edad | 34 | 35 | 36 | 37 | 38 | 39 | 40 | 41 | 42+ |
|---|---|---|---|---|---|---|---|---|---|
| Chance | 3 % | 15 % | 30 % | 50 % | 70 % | 85 % | 95 % | 98 % | 100 % |

Si el ánimo está por debajo de 30, suma 10 %.

- **Libres:** se retiran igual. La noticia dice que deja el fútbol sin club.
- **Club incompleto:** si sacarlo deja al club sin arquero o sin jugador de campo, el retiro queda decidido (`life.retirePending`). Al cerrar esa misma liga, el club sube de las inferiores un juvenil de 17 o 18 años para ese puesto y el veterano se retira (`replaceRetiring` en `core/decisions.js`, que usa `promoteYouth` con puesto fijo).
  - Agregado el mismo 08/12/2026, porque antes el único arquero de un club no se retiraba nunca.
- **Eternos:** los de clubes de jugador único no envejecen, no bajan y no se retiran.
- Un jugador retirado puede pasar a ser DT, como ya pasaba (`coachOrigins`).

## Configuración y universos viejos

- Los universos nuevos traen el retiro **activado**: los vacíos, los de plantilla y los de seed inicial.
- En un universo viejo con la opción sin tocar y veteranos de 38 o más, aparece un aviso arriba de todo: «El retiro por edad está apagado…», con los botones **Activar retiro** y **Dejarlo apagado**. No se fuerza nada.
- Si la opción se apagó a mano, no hay aviso.
- Los veteranos que ya existen (50 años, por ejemplo) se retiran al terminar la próxima liga después de activar el retiro, porque desde los 42 la chance es 100 %.
- No se les descuenta ELO por los años que ya pasaron.

## Medición

Simulé 8 años de AFA Soñada (845 jugadores, las 2 ligas repetidas con los mismos clubes):

- Se retiraron 178.
- El **99 % se retiró antes de los 40**: 15 a los 34, 33 a los 35, 47 a los 36, 51 a los 37, 24 a los 38, 6 a los 39 y 2 a los 40.
- Ningún jugador quedó en actividad con 40 o más.

## DT (cambio del 08/12/2026)

Antes, el retiro por edad de los DT empezaba a los 64 y topaba en 80 %. Además se bloqueaba si quedaban menos de 4 DT libres, así que podía haber DT dirigiendo a los 80.

Ahora sigue una tabla que llega a 100 % (`coachRetireChance` en `core/coachLife.js`, semilla `seed|persona|retiro-dt|edad`):

| Edad | 64 | 65 | 66 | 67 | 68 | 69 | 70 | 71 | 72+ |
|---|---|---|---|---|---|---|---|---|---|
| Chance | 15 % | 25 % | 35 % | 50 % | 65 % | 80 % | 90 % | 95 % | 100 % |

- Ya no se bloquea por falta de DT libres. Si después de los retiros quedan menos de 4 libres, llegan DT nuevos al mercado (`refillCoachMarket`, en `closeCoachSeason`).
- El club que se quedó sin DT lo cubre como siempre: interino o contratación.
- El retiro por falta de trabajo (años sin club según la reputación) no cambió.
- Todo esto también depende de la opción "Retiro por edad".
