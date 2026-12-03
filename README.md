# TuLigaza: Chiqui T Simulator

Etapas 1 a 4, con transmisión de partidos, estadísticas e historial.

## Uso
- **Listo para usar**: abrí `index.html` (el de esta carpeta, no el de `src/`) en el navegador. Es un solo archivo, sin servidor.
- **Desarrollo**: el código está en `src/` como módulos ES. Sin build necesitás un servidor estático
  (por ejemplo `python3 -m http.server` dentro de `src/`).

## Comandos
- `node build.mjs` - genera `index.html` (un único archivo con todo incrustado).
- `node --test tests/*.test.js` - pruebas del dominio, las competiciones, la simulación y la persistencia.
- `node tests/e2e_broadcast.mjs` - prueba de la transmisión y la carga masiva en Chrome de escritorio y con emulación táctil. Requiere Node 22 o posterior y Chrome/Chromium. Si el navegador está instalado en otra ruta, indicarla en `CHROME_PATH`.
- `python3 tests/e2e*.py` — pruebas de punta a punta en Chromium (requieren Playwright): flujo completo, escudos,
  efectos y animaciones, sonido, competiciones (ligas, grupos, sorteo, cuadro) y actualización de universos viejos.

## Estructura
- `src/core/` reglas del dominio (sin DOM): estado, equipos, personas, transferencias, tiers, ELO, invariantes.
- `src/storage/` persistencia: IndexedDB (una base por universo), memoria (pruebas), sesión con guardado automático y migraciones.
- `src/ui/` interfaz: sonido (Web Audio sintetizado), efectos, configuración, componentes, formularios y vistas.
- `build.mjs` junta los módulos en un solo HTML.

## ELO
- Equipos y jugadores empiezan en 500. No se edita a mano: la única vía de cambio es `core/elo.js`
  (`teamEloDelta`, `playerEloDelta`, `adjustElo`), que se aplica después de cada partido simulado.
- La calificación de cada partido es un dato aparte: el ELO no la reemplaza.

## Competiciones (Etapa 2)
- Una **competición** (liga o eliminatoria) define reglas; cada **temporada** es una edición que copia esas reglas.
- El sorteo, el fixture y los cruces son reproducibles: salen de la semilla del universo (`core/prng.js`).
- La copa admite reglas independientes para cruces y final. Si se elige un desempate neutral, se programa únicamente cuando la ida y la vuelta terminan igualadas en el global.
- Se pueden elegir 1, 2, 4, 8 o 16 clasificados. En las reglas de la temporada, elegí un cupo común o cupos distintos según el tamaño de cada grupo. Si el cuadro queda incompleto, los mejores sembrados pasan directo.

## Simulación (Etapa 3)

- Desde Fixture se puede simular un partido o toda la fecha actual. Desde el cuadro eliminatorio también se puede simular un encuentro disponible y desde Fixture completar la ronda, incluidos sus desempates.
- Al abrir un partido, la transmisión recorre los minutos y actualiza el marcador con cada gol. El fixture revela los partidos uno por uno y deja abierta la fecha jugada. La reproducción se puede saltar y usa las preferencias de sonido y movimiento.
- Desde Miembros, **Agregar varios integrantes** acepta un nombre por línea o un comando de rol antes del nombre. Las líneas correctas se guardan y las que necesitan corrección quedan en el formulario.
- Los informes guardan los acontecimientos, las estadísticas, las notas individuales y el cambio de ELO de equipos y jugadores.
- La estabilidad de los DT se configura por universo. Las salidas automáticas aparecen en el informe del partido y en el historial del entrenador.

## Ajustes del fixture y del selector

- El fixture agrupa las fechas y muestra los partidos de cada fecha en una columna.
- La transmisión de una fecha abre con 0,5 s de presentación. Cada marcador se revela y queda quieto 1 s. Entre partidos se agrega 0,5 s antes del siguiente. El resumen final queda en pantalla hasta tocar **Continuar**. La preferencia **Sin animaciones** muestra el resumen de inmediato.
- **Transferencias** abre las dos secciones del mercado. El menú se cierra al elegir una, tocar afuera o pulsar Escape.
- Eliminar un universo pide un código nuevo de tres cifras. Se elimina su base IndexedDB y su entrada en el selector. Si otra pestaña mantiene abierta la partida, cerrala para liberar el acceso.

### Pruebas de estos ajustes

| Prueba | Comprobación |
| --- | --- |
| Suite de dominio, reproducción y persistencia | 78 pruebas aprobadas con `node --test tests/*.test.js`. |
| Fixture y transmisión en Chrome | 8 partidos alineados en una columna. Se miden la presentación, la permanencia de cada marcador y la pausa antes del siguiente partido. Se comprueba el resumen hasta continuar. |
| Menú de transferencias en Chrome | Las dos secciones abren por separado y el desplegable se cierra al elegir o al tocar afuera. |
| Eliminación y persistencia en Chrome | Un código incorrecto conserva los datos. Reabrir genera otro código. El código correcto elimina una partida de esquema antiguo, incluso si hay que esperar el cierre de una conexión. Después de recargar, la base sigue eliminada y la otra partida conserva sus resultados y ELO. |

La prueba de Chrome incluida en `tests/e2e_broadcast.mjs` usa escritorio de 1280 × 900 y emulación táctil de 390 × 844.

## Etapa 4 · Estadísticas y carrera

