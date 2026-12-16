/**
 * Descarga de OpenStreetMap todo lo necesario para una zona y lo guarda en data/osm/<zona>.json.
 *
 * Uso:
 *   npm run osm -- <zona>                                   (zona ya definida en zones/<zona>.json)
 *   npm run osm -- <zona> --calles "Santa Fe,Armenia,Charcas,Thames"
 *        crea la zona con las calles que la delimitan, en orden alrededor (cada calle cruza a la siguiente)
 *   npm run osm -- <zona> --bbox "sur,oeste,norte,este"
 *   npm run osm -- --todas                                  (vuelve a bajar todas las zonas)
 *   Agregá --sin-catastro para no consultar el catastro del GCBA (solo sirve dentro de CABA).
 *
 * Después: npm run world
 */
import fs from 'node:fs';
import path from 'node:path';
import { overpass, type OsmElement } from './overpass';
import { fetchCatastro } from './catastro-fetch';

export interface ZoneDef {
  id: string;
  nombre: string;
  calles?: string[];
  /** Polígono de la zona en [lat, lon], antihorario o horario. */
  poligono: [number, number][];
  /** Metros alrededor del polígono cuyas manzanas también se cargan (para ver la vereda de enfrente). */
  anillo: number;
  /** Margen extra de descarga en metros, para cerrar las manzanas del borde. */
  margenDescarga: number;
  descargado?: string;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const ZONES = path.join(ROOT, 'zones');
const RAW = path.join(ROOT, 'data', 'osm');
/** Caja donde se buscan las calles por nombre (Palermo y alrededores). */
const SEARCH_BBOX = '-34.605,-58.450,-34.555,-58.390';

function normName(s: string): string {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^(avenida|av\.?|calle|pasaje|pje\.?)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function nameMatches(osmName: string, wanted: string): boolean {
  const a = normName(osmName), b = normName(wanted);
  return a === b || a.endsWith(' ' + b);
}

async function zoneFromStreets(id: string, calles: string[]): Promise<ZoneDef> {
  if (calles.length < 3) throw new Error('Hacen falta al menos 3 calles, en orden alrededor de la zona.');
  console.log(`Buscando las calles: ${calles.join(', ')}`);
  const res = await overpass(
    `[out:json][timeout:120];way(${SEARCH_BBOX})["highway"]["name"];out body;>;out skel qt;`,
    'calles con nombre',
  );
  const nodes = new Map<number, OsmElement>();
  for (const e of res.elements) if (e.type === 'node') nodes.set(e.id, e);
  const waysOf = (street: string) => res.elements.filter((e) => e.type === 'way' && e.tags?.name && nameMatches(e.tags.name, street));
  const corners: [number, number][] = [];
  for (let i = 0; i < calles.length; i++) {
    const A = waysOf(calles[i]), B = waysOf(calles[(i + 1) % calles.length]);
    if (!A.length) throw new Error(`No encontré la calle "${calles[i]}"`);
    if (!B.length) throw new Error(`No encontré la calle "${calles[(i + 1) % calles.length]}"`);
    const setA = new Set(A.flatMap((w) => w.nodes!));
    const shared = [...new Set(B.flatMap((w) => w.nodes!))].filter((n) => setA.has(n));
    if (!shared.length) throw new Error(`"${calles[i]}" y "${calles[(i + 1) % calles.length]}" no se cruzan`);
    const pts = shared.map((n) => nodes.get(n)!);
    const lat = pts.reduce((s, p) => s + p.lat!, 0) / pts.length;
    const lon = pts.reduce((s, p) => s + p.lon!, 0) / pts.length;
    console.log(`  esquina ${calles[i]} y ${calles[(i + 1) % calles.length]}: ${lat.toFixed(6)}, ${lon.toFixed(6)}`);
    corners.push([+lat.toFixed(7), +lon.toFixed(7)]);
  }
  return {
    id,
    nombre: calles.join(', '),
    calles,
    poligono: corners,
    anillo: 110,
    margenDescarga: 220,
  };
}

function bboxWithMargin(poly: [number, number][], marginM: number): [number, number, number, number] {
  const lats = poly.map((p) => p[0]), lons = poly.map((p) => p[1]);
  const dLat = marginM / 111_000;
  const dLon = marginM / (111_000 * Math.cos((lats[0] * Math.PI) / 180));
  return [Math.min(...lats) - dLat, Math.min(...lons) - dLon, Math.max(...lats) + dLat, Math.max(...lons) + dLon];
}

function dataQuery(b: [number, number, number, number]): string {
  const bb = b.map((x) => x.toFixed(6)).join(',');
  return `[out:json][timeout:180][bbox:${bb}];
(
  way["highway"];
  way["building"];
  way["building:part"];
  relation["building"];
  relation["type"="multipolygon"]["building"];
  way["leisure"]; way["landuse"]; way["natural"]; way["amenity"]; way["barrier"]; way["railway"];
  way["man_made"]; way["area:highway"]; way["footway"];
  node["highway"];
  node["railway"];
  node["public_transport"];
  node["natural"="tree"];
  node["shop"]; node["amenity"]; node["leisure"]; node["tourism"]; node["office"]; node["craft"];
  node["entrance"];
  node["addr:housenumber"];
  node["barrier"];
  node["man_made"];
);
out body;
>;
out skel qt;
way["highway"]->.h;
(rel(bw.h)["route"~"^(bus|trolleybus|subway)$"]; rel["route"="subway"];);
out body;
`;
}

async function fetchZone(zone: ZoneDef) {
  const b = bboxWithMargin(zone.poligono, zone.anillo + zone.margenDescarga);
  console.log(`Descargando zona "${zone.id}" (caja ${b.map((x) => x.toFixed(5)).join(', ')})`);
  const json = await overpass(dataQuery(b), 'datos de la zona');
  // Dedupe (out body + > puede repetir nodos).
  const seen = new Set<string>();
  const elements = json.elements.filter((e) => {
    const k = e.type[0] + e.id;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const out = {
    zona: zone.id,
    fuente: 'OpenStreetMap vía Overpass API',
    licencia: 'ODbL — © colaboradores de OpenStreetMap',
    descargado: new Date().toISOString(),
    bbox: b,
    elements,
  };
  fs.mkdirSync(RAW, { recursive: true });
  const file = path.join(RAW, `${zone.id}.json`);
  fs.writeFileSync(file, JSON.stringify(out));
  const counts: Record<string, number> = {};
  for (const e of elements) counts[e.type] = (counts[e.type] ?? 0) + 1;
  console.log(`Guardado ${path.relative(ROOT, file)} (${(fs.statSync(file).size / 1e6).toFixed(2)} MB):`, counts);
  zone.descargado = out.descargado;
  fs.writeFileSync(path.join(ZONES, `${zone.id}.json`), JSON.stringify(zone, null, 2) + '\n');
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  fs.mkdirSync(ZONES, { recursive: true });
  if (args.includes('--todas')) {
    for (const f of fs.readdirSync(ZONES).filter((f) => f.endsWith('.json'))) {
      const z = JSON.parse(fs.readFileSync(path.join(ZONES, f), 'utf8'));
      await fetchZone(z);
      await fetchCatastro(z.id);
    }
    return;
  }
  const id = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1]?.startsWith('--') !== true);
  if (!id) {
    console.log('Uso: npm run osm -- <zona> [--calles "A,B,C,D"] [--bbox "sur,oeste,norte,este"] | --todas');
    process.exit(1);
  }
  const zoneFile = path.join(ZONES, `${id}.json`);
  let zone: ZoneDef;
  const calles = flag('--calles');
  const bbox = flag('--bbox');
  if (calles) {
    zone = await zoneFromStreets(id, calles.split(',').map((s) => s.trim()).filter(Boolean));
    const nombre = flag('--nombre');
    if (nombre) zone.nombre = nombre;
  } else if (bbox) {
    const [s, w, n, e] = bbox.split(',').map(Number);
    zone = { id, nombre: id, poligono: [[s, w], [s, e], [n, e], [n, w]], anillo: 0, margenDescarga: 150 };
  } else if (fs.existsSync(zoneFile)) {
    zone = JSON.parse(fs.readFileSync(zoneFile, 'utf8'));
  } else {
    throw new Error(`No existe ${zoneFile}. Pasá --calles o --bbox para crearla.`);
  }
  await fetchZone(zone);
  if (!args.includes('--sin-catastro')) await fetchCatastro(zone.id);
  console.log('Listo. Ahora corré: npm run world');
}

main().catch((e) => {
  console.error('ERROR:', e.message ?? e);
  process.exit(1);
});
