# Progreso

## Fase 1 — Datos reales del mapa ✅

**Qué hice**
- `npm run osm -- <zona> --calles "A,B,C,D"`: busca las calles en OpenStreetMap, calcula las esquinas donde se cruzan (en el orden que las pasás, alrededor de la zona) y guarda la zona en `zones/<zona>.json`. Después baja todo lo de la zona:
  - De **OpenStreetMap** (Overpass, con reintentos y 4 servidores espejo): calles, sentidos, carriles, estacionamiento, semáforos, sendas, paradas, bocas de subte, recorridos de colectivo, árboles, locales y mobiliario. Se guarda en `data/osm/<zona>.json`.
  - Del **catastro del GCBA** (API pública EPOK/USIG): la forma exacta de cada parcela, su dirección y su cantidad de pisos. Se guarda en `data/catastro/<zona>.json`.
- `npm run world`: une todas las zonas y genera `public/world/` (índice, 26 tiles de 200 m y la red de calles). El juego carga solo eso, así que **no necesita internet**.
- Coordenadas: origen fijo global en lat −34.58, lon −58.42 y proyección a metros (`src/shared/geo.ts`). Los tiles se indexan por esas coordenadas, así que una zona nueva encaja sola con las anteriores.
- Resultado actual: 27 manzanas (7 del núcleo más el anillo de contexto), 738 edificios con planta real, 39 cruces con semáforo, 160 sendas, 457 locales y 70 árboles cargados en OSM.

**Decisiones por diferencias con la realidad**
- **OSM casi no tiene edificios en Palermo** (8 en las 7 manzanas), así que los edificios salen del **catastro de la Ciudad**: la planta es la parcela y la altura sale de los pisos (planta baja de 4 m más 2,9 m por piso).
  - Si la superficie cubierta indica que el edificio no ocupa todo el lote, se recorta desde el fondo para dejar patio o contrafrente (223 casos).
  - Los pisos del catastro vienen de AGIP 2008. Si OSM tiene un dato de pisos distinto, uso el de OSM, que suele ser más nuevo (18 casos).
- **Ancho de las calles**: se mide la distancia real entre las líneas de edificación de los dos lados y la calzada se centra en ese espacio (47 tramos medidos). Donde no se puede medir (frente a plazas), se calcula con carriles × 3 m (3,2 m en avenidas) más 2,3 m por carril de estacionamiento.
- **Estacionamiento**: si OSM no lo dice, se aplica la regla porteña: en calles de una mano se estaciona a la izquierda y en avenidas no.
- **Zona**: la que confirmaste tiene en realidad **7 manzanas**, porque Jorge Luis Borges y Virasoro también la cortan.
- **Segunda zona**: sumé una zona chica en **Santa Fe, Scalabrini Ortiz, Güemes y Malabia** para tener la estación Scalabrini Ortiz de la línea D. Así el subte va a poder ir de Plaza Italia a otra estación. De paso prueba que el mapa se agranda sumando zonas.

**Cómo lo pruebo**
```
npm install
npm run world                      # regenera public/world desde los datos guardados
npx tsx tools/preview-svg.ts       # dibuja tools/out/mapa.svg: abrilo en el navegador para ver el plano
```
Para bajar de nuevo los datos: `npm run osm -- --todas` y después `npm run world`.

**Pendiente**
- Los árboles de OSM son pocos (70). En la Fase 7 se completan las alineaciones de árboles de vereda.

## Fase 2 — Mapa base ✅

**Qué hice**
- Render con Three.js. Cada tile se arma en pocas mallas fusionadas, una por material: unas 150 llamadas de dibujo y 20 mil triángulos con todo el mapa cargado. En esta máquina cada cuadro tarda menos de 1 ms de GPU.
- **Calles** con su ancho real (el medido en la Fase 1) y asfalto con textura gastada.
- **Demarcación**: línea doble amarilla en doble mano, líneas cortadas entre carriles y línea de detención en los cruces con semáforo.
- **Veredas** elevadas 15 cm, con baldosa gris de 9 panes y **cordón** de hormigón. Las esquinas del cordón son redondeadas (radio 4,5 m).
- **Sendas peatonales** tipo cebra en cada esquina, ubicadas fuera de la caja del cruce según el ancho de las calles que se cruzan.
- **Edificios** con la planta exacta del catastro (las **ochavas** vienen en la parcela) y su altura real:
  - Lados que dan a la calle: planta baja con locales (vidriera, cortina metálica o puerta de edificio) y pisos con ventanas, persianas y balcones.
  - Lados que no dan a la calle: **medianeras** ciegas, como en Buenos Aires.
- Parques y plazas en verde (Plaza Italia, Jardín Botánico).
- **Cámara libre**: hacé click para mirar con el mouse. WASD para moverte, Q/E para bajar y subir, Shift para ir rápido y la rueda para cambiar la velocidad.
- **Carga por tiles**: se cargan los tiles a menos de 520 m de la cámara y se descargan los que quedan a más de 760 m.
- HUD con fps, tiles cargados y el nombre de la calle más cercana.