- **Estadísticas** en la navegación abre los rankings y récords del universo. Cada competición y temporada tiene su propia pestaña de estadísticas, premios y partidos jugados.
- El **gráfico de puntos por fecha** de las ligas aplica los puntos de esa edición a cada resultado. El selector permite comparar clubes y cada punto muestra el club, la fecha y los puntos al enfocarlo, pasar el cursor o tocarlo. Las fechas de descanso y los partidos pendientes quedan sin valores.
- **Historial** en un equipo incluye palmarés, posición y participación por temporada, ascensos y descensos reflejados en las nuevas ediciones, rachas, localía, evolución de ELO y las etapas de sus integrantes.
- **Carrera** en el perfil de un jugador incluye totales, desglose por equipo, temporada y competición, títulos, premios y el detalle de su ELO y calificación partido por partido. La nota media reciente promedia hasta 10 calificaciones. El ELO conserva la escala inicial y las reglas anteriores.
- Las figuras se determinan por la mejor calificación del partido. Las ediciones finalizadas otorgan premios de goleo, asistencias, calificación y vallas invictas. Los empates en la marca comparten el reconocimiento. El título se atribuye al club en el que el jugador estaba inscrito cuando se confirmó el campeón.
- Las estadísticas se calculan a partir de resultados, informes y registros de pertenencia a los clubes. Cada universo mantiene sus propios datos. Las tandas de penales quedan en el informe del partido y los goles de una tanda no integran las estadísticas regulares.
- Los marcadores antiguos siguen contando. Los campos que esos informes no guardaban, como xG individual, tiros al arco individuales, distancia y asistencia de público, se muestran como no disponibles o se calculan con los informes que sí los registran. En ligas antiguas resueltas por orden alfabético, el campeón se conserva, aunque el orden exacto de otros equipos empatados puede depender de sus nombres actuales. Las nuevas ediciones guardan el orden final.

### Verificación de la Etapa 4

| Prueba | Comprobación |
| --- | --- |
| Cálculo y puntos por fecha | Estadísticas colectivas e individuales, uso de puntos personalizados, vallas invictas, porcentaje de atajadas, datos faltantes y fechas de descanso con 2, 3, 8 y 15 equipos. |
| Historial y aislamiento | Traspaso entre clubes con historial de dos temporadas, atribución de títulos, ascenso y descenso, orden archivado estable, ELO gradual y reapertura sin duplicados. |
| Chrome de escritorio y móvil táctil emulado | Comparación de dos equipos, leyenda, interacción con los puntos, actualización tras simular, ausencia de valores pendientes, rankings, perfiles y récords. También verifica las regresiones de fixture, simulación y borrado de partidas. |
| `index.html` autónomo | Apertura por `file:`, creación de una partida, salida y reapertura en el navegador. |

## Jugadores vivos

- Cada jugador nace con 2 o 3 **rasgos** fijos (Leal, Calentón, Mufa, Pecho frío, Botinero, etc.) y una **edad**. Salen de la semilla del universo: no se editan.
- El **ánimo** (0 a 100) cambia con resultados, goles, clásicos, títulos y partidos en el banco, y guarda los motivos recientes.
- El **vínculo con cada club** va de Basura a Leyenda. Arranca en Aceptado si el jugador tiene más ELO que el promedio del plantel e Indiferente si no. Sube con partidos, goles y títulos; irse al clásico rival lo desploma.
- El ánimo, la edad y algunos rasgos tienen un **efecto mínimo** en los partidos (`core/lives.js`, `formFactor`). Los jugadores de clubes de jugador único son eternos: no envejecen ni los afecta la edad.
- La edad sube una vez por cada liga terminada. El **retiro por edad** es opcional (Configuración → Jugadores y DT).
- **Favoritos** en la navegación: tarjetas con ánimo, vínculo y forma reciente, más las novedades de cada jugador seguido.
- El perfil del jugador se ordena en tres pestañas: Resumen, Carrera e Historia (biografía, clubes y transferencias).
- Los universos anteriores reconstruyen todo esto desde su historial la primera vez que se abren.

### Decisiones de los jugadores (Fase 3)

- Después de cada partido, un jugador puede **querer irse** si está bajoneado, si la hinchada no lo quiere, si lleva muchos partidos en el banco, si se peleó con el DT o si es ambicioso y siente que el club le queda chico. Los leales casi nunca se van; los mercenarios, más seguido.
- Elige destino según sus rasgos: el ambicioso busca un club más grande, el que fue ídolo en otro club vuelve a casa, nunca vuelve adonde lo odian ni se va al clásico rival (salvo el mercenario). Si no hay ningún club que le sirva, queda libre.
- **Configuración → Jugadores y DT**: *Facilidad para irse* (Desactivado, Baja, Normal, Alta) y *Quién decide* (Te piden permiso / Se van solos). Desactivado tampoco tiene peleas con el DT. Los universos creados antes de esta versión arrancan en Desactivado; los nuevos, en Normal con permiso.
- Con permiso, los pedidos aparecen en **Transferencias → Pedidos de salida** y en el perfil del jugador. Rechazar le baja el ánimo; si las cosas mejoran, retira el pedido solo. Una salida nunca deja a un club incompleto ni con menos de 6 jugadores.
- **Peleas con el DT**: más probables en calentones, suplentes ambiciosos y jugadores destruidos. Se olvidan cuando cambia el técnico.
- **Relaciones** en el perfil: dupla (con quién más goles combinó), víctima favorita, némesis (un jugador de su mismo puesto en el clásico rival de su club o, si no hay, en un clásico secundario; entre varios, el que más enfrentó), peleas y clubes donde lo odian.
- **Juveniles**: con las salidas activadas (en cualquier nivel), al terminar cada liga cada club tiene un 50 % de chances de subir un juvenil de 17 o 18 años desde las inferiores (en promedio, uno cada dos temporadas). Ocupa el puesto donde el plantel tiene menos jugadores, arranca con ELO 500, aceptado por su hinchada y con la marca "De las inferiores" en el perfil. Los clubes de jugador único y los planteles de 30 o más no suben juveniles. Con las salidas desactivadas no aparecen.

## Calificación de partidos

