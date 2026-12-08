# Rasgos desbloqueables: rascas y cuadrilla

Estado: construido el 08/12/2026. Código en `src/core/traitDeck.js` y `src/ui/traitDeckParts.js`. Pruebas en `tests/traitDeck.test.js`.

## Cambio de regla (08/12/2026)

Antes estaba decidido que **"Rasgos de nacimiento: no se editan"**. Eso cambia: ahora se pueden **regalar** rasgos desde Poderes.

- Los rasgos de nacimiento siguen sin poder sacarse ni cambiarse.
- Encima de ellos, cada persona puede tener hasta **2 rasgos regalados**. Se agregan y se sacan gratis.

Este documento reemplaza la regla vieja. Los archivos `diseno-jugadores-vivos.md` y `hoja-de-ruta.md` no estaban en el repo cuando se hizo el cambio. Cuando vuelvan, hay que pasarles esta nota.

## Desbloqueo: rascar

- Todos los rasgos arrancan **bloqueados**. Hay 14 de jugador y 10 de DT. Los que comparten clave (Leal, Ambicioso, Mercenario, Hijo del club) son una sola figurita, así que el álbum tiene 20.
- En el perfil de un jugador o un DT aparece una tarjeta tapada por cada rasgo **de nacimiento** suyo que todavía no está en tu cuadrilla.
- La tarjeta se raspa arrastrando el dedo o el mouse. También se destapa con un toque o con el teclado.
- Al destaparla, el rasgo entra a la cuadrilla y queda anotado en quién lo encontraste.
- Un rasgo regalado no genera tarjeta, porque ya estaba desbloqueado.
- Con los poderes desactivados en Configuración no aparecen tarjetas ni se puede regalar.

## Cuadrilla (álbum)

- Está en **Eventos → ✨ Poderes → Rasgos**: los desbloqueados se ven a color y los bloqueados como «❔ Sin descubrir».
- Al tocar un rasgo desbloqueado se abre un buscador de personas para regalárselo a alguien.
- También se puede hacer desde el perfil de la persona: ✨ Poderes → 🎁 Rasgos, para regalar uno de la cuadrilla o sacar uno regalado.

## Espacio por persona

- Rasgos de nacimiento: 2 o 3 en jugadores y 1 o 2 en DT. Quedan fijos.
- Regalados: hasta **2** (`GIFT_SLOTS`). Para poner un tercero hay que sacar uno antes.
- No se puede regalar un rasgo que choque con uno que la persona ya tiene. Se usan las mismas parejas que al nacer: Leal y Mercenario, Pecho frío y Partido grande, etc.
- Los rasgos de jugador van a jugadores y los de DT van a DT. Un jugador que además es DT usa los de jugador, igual que su perfil.

## Costo

Ninguno. Rascar, regalar y sacar son gratis, y el único límite es el espacio. Cada regalo y cada vez que se saca un rasgo queda en el historial secreto de Poderes.

## Cómo se ve

- Chip del perfil: los regalados llevan borde dorado y ✨ al lado del nombre.
- Panel "Personalidad": los regalados llevan la etiqueta «✨ regalado». Abajo dice: «Los rasgos de nacimiento no cambian. Los marcados con ✨ se los regalaste vos desde Poderes.»
- Tarjeta tapada: «🎟️ Rasgo escondido · Raspá para descubrirlo».
- Al destapar: «¡Encontraste Calentón 🌶️! Ya está en tu cuadrilla.»

## Azar y simulación

- Rascar no cambia a nadie: solo escribe en `state.meta.traitDeck`.
- Un rasgo regalado entra a `life.traits` (o `coachLife.traits`) y hace exactamente lo mismo que uno de nacimiento, con los mismos topes de `formFactor`, tarjetas, lesiones y ánimo.
- No hay tiradas nuevas: nada de este módulo usa azar.
- El modo clásico no se toca.

## Rasgos raros (unificado con la hoja de ruta)

La idea de "rasgos raros y combinaciones secretas con álbum" usa **este mismo sistema**: el álbum es la cuadrilla.

- Un rasgo raro es una entrada más del catálogo (`traitCatalog()`), con una marca `rare: true`.
- Se desbloquea igual, rascándolo en alguien que lo tenga.
- Las combinaciones secretas, cuando existan, se pueden mostrar como páginas especiales del mismo álbum.
- No hay que armar un segundo sistema.

## Datos y compatibilidad

- `state.meta.traitDeck = { unlocked: { [clave]: { seq, personId, n } }, count }`.
- `life.gifted` / `coachLife.gifted`: lista de claves regaladas, que también están dentro de `traits`.
- Todo viaja con el universo: guardar, exportar e importar. Las personas se guardan con su `life`.
- Un universo viejo no tiene `traitDeck`: arranca con la cuadrilla vacía y todo bloqueado.

## Ayudin y super ayudin

Se mudaron de la ficha del club al modal ✨ Poderes del club, en el bloque "Ayudas". La lógica (`core/ayudin.js` y `updateTeam`) no cambió.

- El botón ✨ Poderes del club aparece aunque los poderes estén desactivados. En ese caso solo muestra las Ayudas.
- La página Poderes lista los clubes con ayudin activo.
- En la ficha del club no quedó nada.
