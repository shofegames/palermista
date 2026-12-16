/**
 * Descarga del catastro de la Ciudad (API pública EPOK/USIG del GCBA) las parcelas de cada manzana de la zona:
 * forma exacta del lote, dirección y cantidad de pisos. OSM casi no tiene edificios dibujados en Palermo,
 * así que esta es la fuente de la planta y la altura de los edificios.
 *
 * Uso: npm run catastro -- <zona>     (también lo llama npm run osm automáticamente)
 * Guarda en data/catastro/<zona>.json y retoma lo que ya bajó si se corta.
 */
import fs from 'node:fs';
import path from 'node:path';
import { unproject, type V2 } from '../src/shared/geo';
import { centroid, pointInPolygon } from '../src/shared/geom';
import { loadOsm, ROOT } from './lib/osm';
import { buildRoadGraph, findFaces } from './lib/roadgraph';
import { faceInZones } from './lib/zone';

const API = 'https://epok.buenosaires.gob.ar/catastro';

export interface Parcela {
  smp: string;
  info: Record<string, unknown> & {
    direccion?: string;
    pisos_sobre_rasante?: string;
    pisos_bajo_rasante?: string;
    superficie_total?: string;
    superficie_cubierta?: string;
    frente?: string;
    fondo?: string;
    smp_siguiente?: string;
    manzana?: string;
    seccion?: string;
    puertas?: { calle: string; altura: number }[];
  };
  /** Anillos en [lon, lat] tal como vienen del GeoJSON. */
  geom: number[][][][];
}

export interface CatastroFile {
  fuente: string;
  licencia: string;
  descargado: string;
  manzanas: Record<string, string[]>;
  parcelas: Record<string, Parcela>;
}

async function getJson(url: string): Promise<any> {
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (palermista map builder)' }, signal: AbortSignal.timeout(30_000) });
      const t = await res.text();
      return t.trim() ? JSON.parse(t) : {};
    } catch (e) {
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      if (i === 3) throw e;
    }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchCatastro(zoneId: string) {
  const d = loadOsm([zoneId]);
  const zone = d.zones[0];
  const g = buildRoadGraph(d);
  const faces = findFaces(g).filter((f) => faceInZones(f.poly, [zone]));
  console.log(`Catastro para "${zoneId}": ${faces.length} manzanas a consultar`);
  const file = path.join(ROOT, 'data', 'catastro', `${zoneId}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db: CatastroFile = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : { fuente: 'GCBA — API EPOK/USIG catastro', licencia: 'Datos abiertos GCBA (CC BY 2.5 AR)', descargado: '', manzanas: {}, parcelas: {} };
  const save = () => fs.writeFileSync(file, JSON.stringify(db));

  for (const [fi, f] of faces.entries()) {
    // Semillas: el centro y puntos hacia cada esquina, por si el centro cae en un pulmón de manzana sin parcela.
    const c = centroid(f.poly);
    const seeds: V2[] = [c, ...f.poly.filter((_, i) => i % Math.max(1, Math.floor(f.poly.length / 6)) === 0).map((p) => [c[0] + (p[0] - c[0]) * 0.6, c[1] + (p[1] - c[1]) * 0.6] as V2)];
    let start: any = null;
    for (const s of seeds) {
      if (!pointInPolygon(s, f.poly)) continue;
      const { lat, lon } = unproject(s[0], s[1]);
      const r = await getJson(`${API}/parcela/?lng=${lon.toFixed(7)}&lat=${lat.toFixed(7)}`);
      if (r?.smp) { start = r; break; }
    }
    if (!start) { console.log(`  manzana ${fi + 1}: sin parcelas (plaza o parque)`); continue; }
    const mzKey = `${start.seccion}-${start.manzana}`;
    if (db.manzanas[mzKey]?.length) { console.log(`  manzana ${fi + 1} (${mzKey}): ya estaba (${db.manzanas[mzKey].length} parcelas)`); continue; }
    const list: string[] = [];
    let cur = start;
    let guard = 0;
    while (cur?.smp && !list.includes(cur.smp) && guard++ < 400) {
      if (`${cur.seccion}-${cur.manzana}` !== mzKey) break;
      list.push(cur.smp);
      if (!db.parcelas[cur.smp]) {
        const geo = await getJson(`${API}/geometria/?smp=${encodeURIComponent(cur.smp)}`);
        const geom = (geo?.features ?? []).map((ft: any) => (ft.geometry.type === 'Polygon' ? [ft.geometry.coordinates] : ft.geometry.coordinates)).flat();
        db.parcelas[cur.smp] = { smp: cur.smp, info: cur, geom };
        await sleep(60);
      }
      const next = cur.smp_siguiente;
      if (!next || next === start.smp) break;
      cur = await getJson(`${API}/parcela/?smp=${encodeURIComponent(next)}`);
      await sleep(60);
    }
    db.manzanas[mzKey] = list;
    console.log(`  manzana ${fi + 1} (${mzKey}): ${list.length} parcelas`);
    save();
  }
  db.descargado = new Date().toISOString();
  save();
  console.log(`Guardado ${path.relative(ROOT, file)}: ${Object.keys(db.parcelas).length} parcelas`);
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('catastro-fetch.ts')) {
  const id = process.argv[2];
  if (!id) { console.log('Uso: npm run catastro -- <zona>'); process.exit(1); }
  fetchCatastro(id).catch((e) => { console.error('ERROR:', e.message ?? e); process.exit(1); });
}