- Cada partido jugado recibe una nota del 0 a 10 con un decimal (`core/matchQuality.js`). Suman los goles (con rendimiento decreciente después del sexto), los tiros al arco, la paridad del resultado, las remontadas, los cambios de líder, los goles decisivos sobre el final, las expulsiones, los penales, los hat-tricks, la prórroga y la tanda, y la importancia (clásicos y finales). Las goleadas y los 0-0 sin llegadas restan.
- Categorías: Bodrio (< 4,5), Flojo, Normal (5,5), Bueno (6,5), Muy bueno (7,5), Partidazo (8,5) y Legendario (9,5 o más). Arriba de 8 cada punto cuesta el doble, así que el 10 queda para lo excepcional.
- Referencia con la AFA Soñada (unos 2.400 partidos): promedio 6,5, el 80 % entre 5 y 8 y unos 3 legendarios cada mil.
- Aparece en la ficha del partido (con los motivos), en el fixture, en el resumen de la transmisión, en el archivo de partidos y en la pestaña **Partidos** de Estadísticas (ranking de los mejores y los más aburridos, y reparto por categoría), tanto del universo como de cada competición y temporada.
- Se calcula del informe del partido: vale también para los partidos jugados antes de esta versión.
- **Avisos en pantalla**: las noticias de partidos se siguen guardando en Eventos → Noticias, pero solo aparecen como aviso los partidos con calificación de 8 o más y los clásicos (rivalidad principal), con un solo aviso por partido. Los resúmenes de fecha ya no avisan. Los partidos de 8 o más tienen su propia noticia ("¡Partidazo!").

## Lesiones

- Después de cada partido, cada jugador que lo jugó puede lesionarse (alrededor de 1,6 % por partido completo; más a los 31+ y 34+, a los calentones, los fiesteros y los que recién vuelven). El sorteo es aparte, así que no cambia el desarrollo del partido.
- Gravedad: leve (1-2 partidos), media (2-7) o grave (8-24, como ligamentos cruzados o fractura). Los mayores de 32 tienen lesiones más graves. Se cuenta en partidos de su club.
- Los lesionados no juegan ni se bajonean por estar afuera. Si un club se queda sin arquero o sin jugadores de campo sanos, juega infiltrado el que haga falta. Al volver, juegan algunos partidos sin ritmo (rinden un poco menos).
- Se ven en el parte médico del partido, en el perfil (con el tiempo que le falta), en la figurita (🤕) y en Favoritos. Las lesiones graves salen en Noticias, y como aviso solo si el jugador es favorito.
- Los jugadores únicos nunca se lesionan. Se puede apagar en Configuración → Partidos.
- Referencia con la AFA Soñada: unas 7 lesiones por club por temporada y, en promedio, menos de un lesionado por club a la vez.

## Jugador único en las estadísticas generales

- En rankings, tablas y récords del universo y de las competiciones, los números acumulados del jugador único (goles, asistencias, tiros, xG, atajadas, tarjetas, penales) se dividen por 5 para compararlo con el resto. Los partidos jugados y la nota media no cambian. La ficha del partido y la carrera en su perfil muestran los números reales.

## Carrera del jugador (rediseño)

- `ui/careerView.js` reemplaza las seis pestañas anteriores por tres (en el modo de estadísticas Dinámico; el modo Compacto conserva las tablas):
  - **Resumen**: nota media grande, ELO actual y pico, números principales (distintos para arqueros), cuatro momentos (el partido de su vida, su mayor tarde de gol, su mejor temporada, su pico de ELO), perfil de juego en percentiles contra los jugadores de su puesto con 5 o más partidos, y una vitrina con títulos y distinciones de temporada (goleador, máximo asistidor, mejor nota).
  - **Trayectoria**: línea de tiempo por etapas en cada club, con totales, vínculo con la hinchada y sus temporadas; abajo, el reparto por competición.
  - **Evolución**: gráfico interactivo de ELO o nota (promedio de 10 y nota de cada partido), con fondo por club y trofeos marcados; ficha del partido elegido, forma reciente (últimos 10) y rachas.

## Cuánto pesa el nivel en los partidos

- Opción por universo en Configuración → Partidos: Demasiado, Mucho, Normal, Poco o 100 % aleatorio.
- Un solo ajuste gobierna todo lo que no es suerte: ELO de clubes y jugadores, DT, ánimo, edad, rasgos y localía (y, más adelante, la hinchada y la economía de los clubes).
- Calibrado con miles de partidos: un favorito con 300 de ELO más jugando de local gana alrededor del 55 % (Demasiado), 50 % (Mucho), 45 % (Normal) y 43 % (Poco); el resto se reparte entre empates y derrotas. En 100 % aleatorio no hay favoritos ni localía: cada equipo gana más o menos el 37 %.
- "Poco" es la fórmula original: los universos anteriores no tienen la opción, quedan en Poco y dan exactamente los mismos resultados. Los universos nuevos arrancan en Normal.
- El ELO se sigue moviendo con los resultados en todos los niveles, y las notas de los jugadores siguen midiendo su rendimiento. El Super Ayudín no depende de este ajuste.

## Hinchada viva

- Cada club tiene el humor de su hinchada (`core/fans.js`), de -100 a 100: Crisis, Harta, Enojada, Indiferente, Feliz y Extasiada. Los clubes arrancan Indiferentes.
- Lo mueven los resultados comparados con lo que se esperaba según el ELO (un batacazo vale mucho más que ganarle a un chico), los clásicos (x2 el principal), las finales, las goleadas, las rachas, el espectáculo (partidos de 8,5 o más y bodrios), los títulos (+35), los descensos (-35), los ascensos (+30), quedar eliminado de una copa, vender a un ídolo y traer a alguien que la hinchada odia. Con el tiempo, la gente se calma.
- Efectos: público en la cancha (de -30 % a +15 %), crecimiento de hinchas, presión sobre el DT (baja su confianza, que pesa en la renovación), cariño de los jugadores al club y, en Normal, Mucho y Demasiado, un empujón (o un peso) de local. En Poco y en 100 % aleatorio la tribuna no influye en los partidos.
- Se ve en la ficha del club (panel con escala, motivos y efectos), en el encabezado y en las tarjetas de Equipos. Llegar a Extasiada o a Crisis sale en Noticias; avisa en pantalla solo si el club es favorito.

## Economía de los clubes