**Decisiones**
- Las fachadas todavía son genéricas: 4 variantes de módulo de ventana teñidas con colores habituales de Palermo. En la Fase 7 cada edificio pasa a tener su fachada propia.
- El lado de un edificio cuenta como frente si está paralelo a la calle, mira hacia ella y está a menos de 17 m del eje.

**Cómo lo pruebo**
```
npm install
npm run dev        # abrí http://localhost:5173
```
Para ver una vista fija: `http://localhost:5173/?cam=x,y,z,yaw,pitch`. Por ejemplo, `?cam=-60,520,380,0,-1.5707` es la vista desde arriba para comparar con la captura, y `?cam=-92,9,390,0.85,-0.38` es la esquina de Güemes y Gurruchaga.

## Fase 3 — Jugador ✅

**Qué hice**
- **Física con Rapier** (`src/physics/physics.ts`), con un paso fijo de 60 Hz e interpolación al dibujar. Cuando se carga un tile se crean sus colisionadores:
  - Edificios: malla de paredes y techo.
  - Veredas: losas de 15 cm.
  - Cordones: una pared invisible de 70 cm que solo frena a los autos. El peatón la sube como un escalón.
  - Un borde alrededor de la zona para no caerse del mapa.
- **Personaje** (`src/actors/human.ts`, `src/player/player.ts`): humanoide hecho de piezas, con caminata animada.
  - Usa el controlador de personaje de Rapier: sube escalones (cordón), se pega al piso y se desliza contra las paredes.
  - WASD para caminar (2 m/s), Shift para correr (6,2 m/s), Espacio para saltar.
- **Cámara en tercera persona** (`src/player/camera.ts`): se orbita con el mouse y la rueda hace zoom. Si hay una pared entre la cámara y el jugador, la cámara se acerca para no quedar adentro del edificio. Manejando, vuelve sola detrás del auto.
- **Autos** (`src/vehicles/carModel.ts`): modelos hechos por código (sedán, hatchback, SUV, utilitario y **taxi porteño**, negro con techo amarillo y cartel). Se van a reutilizar en el tránsito de la Fase 4.
- **Manejo** (`src/vehicles/drivable.ts`): vehículo de Rapier con suspensión por rayos, tracción trasera y dirección delantera.
  - W acelera, S frena o da marcha atrás, A/D dobla, Espacio es el freno de mano.
  - Velocidad máxima de unos 90 km/h.
- **Subir y bajar del auto**: F sube al auto más cercano (a menos de 3,6 m). F de nuevo baja por la puerta del conductor (izquierda). Si está tapada baja por la derecha, y si no, por atrás.
- Hay 4 autos manejables estacionados en los carriles de estacionamiento reales cerca del punto de inicio, mirando en el sentido del tránsito.
- **Minimapa** (`src/ui/minimap.ts`): circular, gira con la cámara. Muestra calles con su ancho real, manzanas, edificios, plazas, los nombres de las calles (siempre derechos), el norte y la flecha del jugador.
- HUD con la calle actual, los km/h al manejar y el aviso "F subir al auto". F9 cambia a la cámara libre de la Fase 2.

**Decisiones**
- Los autos no pueden volcar: su rotación está bloqueada en los ejes horizontales. La zona es plana y así un choque a 70 km/h contra un cordón nunca deja un auto dado vuelta y trabado. La suspensión igual se ve en las ruedas.
- Los autos no se suben a la vereda: el cordón es una pared para ellos. En la realidad se puede, pero así los autos no invaden la vereda de los peatones.
- El build pesa 5 MB porque Rapier incluye su WebAssembly dentro del JS. Comprimido con gzip baja a unos 2 MB.

**Cómo lo probé** (automático, con el juego avanzando cuadro a cuadro)
- **A pie**: 41 recorridos corriendo desde puntos al azar de toda la zona, con cambios de dirección. Ninguno entró a un edificio ni se cayó del mapa.
- **En auto**: 35 recorridos desde calles al azar, arrancando torcidos a propósito y volanteando, con picos de 70–90 km/h. Ninguno quedó sobre la vereda ni dentro de un edificio, y ninguno se inclinó más de 10°.
- **Auto contra auto**: el auto del jugador empuja al estacionado y los dos nunca se superponen.
- **Rendimiento**: 0,2 ms de lógica por cuadro y 2,2 ms en total contando el render. Unas 175 llamadas de dibujo.
- Consola sin errores. `npm run build` OK.

**Cómo lo pruebo yo**
```
npm run dev        # http://localhost:5173  (con ?debug muestra fps, draw calls y posición)
```
Hacé click en la pantalla para mirar con el mouse. Caminá hasta un auto estacionado y apretá F.
