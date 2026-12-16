# Palermista — Plan y arquitectura

Juego 3D de mundo abierto que corre en el navegador, ambientado en una parte real de Palermo (CABA).
No usa nada de ningún otro juego: todos los modelos, texturas y sonidos se generan por código o salen de datos abiertos.

## Zona inicial

Las 4 manzanas entre **Av. Santa Fe, Armenia, Charcas y Thames**, cortadas por Güemes (a lo largo) y Gurruchaga (a lo ancho).
Alrededor se carga un **anillo de contexto** con las manzanas de enfrente, para que cada calle tenga edificios de los dos lados.
También se carga una segunda zona chica en **Santa Fe y Scalabrini Ortiz**, donde está la otra estación de subte.

## Stack

| Parte | Elección | Por qué |
|---|---|---|
| Render | Three.js (WebGL2) | Estándar, liviano, instancing nativo |
| Lenguaje y build | TypeScript + Vite | Recarga rápida y tipos compartidos entre juego y herramientas |
| Física | Rapier (`@dimforge/rapier3d-compat`) | WASM rápido, controlador de personaje y vehículo con rayos |
| Datos del mapa | OpenStreetMap vía Overpass API | Datos abiertos (ODbL) con calles, sentidos, edificios, semáforos y paradas |
| Scripts de datos | Node + `tsx` | Usan el mismo código de geometría que el juego |
| Sonido | WebAudio sintetizado | Sin archivos de audio con licencia dudosa |

## Coordenadas y chunks

- **Origen fijo global**: lat −34.5800, lon −58.4200 (cerca de Plaza Italia). Nunca cambia, así todas las zonas que se sumen encajan.
- Proyección local equirectangular a metros: `este = Δlon·cos(lat0)·R`, `norte = Δlat·R`. El error es de milímetros en pocos km.
- En Three.js: `x = este`, `y = altura`, `z = −norte`.
- El mundo se parte en **tiles de 200 × 200 m** (`tx = floor(este/200)`, `tz = floor(−norte/200)`). Cada tile es un JSON con lo que tiene adentro (edificios, veredas, calles, árboles, mobiliario).
- `public/world/index.json` lista los tiles con sus límites. El juego carga los tiles cercanos al jugador y descarga los lejanos.
- La red de calles, carriles, veredas y transporte va en `network.json`, que es chico. Al agrandar mucho el mapa se puede partir también.

## Pipeline de datos (Fase 1)

```
zones/<zona>.json          definición de la zona (calles que la delimitan o polígono lat/lon)
   │  npm run osm -- <zona>          (descarga de Overpass con reintentos y servidores espejo)
   ▼
data/osm/<zona>.json        OSM crudo, guardado en el repo → el juego no necesita internet
   │  npm run world                   (procesa TODAS las zonas juntas)
   ▼
public/world/index.json, tiles/*.json, network.json
```

Procesamiento en `npm run world`:
1. Proyectar todo a metros.
2. Armar el grafo de calles vehiculares, cortado en cada cruce.
3. Encontrar las **manzanas** como caras del grafo plano y achicarlas según el ancho de calzada de cada calle → cordón. Las esquinas del cordón se redondean.
4. Ancho de calzada: tag `width`, si no `lanes` × ancho de carril + carril de estacionamiento, con tope según la distancia real entre líneas de edificación.
5. Edificios: planta real, altura por `height` o `building:levels` × 3 m. Si no hay dato, se estima según el tipo y se anota.
6. Semáforos, sendas peatonales, paradas, bocas de subte, árboles, locales y direcciones.
7. Red de tránsito: carriles por sentido real (`oneway`), conexiones en cada cruce y líneas de detención.
8. Red peatonal: recorrido por cada vereda más las sendas de las esquinas.
9. Repartir todo en tiles.

## Módulos del juego (`src/`)

```
shared/    geo (proyección), tipos del mundo, utilidades de geometría (también las usan los scripts)
core/      loop, input, assets procedurales (texturas en canvas), ajustes
world/     carga de tiles, mallas de calles, veredas, cordones, edificios, LOD, mobiliario
physics/   mundo Rapier, colliders por tile
player/    personaje en 3ª persona, cámara, entrar y salir de vehículos
vehicles/  modelo de auto, vehículo manejable (raycast vehicle), modelos instanciados
traffic/   semáforos, simulación de autos (seguimiento de carril, IDM, cruces), estacionados, taxis
peds/      peatones instanciados, navegación por veredas, cruces, evitar choques, entrar a locales
transit/   colectivos (líneas reales) y subte (línea D)
interiors/ locales por dentro
ui/        minimapa, HUD, menú de inicio y pausa
audio/     sonido de ciudad sintetizado
```

Rendimiento en una notebook común:
- Edificios y veredas fusionados en una malla por tile y material.
- Autos, peatones, árboles, postes y carteles con `InstancedMesh`.
- LOD: detalle de fachada y mobiliario solo cerca, y simulación de agentes solo en un radio alrededor del jugador.
- Sombras con una sola luz direccional que sigue al jugador.
- Presupuesto: 60 fps en una notebook con gráficos integrados, a 1080p o menos.

## Cómo se prueba cada fase

- `npm run typecheck` y `npm run build`: compila sin errores.
- `npm run dev` en el navegador: sin errores en consola, capturas de pantalla y medición de FPS.
- Pruebas de simulación sin gráficos (`npm run test:sim`): tránsito y peatones corriendo varios minutos para detectar choques, autos trabados o gente en la calle.

## Fases

1. **Datos reales**: scripts `osm` y `world` y datos guardados. *Listo*: un comando regenera cualquier zona nueva.
2. **Mapa base**: calles con ancho real, cordón, veredas, sendas, ochavas, edificios y cámara libre. *Listo*: se reconoce contra la captura.
3. **Jugador**: caminar, correr, saltar, auto, choques y minimapa con nombres. *Listo*: se recorre todo sin traspasar nada.
4. **Semáforos y tránsito**: semáforos como en CABA, autos por el sentido real, estacionados y taxis. *Listo*: varios minutos sin choques ni trabas.
5. **Peatones**: por la vereda, cruzan en la senda con su luz, se esquivan y entran a locales. *Listo*: veredas con vida, nadie en la calle.
6. **Colectivos y subte**: líneas reales con sus colores y paradas, y línea D con Plaza Italia y Scalabrini Ortiz. *Listo*: me tomo uno y bajo en otra parada.
7. **Fachadas**: colores, materiales, balcones, locales, mobiliario porteño y `FACHADAS_PENDIENTES.md`. *Listo*: las cuadras se parecen.
8. **Interiores**: kiosco, pizzería y café reales de la zona. *Listo*: entro y salgo sin trabarme.
9. **Pulido**: día y noche, sonido, menú y rendimiento. *Listo*: todo junto, fluido y sin errores.

## Atribución

Datos del mapa © colaboradores de OpenStreetMap, licencia ODbL. Se muestra en el menú del juego.