- La plata es un termómetro: nunca cambia los partidos. Se puede apagar en Configuración → "Economía de los clubes". Todo en dólares (`core/economy.js`).
- Valor de los jugadores: crece fuerte con la media (media 40 ≈ $ 700 mil, 60 ≈ $ 2,5 M, 80 ≈ $ 9 M, 95 ≈ $ 24 M), lo ajustan la edad (los pibes valen más, los veteranos menos; el jugador único no envejece), algunos rasgos (Vende humo +15 %, Calentón −10 %, Botinero goleador +10 %) y las lesiones. Los DT no tienen precio.
- Caja del club: arranca con el 30 % del valor del plantel más $ 20 por hincha. Por partido entran socios y merchandising (de $ 2 a $ 25 por hincha según el humor de la tribuna, la mitad en cada partido), entradas de local ($ 15 por espectador), sponsors (según ELO, prestigio y tamaño de la hinchada) y premios por títulos (1 % del valor de todos los planteles del torneo). Salen los sueldos: el 11 % del valor del plantel por temporada.
- Pases: entre clubes, el que compra paga el valor del jugador y el que vende lo cobra. Fichar agentes libres y liberar es gratis. Vos podés mandar a un club a la deuda; las salidas automáticas solo van a clubes que pueden pagar.
- Estados: Inhibido (debe más que un año de sueldos: no puede recibir salidas, sale en Noticias), En deuda, Ajustado, Saneado y Millonario. Deber plata enoja un poquito a la hinchada.
- Se ve en el encabezado y en el panel "La caja del club" de cada equipo (balance de la temporada, los que más valen, movimientos), en el perfil del jugador ("Valor"), en Transferencias (valor del jugador, caja del destino y precio en el historial), en los pedidos de salida y en Estadísticas → Mercado (clubes más ricos, planteles más caros, jugadores más valiosos, ventas récord, más endeudados).
- Calibración (AFA Soñada, 3 temporadas): la mayoría de los clubes queda Saneado; se endeudan los que más compran. Los clubes de jugador único quedan afuera de la economía.

## Vida de los clubes

- Se apaga en Configuración → "Vida de los clubes" (`core/clubLife.js`, constantes en `core/clubTraits.js`). Como la economía, no cambia los partidos; solo el estadio pone techo al público.
- **ADN**: rasgos que se ganan con la historia y se recalculan al cerrar cada liga: Grande (5+ títulos), Copero (3+ copas), Cantera (3+ juveniles: sube pibes un 60 % más seguido), Billetera y Exportador (compró o vendió más de un plantel y medio; el Exportador vende un 10 % más caro), Ascensor (3+ ascensos o descensos), Club de barrio (hinchada chica: cada hincha deja un 15 % más), Maldito (10+ temporadas sin títulos) y Mufa histórica (3+ finales perdidas).
- **Directiva**: cada club tiene presidente con estilo (Populista, Ahorrativo, Derrochón, Empresario, Hincha de toda la vida) que toca sueldos, sponsors, cuánta deuda se banca para fichar y si amplía el estadio. Si el club tiene un presidente cargado como miembro, se usa ese; si no, la directiva es solo un nombre. Elecciones cada 4 temporadas: pesan el humor de la hinchada, los títulos del mandato y las cuentas.
- **Estadio**: arranca con lugar para el 70 % de la hinchada y pone techo al público. Si se llena (90 % de ocupación media) se puede ampliar un 25 %, pagando por butaca. Mantenimiento por partido de local.
- **Épocas**: Era dorada (2 títulos en 4 temporadas), Crisis (descenso, inhibición o hinchada en crisis), Reconstrucción (las 2 temporadas después de una crisis), Sequía (8+ sin títulos) y Tranquilidad. Se ven en el encabezado y en una línea de tiempo en Estadísticas e historial.
- **Eventos** (35 % por club y temporada): sponsor nuevo, problemas con la barra, mecenas, deuda que explota, aniversario, escándalo en la directiva y récord de camisetas. También hay noticia de venta récord.
- **Semana de clásico**: cuando el próximo partido es contra el rival principal, sale en Noticias y se ve una franja en la ficha del club.
- Rendimiento: el índice histórico y el de clásicos ya no se rehacen cada vez que se guarda algo; solo cuando hay resultados nuevos. Simular dos temporadas seguidas de AFA Soñada pasó de unos 70 s a unos 20 s.

## Historia del club (rediseño)

- La pestaña "Estadísticas e historial" del club pasa a llamarse **Historia** (`ui/clubHistory.js`). Reemplaza las 6 sub-pestañas viejas (`ui/clubDesk.js`, que queda sin uso) y los paneles sueltos de épocas y dirección técnica por una portada y tres secciones:
  - Portada: escudo, época y ADN, títulos, partidos, efectividad, goles, ELO con pico, mejor puesto y la barra de ganados, empatados y perdidos.
  - **Leyenda**: momentos (mayor goleada, peor derrota, rachas, mejor temporada de liga, pico de ELO), vitrina agrupada por torneo con ascensos y descensos, rendimiento de local y de visitante, últimos 10 partidos y rendimiento por competición.
  - **Trayectoria**: barra de épocas con la crónica del club, gráfico de evolución (ELO, puesto, puntos, goles, victorias) y una línea de tiempo temporada por temporada con todas las competiciones de cada una.
  - **Ídolos**: líderes (goleador, más partidos, asistidor, mejor nota), el once histórico en una cancha (4-3-3), la tabla ordenable de todos los que jugaron en el club y los ciclos de cada entrenador.
- El modo de estadísticas compacto (Configuración) sigue mostrando las tablas de siempre.

## Configuración por pestañas e inicio más limpio

- La Configuración tiene cuatro pestañas: **Pantalla y sonido** (vale para todo el navegador), **Partidos** (cuánto pesa el nivel, lesiones, prestigio federativo), **Jugadores y DT** (salidas, quién decide, retiro, estabilidad de los técnicos) y **Clubes y prensa** (economía, vida de los clubes, eventos y noticias). Las tres últimas aparecen solo dentro de un universo y avisan que valen solo para ese universo. Cada opción tiene su explicación al lado. Recuerda la última pestaña abierta.
- En el inicio, Plantillas, Importar universo, Importar seed y Backups quedan en un solo botón, **Plantillas y más**.
- Limpieza: se borró `ui/clubDesk.js` (el historial viejo del club) y funciones y estilos que ya no se usaban.

