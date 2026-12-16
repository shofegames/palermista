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
