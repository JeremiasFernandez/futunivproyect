# Futuniv

**Simulador de universos de fútbol.** Creá clubes, fichá jugadores, elegí entrenadores y mirá cómo se escribe la historia de tu liga, sola, partido a partido.

Futuniv es un juego de simulación para navegador, sin servidor y sin conexión obligatoria. Todo corre en tu dispositivo, y cada universo es una partida distinta.

> Estado: **en desarrollo** (versión 0.1.0). Hay funciones que todavía se están puliendo.

## Qué podés hacer

- **Armar un universo** con tus amigos, con clubes propios o desde una plantilla.
- **Jugar ligas, copas y amistosos**, con tabla de posiciones, fixture y resultados.
- **Seguir la historia**: palmarés, estadísticas, partidos del año, trayectoria de cada club y de cada persona.
- **Manejar el mercado de pases** entre clubes.
- **Vivir las consecuencias**: la hinchada, la moral de los jugadores y la relación con el entrenador cambian según lo que pasa en la cancha.
- **Crear plantillas** para compartir universos armados.

## Cómo empezar

Necesitás [Node.js](https://nodejs.org/) para compilar el proyecto.

```bash
npm run build     # genera index.html a partir de src/
```

Después abrí `index.html` en tu navegador. Para probar, también podés ejecutar:

```bash
npm test          # corre las pruebas
```

## Estructura

- `src/core/`: reglas del juego (simulación, ELO, competencias, mercado, historia). No depende de la interfaz.
- `src/ui/`: pantallas y componentes.
- `src/storage/`: guardado local de los universos.
- `tests/`: pruebas del motor.
- `build.mjs`: junta todos los módulos en un solo `index.html`.

## Privacidad

Los universos se guardan en el navegador de tu dispositivo. No se envían a ningún servidor.

## Aviso

Futuniv es un juego independiente y no está afiliado a ninguna asociación, liga o club real. Los nombres de equipos, jugadores y entrenadores que aparecen en el juego son ficticios, salvo los que el usuario carga por su cuenta.

## Licencia

Copyright © 2026. Todos los derechos reservados. Ver el archivo `LICENSE`.