## Importancia de las competiciones y hinchada Eufórica

- Cada competición tiene una **importancia** de 1 a 5 estrellas que elige el usuario: en la página de la competición (tocando las estrellas) o en Editar reglas (`core/importance.js`). Reemplaza la vieja "categoría" F–S que salía de la cantidad de ediciones jugadas.
  - Menor ★ · Común ★★ · Importante ★★★ · Grande ★★★★ · Máxima ★★★★★.
  - Si nunca se eligió: la liga de primera es Importante; las ligas de ascenso y las copas, Comunes.
- Qué cambia según la importancia: el festejo de la hinchada por el título (+12, +20, +30, +45 y +65; Máxima lleva al Éxtasis), el premio en plata (×0,3, ×0,6, ×1, ×2, ×4), cuánto se alegran y se encariñan los jugadores campeones, cuánto pesa cada partido para la tribuna (×0,75 a ×1,3), cuánto duele quedar afuera y el orden de la vitrina.
- Nuevo nivel de hinchada **Eufórica 🥳** entre Feliz y Extasiada (Feliz desde 20, Eufórica desde 50, Extasiada desde 80). Con resultados, la alegría tiene techo en Eufórica. **Extasiada** solo se alcanza ganando una competición Máxima o con **títulos seguidos** (el segundo dentro de los 45 partidos del anterior; las copas Menores no cuentan). Cuando baja del Éxtasis, hace falta otra gesta para volver.
- Referencia AFA Soñada con la Libertadores en Máxima, una temporada: el campeón de la Libertadores queda Extasiado; el de la SuperLiga, Eufórico; el de la Copa Argentina, Feliz.
- **Palmarés con jerarquía** (`ui/trophyParts.js`): cada nivel tiene su copa (bronce para Menor, plata para Común, oro para Importante, oro con brillo para Grande y la copa de leyenda con rayos y destellos para Máxima). Las vitrinas del club y del jugador ordenan de mayor a menor y la Máxima ocupa el doble de lugar. La portada de la Historia del club muestra cuántos títulos tiene de cada nivel.
- **Gloria**: cada título suma según su importancia (Menor 1, Común 2, Importante 4, Grande 8, Máxima 15). El **Palmarés histórico** del universo se ordena por gloria, no por cantidad de títulos: una Libertadores vale casi como cuatro ligas.

## Menos noticias (filtro de "esto es noticia")

- `core/press.js` decide qué se publica. Las noticias chicas (`minor`) solo salen si tocan a un club o jugador **favorito** o a uno de los **6 clubes de más ELO**; algunas (pases y pedidos de salida de jugadores comunes) solo para favoritos.
- Siempre salen: campeones, partidazos de 9 o más, finalistas de copa, hinchada en Éxtasis, épocas doradas, maldiciones rotas, cuádruples goles, nuevas leyendas y ventas que superan por mucho el récord.
- Avisos en pantalla: solo las noticias de favoritos y los campeones. El resto se lee en La Tribuna.
- Se sacaron los resúmenes "Así cerró la fecha" y la noticia de triplete repetida (salía dos veces).
- AFA Soñada, una temporada sin favoritos: de 842 noticias (695 avisos) a unas 60 (5 avisos).

## Velocidad: índices incrementales

- `historyIndex` (`core/statistics.js`) ya no se rehace con cada partido: cuando solo entran partidos nuevos los suma al final; si algo se borró o cambió de orden, reconstruye de cero. Tiene `rev` (crece al sumar) y `built` (crece al reconstruir) para que otros cachés sepan qué cambió.
- `rivalryIndex` (`core/rivalries.js`) procesa solo los partidos nuevos y recalcula los clásicos secundarios solo de los clubes que jugaron.
- `state.index()` (planteles) se rehace solo si un stint cambió de club, persona, fechas o rol; actualizar el contrato de un DT ya no lo invalida.
- `seasonMatches` y `matchesOfTie` usan un índice que se rehace solo al agregar o borrar partidos. Los últimos partidos de cada DT salen del índice histórico del club.
- Resultado con AFA Soñada (dos ligas): de 7 → 19 → 32 ms por partido en las temporadas 1 a 3 a 1,2 ms fijos. Una temporada completa con copas: de 10 s a 1,6 s.
- Verificado: con los ids fijados, el código nuevo y el viejo dan exactamente los mismos resultados, planillas, ELO, ánimo, vínculos, planteles, hinchadas y plata; el índice incremental y el reconstruido de cero son idénticos.

## Guardado compacto de los partidos

- `storage/compact.js`: las planillas de jugadores, los eventos y las estadísticas de cada partido se guardan como listas con máscaras de bits (campos presentes, ceros y nulos) en vez de objetos; puesto y tipo de evento van como códigos; el DT repetido se guarda una vez. Es **sin pérdida** (`unpackMatch(packMatch(m))` da exactamente lo mismo) y en memoria el juego sigue usando los objetos completos.
- Se aplica al guardar en IndexedDB, al exportar, en los backups y en las seeds; al cargar e importar se descomprime. Los archivos exportados con versiones anteriores se siguen pudiendo importar.
- Universos viejos: al abrirlos por primera vez con esta versión se hace un **backup automático** y se reescriben los partidos en el formato compacto (una sola vez).
- Las listas de campos (`PLAYER_KEYS`, `EVENT_KEYS`, `STATS_KEYS`) y de textos solo pueden crecer agregando al final. Un campo nuevo que no esté en la lista no se pierde: ese objeto se guarda entero.
- AFA Soñada (dos ligas): cada partido pasa de ~8,8 KB a ~3,5 KB (60 % menos). El universo completo: 8,3 → 4,3 MB tras 1 temporada; 15,3 → 7,3 MB tras 2; 20,9 → 9,7 MB tras 3 (54 % menos en total). En el navegador real, 378 partidos pasaron de 3,3 MB a 1,4 MB y quedaron idénticos al recargar.

## Compresión: exportaciones, backups y temporadas archivadas

- **Exportaciones**: se descargan como `.tuligaza` (JSON comprimido con gzip del navegador). Importar acepta `.tuligaza`, `.gz` y el `.json` de siempre (`readGameFile` detecta solo el formato). Si el navegador no puede comprimir, se baja el JSON.
- **Backups** (en IndexedDB): se guardan comprimidos; los viejos se siguen leyendo.
- **Temporadas archivadas** (IndexedDB versión 3, tabla `archives`): cuando una competición tiene al menos 2 ediciones más nuevas terminadas (`KEEP_RECENT`), los partidos de las anteriores se guardan juntos en un bloque comprimido y se borran sus copias sueltas, en una sola escritura. Pasa al abrir el universo y cada vez que termina una temporada.
  - **No esconde nada**: al abrir se descomprime todo y el juego tiene todos los partidos en memoria, como siempre.
  - Si se modifica un partido archivado, la versión nueva se guarda suelta y pisa a la del bloque; en el siguiente archivado se vuelve a compactar. Si se borra, se rearma el bloque sin él.
- Navegador real, 6 temporadas con liga y copas (378 partidos): de 3,3 MB originales a 0,63 MB (450 KB sueltos de las 2 últimas temporadas + 180 KB archivados, unos 0,7 KB por partido archivado). Exportación: de 1,86 MB (JSON compacto) a 320 KB.

## DTs vivos · Etapa 1: contratos, renovación y despidos
- Los contratos se cuentan en **temporadas de liga** (las copas no gastan contrato) y duran de 2 a 4.
- Al vencer, la directiva repasa la etapa: títulos (pesados por su gloria), objetivos de liga cumplidos, confianza y humor de la hinchada. Si le ofrece seguir, el DT puede aceptar o no. Un DT puede renovar varias veces y quedarse años.
- Con **Te piden permiso** (la misma opción que las salidas de jugadores) la renovación aparece en **Pedidos → Renovaciones de DT** con el balance de la etapa y los botones *Renovar* / *Dejarlo ir*.
- **Despidos por racha sin ganar** (empates y derrotas cuentan): los clubes más grandes por gloria tienen menos paciencia. Top 10 % → 5 partidos, top 25 % → 6, top 50 % → 7, el resto → 8. Sin títulos todavía, desempata el ELO. Estabilidad Alta suma 2 partidos, Baja resta 1, Desactivadas no echa a nadie. El campeón no se echa. El jugador-DT sigue con su regla de 10 derrotas seguidas.

## DTs vivos · Etapa 2: reputación, mercado y sueldos
- Cada DT tiene **reputación** (base 1000, de 300 a 3500), que reemplaza al ELO como medida de cuán buscado es. Niveles: ❔ Desconocido, 🌱 Promesa (600), 👔 Respetado (1000), 🎖️ Prestigioso (1500), 💎 Elite (2000), 👑 Leyenda (2700). Los DT nuevos arrancan entre 300 y 1700.
- Sube con los títulos (40 por punto de gloria: una liga Importante +160, una Máxima +600), con cumplir objetivos de liga (hasta +75), con dirigir clubes grandes y con renovar. Baja con despidos (−60), renuncias (−20), descensos (−80), objetivos fallados y cuando no le renuevan. El ELO de DT suma o resta encima.
- **Mercado**: los clubes eligen por orden de grandeza (gloria, después hinchas y ELO). Cada uno busca una reputación acorde a su tamaño: los grandes van por los mejores. Un DT de mucha reputación no agarra un club chico, salvo que lleve mucho tiempo sin trabajo.
- Un grande con vacante puede **romperle el contrato** a un DT de un club mucho más chico si tiene bastante más reputación que los libres.
- **Sueldos**: el DT cobra según su reputación (1000 → 60 mil por temporada, 2000 → 240 mil, 3500 → 735 mil). Se fija al firmar y se actualiza al renovar. Aparece en la economía como "Sueldo del DT"; un club tiene que poder pagarlo para contratarlo. Los sueldos de los jugadores bajaron del 11 % al 10 % del valor del plantel para compensar.
- La lista de DT se ordena por reputación y muestra el nivel, el ELO y el sueldo; el perfil muestra reputación, nivel y sueldo del contrato.
- Universos anteriores: la reputación inicial se arma con los títulos y despidos que ya tiene cada DT.

## DTs vivos · Etapa 3: perfil vivo
- Cada DT tiene **rasgos** de nacimiento (1 o 2): 🗣️ Motivador (sus jugadores festejan más), 🧠 Estratega (su táctica pesa 30 % más), 🌱 Formador (su club sube más juveniles), 🏆 Copero (se agranda en mano a mano y finales), 🔥 Sanguíneo (la confianza le sube y baja el doble), 🧘 Paciente (aguanta 2 partidos más sin ganar), 💼 Mercenario (pide 30 % más de sueldo, tope "Querido" con las hinchadas, se va si lo buscan), ❤️ Hijo del club (en su club de origen arranca querido y vuelve aunque sea chico), 🤝 Leal (renueva casi siempre), 🚀 Ambicioso (en un club chico no renueva fácil y se va si lo llama un grande). Estratega y Copero solo pesan con el ajuste de nivel nuevo (no en la fórmula original).
- **Vínculo con cada hinchada** (de 🗑️ Basura a 👑 Leyenda), mucho más sensible que el de los jugadores: victoria +6, derrota −7, empate −1; partidos grandes casi el doble y los clásicos suman o restan más. Los títulos lo disparan. Pesa en la renovación.
- **Ánimo**, **edad** (de 36 a 63 al empezar; cumple años una vez por temporada) y **retiro** desde los 64 si está activada la opción de retiros (siempre quedan DT libres en el mercado).
- **Hitos**: debut, primera victoria, partidos y victorias redondas, títulos, firmas, despidos, renovaciones, cambios de hinchada, DT de la temporada y retiro.
- **Jugador fetiche** (el que más dirigió, mínimo 15 partidos): con 25 partidos o más, a veces se lo lleva al club nuevo. **Bestia negra** y **víctima favorita**: su historial contra otros DT.
- **DT de la temporada** en cada liga: el que más superó su objetivo (el título suma). Le da +50 de reputación y noticia.
- El perfil de un DT tiene pestañas **Resumen** (ánimo, hinchada, personalidad, contrato, relaciones, hitos, hinchadas), **Trayectoria** (distinciones, carrera por clubes, biografía) y **Evolución** (gráficos de reputación y ELO). Los DT se pueden seguir en Favoritos.
- Universos anteriores: el perfil se arma con los partidos que siguen cargados.

## DTs vivos · Etapa 4: filosofías y estilos en los partidos
- Cada DT tiene una **filosofía** de nacimiento y en cada partido elige un **estilo**: 🛡️ Defensivo, ⚖️ Equilibrado u ⚔️ Ofensivo.

| Filosofía | Defensivo | Equilibrado | Ofensivo | Además |
| --- | --- | --- | --- | --- |
| 🧮 Sacapuntos | 50 % | 40 % | 10 % | Pocos goles para los dos |
| 🎯 Tiki-taka | — | 55 % | 45 % | +8 de posesión, le llegan menos |
| 🎨 Juego bonito | — | 35 % | 65 % | Más goles para los dos y +0,3 en la calificación del partido |
| 🧩 Pragmático | azar | azar | azar | No mira al rival |
| 🧱 Cerrojo | 80 % | 20 % | — | Muy difícil hacerle goles |
| ⚡ Presión alta | — | 30 % | 70 % | +30 % faltas y lesiones, +15 % tarjetas |
| 🏹 Contragolpe | 60 % | — | 40 % | +15 % de llegadas contra un rival ofensivo |
| 🥊 Ganar como sea | azar | azar | azar | +25 % faltas, +30 % tarjetas |

- Salvo Pragmático y Ganar como sea, el contexto inclina el estilo: favorito o local, más ofensivo; contra uno más fuerte o de visitante, más defensivo.
- **Piedra, papel o tijera**: el Defensivo le gana al Ofensivo, el Equilibrado al Defensivo y el Ofensivo al Equilibrado. El que gana la pulseada suma unos 4-5 puntos de porcentaje de victoria en Normal (el Estratega, un 30 % más).
- Dos defensivos dan partidos cerrados (~1,5 goles); dos ofensivos, partidos abiertos (~3,4 goles).
- Todo esto pesa con Normal, Mucho y Demasiado (más con los dos últimos). En Poco y en 100 % aleatorio el estilo se elige y se muestra, pero no cambia nada: los resultados son los de siempre.
- En cada partido, **La pizarra** muestra el estilo y la filosofía de cada DT y quién ganó la pulseada. El perfil del DT muestra su filosofía, cuánto usa cada estilo y cómo le fue con cada uno.

## DTs vivos · Etapa 5: interinos y ex jugadores que pasan a DT
- **Interinos**: cuando echan a un DT (o renuncia), el equipo no queda sin técnico. Lo agarra un ídolo retirado del club (si hay, la mitad de las veces) o el ayudante de campo. Tiene **5 partidos de prueba**: si suma 1,5 puntos por partido o más, lo confirman por 1 o 2 temporadas (+60 de reputación); si no, vuelve a su puesto (el ayudante deja el mercado; el ex jugador queda como DT libre) y el club busca DT en el mercado. Mientras es interino no corre la regla de partidos sin ganar.
- **Ex jugadores DT**: al terminar cada liga, algunos de los que se retiraron esa temporada se vuelven DT (12 % de base, +25 % si es Líder, +20 % si fue ídolo, hasta +20 % por partidos jugados). Su reputación inicial sale de su carrera (partidos, títulos, si fue ídolo o líder), heredan los rasgos que tienen par de DT (Líder → Motivador, Leal, Mercenario, Ambicioso, Hijo del club, Calentón → Sanguíneo, Partido grande → Copero) y su filosofía se parece a cómo jugaban (delanteros → Juego bonito o Presión alta, volantes → Tiki-taka, defensores y arqueros → Cerrojo o Sacapuntos). Su perfil es de DT, con una pestaña extra **Como jugador**.
- **Mercado que no se vacía**: si hay más clubes sin DT (que ya tenían uno) que DT libres, llegan DT nuevos al mercado. Un club que nunca tuvo DT sigue sin DT.

## Perfil de DT rediseñado e historial de DT en los clubes
- **Trayectoria** del DT, con la misma estética que la carrera de los jugadores: **Palmarés** (copas por importancia y "DT de la temporada"), **Recorrido** por clubes (G-E-P, porcentaje de puntos, objetivos cumplidos, cómo terminó, vínculo con la hinchada, contrato) con cada temporada en orden (ganados, empatados y perdidos, y el objetivo de la directiva con ✓/✗ y el puesto final), **Cara a cara** con otros DT (barras de G-E-P, bestia negra y víctima) y **Biografía**.
- **Evolución**: tarjetas (reputación con su nivel y pico, partidos, porcentaje de puntos, ELO, títulos), gráfico interactivo **Partido a partido** con Reputación (en escalones, con las líneas de cada nivel), ELO y Puntos (promedio de 10 con cada resultado), fondo por club y 🏆 en los títulos; en el celular el gráfico es más alto. Además: forma reciente con el estilo de cada partido, rachas (victorias, invicto, arco en cero, sin ganar) y estilos (cuánto usó cada uno, cómo le fue y cómo le va cuando gana o pierde la pulseada táctica).
- **Clubes**: el Resumen muestra al DT actual (o interino) con reputación, filosofía y vínculo. En **Historia → Técnicos** está el historial de todos los DT del club, del más nuevo al más viejo: período, títulos, G-E-P, porcentaje de puntos, cómo terminó y cómo lo recuerda la hinchada (de 🗑️ Basura a 👑 Leyenda).

## Objetivos de copa para los DT
- En las ligas el objetivo del DT es un puesto ("Top 4"); en las **copas**, hasta qué ronda llegar: pasar la fase de grupos, llegar a cuartos, a semifinales, a la final o salir campeón (`src/core/coachGoals.js`). Cuanto más fuerte es el club comparado con el resto, más pide la directiva. Cuentan para la renovación y la reputación. Los "Top N" viejos de copas se ignoran.

## Campeonatos · Etapa 1: ordenar competiciones y amistosos
- **Ordenar competiciones** (Competiciones → Ordenar): importancia, agregadas recientemente, más antiguas primero (como antes), jugadas recientemente, nombre o **Mi orden**, con flechas ▲▼ en cada competición (usarlas pasa a "Mi orden"). Se guarda en el universo.
- **Amistosos** (al final de Competiciones): elegís local, visitante, si es en cancha neutral y qué pasa si empatan: puede terminar empatado, penales, prórroga, prórroga y penales, o gol de oro (y penales si nadie convierte). **No cuentan para nada**: no mueven ELO, estadísticas, hinchas, DT ni lesiones. Se guardan los últimos 60 con goles, expulsados, tiros al arco y DT, y se pueden borrar.

## Campeonatos · Etapa 2: copas que clasifican
- En las reglas de una eliminatoria, **Premio del campeón → El campeón clasifica a** (cualquier otra competición) y **Si el campeón ya estaba clasificado**: *Pasa al subcampeón* (entra el que perdió la final) o *Pasa al siguiente de la liga* (entra el siguiente de la tabla de la liga que clasifica a ese torneo; se prefiere la liga donde juega el campeón).
- Al armar la próxima edición del destino se suma el clasificado de la copa, y en "Origen de los clasificados" se ve si entró como campeón, subcampeón o por el cupo liberado. Si la edición del destino ya está en preparación, se actualiza sola cuando termina la copa.
- Una copa vieja no vuelve a dar el cupo: tiene que haber terminado después de que empezó la edición anterior del destino.

## Campeonatos · Etapa 3: recopas
- Se crean desde **Nueva copa** eligiendo el tipo **Recopa** (y se editan con "Editar recopa"). Se eligen las competiciones de origen, el formato y los partidos: **Final** entre dos campeones (partido único o ida y vuelta), **Triangular** (3 campeones, todos contra todos), **Mini liga** (3 a 20) o **Eliminatoria** (3 a 32, con pases directos si no son potencia de 2).
- Juegan los campeones de la última edición terminada de cada competición (también los títulos de Apertura y Clausura). Si un club ganó varias, juega una vez y su lugar lo ocupa el **subcampeón del torneo más importante que ganó** (si ya está adentro, el del siguiente). El formulario muestra quiénes jugarían si se armara hoy.
- La próxima edición se arma sola con esos clubes y "Origen de los clasificados" dice por qué entró cada uno. Por dentro es una liga o una eliminatoria común (`src/core/recopa.js`, `comp.recopa`).

## Años del universo
- Cada competición sigue numerando sus ediciones ("Temporada 1, 2…"), pero cada edición tiene además un **año del universo** (`season.year`, `src/core/years.js`). Se calcula solo al crearla: nunca antes que la edición anterior + 1; si hay ediciones sin terminar, el año de ellas; si no, el siguiente al último. Así, si llevás 6 años y creás una copa nueva, su Temporada 1 es del **Año 7**.
- Se puede cambiar tocando el chip **📅 Año N** en la página de la temporada (también en temporadas terminadas).
- El historial de los clubes ("Temporada por temporada", vitrina, gráfico), la trayectoria de jugadores y DT y el conteo de años de los DT usan el año: antes se agrupaba por el nombre "Temporada N" y se mezclaban competiciones distintas.
- Universos anteriores: los años se calculan al abrirlos, en el orden en que se crearon las ediciones.

## Poderes de dios · Etapa 1: clubes
- Botón **✨ Poderes** en el perfil de cada club (se apaga en Configuración → Clubes → Poderes de dios). Gratis, directos y secretos: las noticias cuentan una causa terrenal y la verdad solo queda en **Eventos → ✨ Poderes**.
- 💸 Lluvia de dólares (monto a elección) · 🤝 Mecenas (duplica sponsors 1 a 3 temporadas) · 📉 Endeudar (monto y causa a elección; nueva categoría "Deudas y juicios"; con deuda grande queda inhibido) · 🎉 Fiesta popular · 😡 Escándalo (cae el presidente) · 🧾 Inspección de la AFA (multa y/o quita de puntos en la liga en curso) · 🔥 Incendio en la tribuna (parte de la cancha clausurada unos partidos) · 🏗️ Ampliar el estadio gratis.
- Los poderes que tocan plata necesitan la economía activada; los de estadio y presidente, la vida de los clubes.

## Poderes de dios · Etapa 2: jugadores y DT
- Botón **✨ Poderes** también en el perfil de jugadores y DT (activos).
- Jugadores: 🙏 Bendecir (por N partidos juega mucho mejor, casi no se lesiona, ánimo arriba) · 🧿 Maldecir (rinde muy poco, cuenta como mufa y se lesiona 4 veces más) · ⚡ Rayo (lesión ya, gravedad a elección) · ✨ Milagro (cura una lesión o le saca años) · 💬 Susurro (feliz, bajoneado, que pida irse o que se quede y no pida irse por un buen tiempo) · 💰 Deuda personal (monto a elección; quiere irse buscando un contrato mejor y la paga al cambiar de club).
- DT: 🔒 Contrato blindado (no lo pueden echar por N partidos) · 🪓 Silla caliente (la directiva le exige salir campeón en todo, lo echa con 2 partidos sin ganar y cada resultado mueve a la hinchada el triple). No se puede regalar reputación.
- La quita de puntos de la AFA ahora se ve en la tabla: "(−6)" al lado de los puntos.

