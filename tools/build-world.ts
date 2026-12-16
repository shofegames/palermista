/**
 * Procesa el OSM crudo y el catastro de TODAS las zonas y genera el mundo del juego:
 *   public/world/index.json        lista de tiles, zonas y punto de aparición
 *   public/world/tiles/<tx>_<tz>.json   contenido de cada tile de 200 m
 *   public/world/network.json      red de calles (carriles, semáforos) para el tránsito y los peatones
 *
 * Uso: npm run world
 */
import fs from 'node:fs';
import path from 'node:path';
import { ORIGIN, project, TILE, tileKey, tileOf, type V2 } from '../src/shared/geo';
import * as G from '../src/shared/geom';
import { laneLayout } from '../src/shared/lanes';
import type {
  Area, Block, Building, Crosswalk, NetEdge, NetNode, Network, Poi, Prop, RoadMark, TileData, Tree, WorldIndex,
} from '../src/shared/types';
import type { CatastroFile } from './catastro-fetch';
import { loadOsm, ROOT, wayPoints, zonePolygon } from './lib/osm';
import { buildRoadGraph, findFaces, type GEdge } from './lib/roadgraph';
import { faceInCore, faceInZones } from './lib/zone';

const OUT = path.join(ROOT, 'public', 'world');
const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

// ---------------------------------------------------------------- carga
const d = loadOsm();
log(`OSM: ${d.nodes.size} nodos, ${d.ways.size} vías, ${d.relations.size} relaciones, zonas: ${d.zones.map((z) => z.id).join(', ')}`);
const g = buildRoadGraph(d);
const faces = findFaces(g);
const kept = faces.filter((f) => faceInZones(f.poly, d.zones));
log(`Calles: ${g.edges.length} tramos, ${faces.length} manzanas en total, ${kept.length} dentro de las zonas`);

const parcels: { smp: string; poly: V2[]; info: CatastroFile['parcelas'][string]['info'] }[] = [];
const catDir = path.join(ROOT, 'data', 'catastro');
const seenSmp = new Set<string>();
if (fs.existsSync(catDir)) {
  for (const f of fs.readdirSync(catDir).filter((f) => f.endsWith('.json'))) {
    const db: CatastroFile = JSON.parse(fs.readFileSync(path.join(catDir, f), 'utf8'));
    for (const p of Object.values(db.parcelas)) {
      if (seenSmp.has(p.smp) || !p.geom?.length) continue;
      seenSmp.add(p.smp);
      // El anillo exterior más grande de la multipolígono.
      let best: V2[] = [];
      for (const poly of p.geom) {
        const ring = (poly[0] ?? []).map(([lon, lat]) => project(lat, lon));
        if (Math.abs(G.signedArea(ring)) > Math.abs(G.signedArea(best))) best = ring;
      }
      if (best.length < 3) continue;
      if (G.dist(best[0], best[best.length - 1]) < 0.01) best.pop();
      best = G.cleanPolygon(best, 0.08);
      if (G.signedArea(best) < 0) best.reverse();
      if (best.length >= 3) parcels.push({ smp: p.smp, poly: best, info: p.info });
    }
  }
}
log(`Catastro: ${parcels.length} parcelas`);

// ---------------------------------------------------------------- aristas y nodos que quedan
const keptEdge = new Set<number>();
const keptNode = new Set<number>();
for (const f of kept) for (const h of f.halves) {
  keptEdge.add(h.edge);
  keptNode.add(g.edges[h.edge].a);
  keptNode.add(g.edges[h.edge].b);
}
// "Muñones": calles que salen del borde del mundo (por ahí entran y salen los autos). Se recortan a 45 m.
const STUB = 45;
interface WEdge { e: GEdge; a: number; b: number; pts: V2[]; stub: boolean }
const wedges: WEdge[] = [];
let artificial = -1;
const artificialNodes = new Map<number, V2>();
for (const e of g.edges) {
  if (e.a === e.b) continue;
  if (keptEdge.has(e.id)) { wedges.push({ e, a: e.a, b: e.b, pts: e.pts, stub: false }); continue; }
  const inA = keptNode.has(e.a), inB = keptNode.has(e.b);
  if (!inA && !inB) continue;
  if (inA && inB) { wedges.push({ e, a: e.a, b: e.b, pts: e.pts, stub: false }); continue; }
  const L = G.polylineLength(e.pts);
  if (inA) {
    const pts = L > STUB ? cutPolyline(e.pts, STUB) : e.pts;
    const b = L > STUB ? artificial-- : e.b;
    if (L > STUB) artificialNodes.set(b, pts[pts.length - 1]);
    wedges.push({ e, a: e.a, b, pts, stub: true });
  } else {
    const rev = [...e.pts].reverse();
    const cut = L > STUB ? cutPolyline(rev, STUB).reverse() : e.pts;
    const a = L > STUB ? artificial-- : e.a;
    if (L > STUB) artificialNodes.set(a, cut[0]);
    wedges.push({ e, a, b: e.b, pts: cut, stub: true });
  }
}

function cutPolyline(pts: V2[], s: number): V2[] {
  const out: V2[] = [pts[0]];
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = G.dist(pts[i], pts[i + 1]);
    if (acc + l >= s) { out.push(G.lerp(pts[i], pts[i + 1], (s - acc) / l)); return out; }
    out.push(pts[i + 1]);
    acc += l;
  }
  return out;
}

const nodePos = (id: number): V2 => g.nodes.get(id) ?? artificialNodes.get(id)!;
const degree = new Map<number, number>();
for (const w of wedges) { degree.set(w.a, (degree.get(w.a) ?? 0) + 1); degree.set(w.b, (degree.get(w.b) ?? 0) + 1); }

// ---------------------------------------------------------------- áreas verdes OSM
const AREA_KIND: Record<string, Area['kind']> = { park: 'park', garden: 'garden', playground: 'playground', pitch: 'pitch', grass: 'grass', recreation_ground: 'park', village_green: 'grass' };
const keptCentroids = kept.map((f) => G.centroid(f.poly));
const nearKept = (p: V2, r: number) => keptCentroids.some((c) => G.dist(c, p) < r) || kept.some((f) => G.pointInPolygon(p, f.poly));
const areas: Area[] = [];
for (const w of d.ways.values()) {
  const t = w.tags ?? {};
  const k = AREA_KIND[t.leisure] ?? AREA_KIND[t.landuse] ?? (t.place === 'square' || t.highway === 'pedestrian' && t.area === 'yes' ? 'plaza' : undefined);
  if (!k || !w.nodes || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
  let poly = wayPoints(d, w);
  poly.pop();
  if (poly.length < 3) continue;
  if (G.signedArea(poly) < 0) poly = poly.reverse();
  const area = G.signedArea(poly);
  if (area > 250_000) continue;
  const c = G.centroid(poly);
  if (!nearKept(c, 260)) continue;
  const inside = kept.some((f) => G.pointInPolygon(c, f.poly));
  areas.push({ id: `w${w.id}`, kind: k, poly: G.cleanPolygon(poly), name: t.name, standalone: !inside });
}
const parkPolys = areas.filter((a) => a.kind === 'park' || a.kind === 'garden').map((a) => a.poly);

// ---------------------------------------------------------------- edificios
const faceOf = (p: V2) => kept.find((f) => G.pointInPolygon(p, f.poly));
const osmBuildings = [...d.ways.values()].filter((w) => w.tags?.building && w.nodes && w.nodes[0] === w.nodes[w.nodes.length - 1]);
interface OB { id: number; poly: V2[]; c: V2; tags: Record<string, string>; used: boolean }
const obs: OB[] = osmBuildings.map((w) => {
  let poly = wayPoints(d, w);
  poly.pop();
  if (G.signedArea(poly) < 0) poly = poly.reverse();
  return { id: w.id, poly, c: G.centroid(poly), tags: w.tags!, used: false };
}).filter((b) => b.poly.length >= 3);

const num = (s: unknown) => { const n = parseFloat(String(s ?? '')); return Number.isFinite(n) ? n : NaN; };
const heightOf = (levels: number) => 4.0 + Math.max(0, levels - 1) * 2.9 + 0.7;

const buildings: Building[] = [];
let trimmed = 0, fromOsmLevels = 0, empty = 0;
for (const p of parcels) {
  const c = G.centroid(p.poly);
  const face = faceOf(c);
  if (!face) continue;
  const total = num(p.info.superficie_total), cub = num(p.info.superficie_cubierta);
  let levels = Math.round(num(p.info.pisos_sobre_rasante));
  if (!Number.isFinite(levels)) levels = 0;
  if (levels === 0 && cub > 0) levels = 1;
  const inPark = parkPolys.some((pp) => G.pointInPolygon(c, pp));
  if (inPark && (!(cub > 0) || cub / total < 0.25)) continue;
  if (levels === 0) { empty++; continue; }
  let source: Building['levelsSource'] = 'catastro';
  let name: string | undefined;
  for (const ob of obs) {
    if (!ob.used && G.pointInPolygon(ob.c, p.poly)) {
      ob.used = true;
      const l = num(ob.tags['building:levels']);
      if (Number.isFinite(l) && l > 0 && Math.round(l) !== levels) { levels = Math.round(l); source = 'osm'; fromOsmLevels++; }
      name = ob.tags.name ?? name;
    }
  }
  const front = frontEdges(p.poly, face.poly, 1.5);
  let poly = p.poly;
  // Si la superficie cubierta es bastante menor que lote × pisos, el edificio no ocupa todo el fondo:
  // se recorta desde atrás (deja patio / contrafrente), solo en lotes con un único frente.
  const coverage = total > 0 && cub > 0 ? cub / (total * levels) : 1;
  if (levels >= 2 && coverage < 0.8 && front.length >= 1) {
    const dirs = front.map((i) => G.norm(G.sub(p.poly[(i + 1) % p.poly.length], p.poly[i])));
    const parallel = dirs.every((dd) => Math.abs(G.dot(dd, dirs[0])) > 0.94);
    const fondo = num(p.info.fondo);
    if (parallel && Number.isFinite(fondo) && fondo > 12) {
      const fi = front.reduce((bi, i) => (G.dist(p.poly[i], p.poly[(i + 1) % p.poly.length]) > G.dist(p.poly[bi], p.poly[(bi + 1) % p.poly.length]) ? i : bi), front[0]);
      const a = p.poly[fi], b = p.poly[(fi + 1) % p.poly.length];
      const dir = G.norm(G.sub(b, a));
      const inward = G.perpL(dir); // el polígono es antihorario → el interior está a la izquierda
      const depth = Math.max(9, Math.min(fondo, fondo * coverage * 1.2));
      const pa = G.add(a, G.mul(inward, depth)), pb = G.add(b, G.mul(inward, depth));
      // quedarse con el lado del frente: a la derecha de pa→pb, o sea a la izquierda de pb→pa
      const clipped = G.cleanPolygon(G.clipHalfPlane(p.poly, pb, pa));
      if (clipped.length >= 3 && G.signedArea(clipped) > 25) { poly = clipped; trimmed++; }
    }
  }
  const nf = frontEdges(poly, face.poly, 0.8);
  const puerta = p.info.puertas?.[0];
  buildings.push({
    id: p.smp,
    smp: p.smp,
    poly,
    h: heightOf(levels),
    levels,
    levelsSource: source,
    kind: 'parcela',
    core: faceInCore(face.poly, d.zones),
    addr: puerta ? `${titleCase(puerta.calle)} ${puerta.altura}` : p.info.direccion,
    name,
    front: nf,
  });
}
// Edificios de OSM que no caen en ninguna parcela (plazas, parques, zonas sin catastro).
let osmOnly = 0;
for (const ob of obs) {
  if (ob.used) continue;
  const face = faceOf(ob.c);
  const nearArea = areas.some((a) => G.pointInPolygon(ob.c, a.poly));
  if (!face && !nearArea) continue;
  if (parcels.some((p) => G.pointInPolygon(ob.c, p.poly))) continue;
  const lv = num(ob.tags['building:levels']);
  const hh = num(ob.tags.height);
  const levels = Number.isFinite(lv) ? Math.max(1, Math.round(lv)) : ob.tags.building === 'roof' ? 1 : 2;
  buildings.push({
    id: `w${ob.id}`,
    poly: G.cleanPolygon(ob.poly),
    h: Number.isFinite(hh) ? hh : heightOf(levels),
    levels,
    levelsSource: Number.isFinite(lv) || Number.isFinite(hh) ? 'osm' : 'estimado',
    kind: ob.tags.building,
    core: face ? faceInCore(face.poly, d.zones) : false,
    addr: ob.tags['addr:street'] ? `${ob.tags['addr:street']} ${ob.tags['addr:housenumber'] ?? ''}`.trim() : undefined,
    name: ob.tags.name,
  });
  osmOnly++;
}
log(`Edificios: ${buildings.length} (${trimmed} recortados por patio, ${fromOsmLevels} con pisos de OSM, ${osmOnly} solo de OSM, ${empty} lotes sin construir)`);

/**
 * Lados de un polígono (antihorario) que dan a la calle: cerca del eje de alguna calle de la manzana,
 * con la cara hacia esa calle y paralelos a ella (o una ochava corta en diagonal).
 */
function frontEdges(poly: V2[], facePoly: V2[], minLen: number): number[] {
  const ring = [...facePoly, facePoly[0]];
  const out: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const len = G.dist(a, b);
    if (len < minLen) continue;
    const mid = G.lerp(a, b, 0.5);
    const dir = G.norm(G.sub(b, a));
    const outward: V2 = [dir[1], -dir[0]];
    const r = G.distToPolyline(mid, ring);
    if (r.d > 17) continue;
    const toStreet = G.norm(G.sub(r.q, mid));
    if (G.dot(outward, toStreet) < 0.5) continue;
    const segDir = G.norm(G.sub(ring[r.seg + 1], ring[r.seg]));
    const par = Math.abs(G.dot(dir, segDir));
    if (par > 0.82 || (len < 7 && par > 0.35)) out.push(i);
  }
  return out;
}

function titleCase(s: string): string {
  // "SANTA FE AV." → "Av. Santa Fe", "BORGES, JORGE LUIS" → "Jorge Luis Borges"
  let t = s.trim();
  let av = false;
  if (/\bAV\.?$/i.test(t)) { av = true; t = t.replace(/\s*\bAV\.?$/i, ''); }
  if (t.includes(',')) { const [a, b] = t.split(',').map((x) => x.trim()); t = `${b} ${a}`; }
  t = t.toLowerCase().replace(/(^|\s|-)(\p{L})/gu, (_, sp, ch) => sp + ch.toUpperCase());
  return (av ? 'Av. ' : '') + t;
}

// ---------------------------------------------------------------- índice espacial de líneas de edificación
const LINE_CELL = 20;
const lineGrid = new Map<string, [V2, V2][]>();
const addSeg = (a: V2, b: V2) => {
  const minx = Math.floor(Math.min(a[0], b[0]) / LINE_CELL), maxx = Math.floor(Math.max(a[0], b[0]) / LINE_CELL);
  const miny = Math.floor(Math.min(a[1], b[1]) / LINE_CELL), maxy = Math.floor(Math.max(a[1], b[1]) / LINE_CELL);
  for (let x = minx; x <= maxx; x++) for (let y = miny; y <= maxy; y++) {
    const k = `${x},${y}`;
    (lineGrid.get(k) ?? lineGrid.set(k, []).get(k)!).push([a, b]);
  }
};
for (const p of parcels) for (let i = 0; i < p.poly.length; i++) addSeg(p.poly[i], p.poly[(i + 1) % p.poly.length]);
for (const ob of obs) for (let i = 0; i < ob.poly.length; i++) addSeg(ob.poly[i], ob.poly[(i + 1) % ob.poly.length]);
for (const a of areas) for (let i = 0; i < a.poly.length; i++) addSeg(a.poly[i], a.poly[(i + 1) % a.poly.length]);

function rayHit(p: V2, dir: V2, maxT: number): number | null {
  const q = G.add(p, G.mul(dir, maxT));
  const seen = new Set<[V2, V2]>();
  let best: number | null = null;
  const steps = Math.ceil(maxT / (LINE_CELL / 2));
  for (let s = 0; s <= steps; s++) {
    const pt = G.add(p, G.mul(dir, (maxT * s) / steps));
    const k = `${Math.floor(pt[0] / LINE_CELL)},${Math.floor(pt[1] / LINE_CELL)}`;
    for (const seg of lineGrid.get(k) ?? []) {
      if (seen.has(seg)) continue;
      seen.add(seg);
      const r = G.segIntersect(p, q, seg[0], seg[1]);
      if (r && r.t * maxT > 1.0 && (best === null || r.t * maxT < best)) best = r.t * maxT;
    }
  }
  return best;
}

// ---------------------------------------------------------------- anchos de calzada y cordones
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const isAvenue = (hw: string) => /^(primary|secondary|trunk|motorway)/.test(hw);
const PARK_YES = /^(lane|street_side|parallel|diagonal|perpendicular|yes|half_on_kerb|on_kerb|marked)$/;
const PARK_NO = /^(no|no_parking|no_stopping|separate|fire_lane|no_standing)$/;

function parkSide(t: Record<string, string>, side: 'left' | 'right'): boolean | undefined {
  const vals = [t[`parking:${side}`], t[`parking:lane:${side}`], t['parking:both'], t['parking:lane:both']];
  for (const v of vals) {
    if (!v) continue;
    if (PARK_YES.test(v)) return true;
    if (PARK_NO.test(v)) return false;
  }
  const r = t[`parking:${side}:restriction`] ?? t['parking:both:restriction'];
  if (r && /no_(parking|stopping)/.test(r)) return false;
  return undefined;
}

interface EdgeInfo extends Omit<NetEdge, 'boxA' | 'boxB'> { stub: boolean }
const edgeInfo: EdgeInfo[] = [];
let measured = 0;
for (const [i, w] of wedges.entries()) {
  const t = w.e.tags;
  const hw = t.highway;
  const ow = t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' ? 1 : t.oneway === '-1' ? -1 : 0;
  let lanes = num(t.lanes);
  if (!Number.isFinite(lanes)) lanes = isAvenue(hw) ? 4 : hw === 'tertiary' ? 2 : 2;
  let lf: number, lb: number;
  if (ow === 1) { lf = lanes; lb = 0; } else if (ow === -1) { lf = 0; lb = lanes; } else {
    lf = num(t['lanes:forward']); lb = num(t['lanes:backward']);
    if (!Number.isFinite(lf) || !Number.isFinite(lb)) { lf = Math.max(1, Math.ceil(lanes / 2)); lb = Math.max(1, Math.floor(lanes / 2)); }
  }
  const avenue = isAvenue(hw);
  let pl = parkSide(t, 'left'), pr = parkSide(t, 'right');
  if (pl === undefined) pl = !avenue && ow === 1;
  if (pr === undefined) pr = !avenue && ow === -1;
  const busLane = /designated/.test(t['bus:lanes'] ?? '') || /designated/.test(t['psv:lanes'] ?? '') || /designated/.test(t['bus:lanes:forward'] ?? '') || t.busway === 'lane';
  const laneW = avenue ? 3.2 : 3.0;
  let roadway = num(t.width);
  if (!Number.isFinite(roadway) || roadway < 4) roadway = (lf + lb) * laneW + 2.3 * ((pl ? 1 : 0) + (pr ? 1 : 0));
  // Medir la distancia real a la línea de edificación a cada lado.
  const L = G.polylineLength(w.pts);
  const dl: number[] = [], dr: number[] = [];
  if (!w.stub) {
    for (const f of [0.25, 0.4, 0.5, 0.6, 0.75]) {
      const s = L * f;
      if (s < 14 || L - s < 14) continue;
      const { p, dir } = G.sampleAt(w.pts, s);
      const n = G.perpL(dir);
      const hl = rayHit(p, n, 32), hr = rayHit(p, G.mul(n, -1), 32);
      if (hl !== null) dl.push(hl);
      if (hr !== null) dr.push(hr);
    }
  }
  const mL = dl.length >= 2 ? median(dl) : NaN, mR = dr.length >= 2 ? median(dr) : NaN;
  let curbL = roadway / 2, curbR = roadway / 2;
  const minSide = 2.0;
  if (Number.isFinite(mL) && Number.isFinite(mR)) {
    const W = mL + mR;
    const s = Math.min(6.5, Math.max(minSide, (W - roadway) / 2));
    curbL = Math.max(2.4, mL - s); curbR = Math.max(2.4, mR - s);
    measured++;
  } else if (Number.isFinite(mL)) {
    curbL = Math.max(2.4, Math.min(roadway / 2, mL - minSide)); curbR = Math.max(2.4, roadway - curbL);
  } else if (Number.isFinite(mR)) {
    curbR = Math.max(2.4, Math.min(roadway / 2, mR - minSide)); curbL = Math.max(2.4, roadway - curbR);
  }
  const ms = num(t.maxspeed);
  edgeInfo.push({
    id: i, a: w.a, b: w.b, pts: w.pts, name: t.name ?? '', highway: hw, oneway: ow as 0 | 1 | -1,
    lanesFwd: lf, lanesBwd: lb, curbL, curbR, parkL: pl, parkR: pr, busLane,
    maxspeed: Number.isFinite(ms) ? ms : avenue ? 60 : 40, len: L, stub: w.stub,
  });
}
log(`Anchos: ${measured} tramos medidos contra la línea de edificación`);

// lado del cordón de una arista vista desde un nodo, hacia la izquierda o derecha del sentido "saliendo del nodo"
function curbFrom(e: EdgeInfo, node: number, left: boolean): number {
  const fromA = e.a === node;
  return fromA === left ? e.curbL : e.curbR;
}
function dirFrom(e: EdgeInfo, node: number): V2 {
  return e.a === node ? G.norm(G.sub(e.pts[1], e.pts[0])) : G.norm(G.sub(e.pts[e.pts.length - 2], e.pts[e.pts.length - 1]));
}
function ptsFrom(e: EdgeInfo, node: number): V2[] {
  return e.a === node ? e.pts : [...e.pts].reverse();
}

// ---------------------------------------------------------------- cruces: caja, sendas peatonales
const edgesAt = new Map<number, number[]>();
for (const e of edgeInfo) {
  (edgesAt.get(e.a) ?? edgesAt.set(e.a, []).get(e.a)!).push(e.id);
  (edgesAt.get(e.b) ?? edgesAt.set(e.b, []).get(e.b)!).push(e.id);
}
const box = new Map<string, number>(); // `${edge}:${node}`
const crosswalks: Crosswalk[] = [];
for (const [node, list] of edgesAt) {
  if (list.length < 3) { for (const id of list) box.set(`${id}:${node}`, 0); continue; }
  for (const id of list) {
    const e = edgeInfo[id];
    const de = dirFrom(e, node);
    let bx = 0;
    for (const oid of list) {
      if (oid === id) continue;
      const o = edgeInfo[oid];
      const dOther = dirFrom(o, node);
      const cosT = G.dot(de, dOther);
      const sinT = Math.abs(G.cross(dOther, de));
      if (sinT < 0.26) continue; // casi colineales (la calle sigue derecho)
      const eLeftOfO = G.cross(dOther, de) > 0;
      const c = curbFrom(o, node, eLeftOfO);
      const wide = Math.max(e.curbL, e.curbR);
      bx = Math.max(bx, c / sinT + (Math.abs(cosT) / sinT) * wide);
    }
    bx = Math.min(30, bx + 0.6);
    box.set(`${id}:${node}`, bx);
    if (e.len > bx + 6 && keptNode.has(node)) {
      const pts = ptsFrom(e, node);
      const { p, dir } = G.sampleAt(pts, bx + 1.6);
      const left = curbFrom(e, node, true), right = curbFrom(e, node, false);
      const nrm = G.perpL(dir);
      const c = G.add(p, G.mul(nrm, (left - right) / 2));
      crosswalks.push({ c, dir, w: left + right, d: 3.2, node, edge: id });
    }
  }
}
const net: Network = {
  nodes: [],
  edges: edgeInfo.map((e) => ({ ...e, boxA: box.get(`${e.id}:${e.a}`) ?? 0, boxB: box.get(`${e.id}:${e.b}`) ?? 0, stub: undefined } as unknown as NetEdge)),
};
for (const e of net.edges) delete (e as unknown as { stub?: boolean }).stub;

// ---------------------------------------------------------------- semáforos
const signalNodes = [...d.nodes.values()].filter((n) => n.tags?.highway === 'traffic_signals' || n.tags?.crossing === 'traffic_signals');
const signalAt = new Set<number>();
for (const [node, list] of edgesAt) {
  if (list.length < 3) continue;
  const p = nodePos(node);
  const r = Math.max(...list.map((id) => box.get(`${id}:${node}`) ?? 0)) + 14;
  if (signalNodes.some((s) => G.dist(s.p, p) < r)) signalAt.add(node);
}
for (const [node] of edgesAt) {
  net.nodes.push({ id: node, p: nodePos(node), signal: signalAt.has(node), deg: edgesAt.get(node)!.length, border: !keptNode.has(node) || node < 0 });
}
log(`Cruces: ${[...edgesAt.values()].filter((l) => l.length >= 3).length}, con semáforo: ${signalAt.size}, sendas: ${crosswalks.length}`);

// ---------------------------------------------------------------- manzanas (vereda elevada con cordón)
const blocks: Block[] = [];
const edgeById = (id: number) => edgeInfo[id];
const wedgeOfG = new Map<number, number>();
wedges.forEach((w, i) => { if (!w.stub) wedgeOfG.set(w.e.id, i); });
for (const [fi, f] of kept.entries()) {
  const dists = f.segHalf.map((hi) => {
    const h = f.halves[hi];
    const e = edgeById(wedgeOfG.get(h.edge)!);
    return h.forward ? e.curbL : e.curbR;
  });
  // limpiar vértices casi colineales que tengan la misma distancia
  const poly: V2[] = [], dd: number[] = [];
  for (let i = 0; i < f.poly.length; i++) {
    const prev = f.poly[(i - 1 + f.poly.length) % f.poly.length], cur = f.poly[i], next = f.poly[(i + 1) % f.poly.length];
    const prevD = dists[(i - 1 + f.poly.length) % f.poly.length];
    const turn = Math.abs(G.cross(G.norm(G.sub(cur, prev)), G.norm(G.sub(next, cur))));
    if (turn < 0.03 && Math.abs(prevD - dists[i]) < 0.05 && poly.length > 0) continue;
    poly.push(cur); dd.push(dists[i]);
  }
  let curb = G.insetPolygon(poly, dd);
  curb = G.cleanPolygon(curb, 0.1);
  if (curb.length < 3 || G.signedArea(curb) < 20 || G.signedArea(curb) > f.area) { console.warn(`  manzana ${fi}: no se pudo achicar`); continue; }
  curb = G.filletPolygon(curb, 4.5, 6, 30);
  const c = G.centroid(f.poly);
  const park = areas.some((a) => !a.standalone && G.pointInPolygon(c, a.poly)) && !buildings.some((b) => G.pointInPolygon(G.centroid(b.poly), f.poly));
  blocks.push({ id: `m${fi}`, curb: curb.map(G.round2), core: faceInCore(f.poly, d.zones), park });
}
// Veredas del lado de afuera en las calles del borde (para que no termine la calle en el vacío).
const faceUse = new Map<number, number>();
for (const f of kept) for (const h of f.halves) faceUse.set(h.edge * 2 + (h.forward ? 1 : 0), 1);
for (const w of wedges) {
  if (w.stub) continue;
  const e = edgeInfo[wedges.indexOf(w)];
  for (const fwd of [true, false]) {
    if (faceUse.has(w.e.id * 2 + (fwd ? 1 : 0))) continue;
    // el lado sin manzana: si la media arista "fwd" no tiene cara, su izquierda está vacía
    const side = fwd ? 1 : -1;
    const curbD = fwd ? e.curbL : e.curbR;
    const inner = G.offsetPolyline(w.pts, side * curbD);
    const outer = G.offsetPolyline(w.pts, side * (curbD + 4.5));
    let poly = [...inner, ...outer.reverse()];
    if (G.signedArea(poly) < 0) poly = poly.reverse();
    // recortar las puntas para no invadir los cruces
    const ba = box.get(`${e.id}:${e.a}`) ?? 0, bb = box.get(`${e.id}:${e.b}`) ?? 0;
    if (e.len - ba - bb < 4) continue;
    const da = G.norm(G.sub(w.pts[1], w.pts[0]));
    const pa = G.add(w.pts[0], G.mul(da, ba));
    poly = G.clipHalfPlane(poly, pa, G.add(pa, G.perpL(G.mul(da, -1))));
    const n = w.pts.length;
    const db = G.norm(G.sub(w.pts[n - 2], w.pts[n - 1]));
    const pb = G.add(w.pts[n - 1], G.mul(db, bb));
    poly = G.clipHalfPlane(poly, pb, G.add(pb, G.perpL(G.mul(db, -1))));
    if (poly.length >= 3 && G.signedArea(poly) > 10) blocks.push({ id: `v${w.e.id}${fwd ? 'f' : 'b'}`, curb: poly.map(G.round2), core: false });
  }
}
log(`Manzanas: ${blocks.length} (incluye veredas del borde)`);

// ---------------------------------------------------------------- asfalto
const asphalt: V2[][] = [];
for (const f of kept) asphalt.push(G.simplify([...f.poly, f.poly[0]], 0.3).slice(0, -1).map(G.round2));
for (const e of edgeInfo) {
  const l = G.offsetPolyline(e.pts, e.curbL + 0.6), r = G.offsetPolyline(e.pts, -(e.curbR + 0.6));
  let poly = [...r, ...l.reverse()];
  if (G.signedArea(poly) < 0) poly = poly.reverse();
  asphalt.push(poly.map(G.round2));
}
for (const n of net.nodes) {
  if (n.deg < 2) continue;
  const r = Math.max(...edgesAt.get(n.id)!.map((id) => Math.max(edgeInfo[id].curbL, edgeInfo[id].curbR))) + 1;
  const circle: V2[] = [];
  for (let k = 0; k < 16; k++) circle.push(G.round2([n.p[0] + Math.cos((k / 16) * Math.PI * 2) * r, n.p[1] + Math.sin((k / 16) * Math.PI * 2) * r]));
  asphalt.push(circle);
}

// ---------------------------------------------------------------- demarcación
const marks: RoadMark[] = [];
for (const e of net.edges) {
  const s0 = e.boxA + 3.6, s1 = e.len - e.boxB - 3.6;
  if (s1 - s0 < 4) continue;
  const sub = subPolyline(e.pts, s0, s1);
  const lanes = laneLayout(e);
  // líneas entre carriles
  for (let i = 0; i < lanes.length - 1; i++) {
    const a = lanes[i], b = lanes[i + 1];
    if (a.dir === 0 || b.dir === 0) continue;
    const off = a.off + a.w / 2;
    if (a.dir !== b.dir) marks.push({ pts: G.offsetPolyline(sub, off).map(G.round2), kind: 'double-yellow' });
    else marks.push({ pts: G.offsetPolyline(sub, off).map(G.round2), kind: a.kind === 'bus' || b.kind === 'bus' ? 'bus' : 'dash' });
  }
  // líneas de detención en los cruces con semáforo
  for (const end of ['a', 'b'] as const) {
    const node = end === 'a' ? e.a : e.b;
    if (!signalAt.has(node)) continue;
    const arriving = lanes.filter((l) => l.dir === (end === 'b' ? 1 : -1));
    if (!arriving.length) continue;
    const s = end === 'b' ? e.len - e.boxB - 3.6 : e.boxA + 3.6;
    const { p, dir } = G.sampleAt(e.pts, s);
    const nrm = G.perpL(dir);
    const lo = Math.min(...arriving.map((l) => l.off - l.w / 2)), hi = Math.max(...arriving.map((l) => l.off + l.w / 2));
    marks.push({ pts: [G.round2(G.add(p, G.mul(nrm, lo))), G.round2(G.add(p, G.mul(nrm, hi)))], kind: 'stop' });
  }
}

function subPolyline(pts: V2[], s0: number, s1: number): V2[] {
  const out: V2[] = [G.sampleAt(pts, s0).p];
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = G.dist(pts[i], pts[i + 1]);
    if (acc + l > s0 && acc + l < s1) out.push(pts[i + 1]);
    acc += l;
  }
  out.push(G.sampleAt(pts, s1).p);
  return out;
}

// ---------------------------------------------------------------- árboles, locales y mobiliario
const inWorld = (p: V2) => kept.some((f) => G.pointInPolygon(p, f.poly)) || areas.some((a) => G.pointInPolygon(p, a.poly)) || blocks.some((b) => G.pointInPolygon(p, b.curb));
const SPECIES: [RegExp, Tree['species']][] = [
  [/platan/i, 'platano'], [/jacarand/i, 'jacaranda'], [/fraxin|fresno/i, 'fresno'], [/tilia|tilo/i, 'tilo'],
  [/ceiba|chorisia|borracho/i, 'palo-borracho'], [/tipu|tipa/i, 'tipa'],
];
const trees: Tree[] = [];
const pois: Poi[] = [];
const props: Prop[] = [];
for (const n of d.nodes.values()) {
  const t = n.tags;
  if (!t || !inWorld(n.p)) continue;
  if (t.natural === 'tree') {
    const s = `${t.species ?? ''} ${t.genus ?? ''} ${t['species:es'] ?? ''} ${t.taxon ?? ''} ${t.name ?? ''}`;
    const sp = SPECIES.find(([re]) => re.test(s))?.[1] ?? 'generico';
    const h = num(t.height);
    trees.push({ p: G.round2(n.p), species: sp, h: Number.isFinite(h) ? h : 9 + ((n.id % 7) - 3) });
    continue;
  }
  const kind = t.shop ? `shop=${t.shop}` : t.amenity && !['bench', 'waste_basket', 'bicycle_parking', 'recycling', 'waste_disposal', 'parking_entrance', 'vending_machine', 'drinking_water', 'fountain', 'toilets', 'atm', 'payment_centre'].includes(t.amenity) ? `amenity=${t.amenity}` : t.office ? `office=${t.office}` : t.craft ? `craft=${t.craft}` : t.tourism ? `tourism=${t.tourism}` : null;
  if (kind) {
    pois.push({ id: `n${n.id}`, p: G.round2(n.p), kind, name: t.name ?? t.brand, addr: t['addr:street'] ? `${t['addr:street']} ${t['addr:housenumber'] ?? ''}`.trim() : undefined, tags: pickTags(t) });
  }
  if (t.highway === 'street_lamp') props.push({ p: G.round2(n.p), kind: 'lamp' });
  else if (t.amenity === 'bench') props.push({ p: G.round2(n.p), kind: 'bench' });
  else if (t.amenity === 'waste_basket') props.push({ p: G.round2(n.p), kind: 'bin' });
  else if (t.amenity === 'recycling' || t.amenity === 'waste_disposal') props.push({ p: G.round2(n.p), kind: 'container', data: { reciclable: t.amenity === 'recycling' } });
  else if (t.highway === 'bus_stop') props.push({ p: G.round2(n.p), kind: 'bus-stop', data: { name: t.name ?? '', ref: t.route_ref ?? '', shelter: t.shelter === 'yes', id: n.id } });
  else if (t.railway === 'subway_entrance') props.push({ p: G.round2(n.p), kind: 'subway-entrance', data: { id: n.id, exitOnly: /salida/i.test(t.description ?? '') || t.entrance === 'exit' } });
  else if (t.amenity === 'bicycle_rental') props.push({ p: G.round2(n.p), kind: 'bike', data: { name: t.name ?? '' } });
}
// Locales cargados como edificio en OSM (no como punto).
for (const ob of obs) {
  const t = ob.tags;
  if (!(t.shop || t.amenity) || !inWorld(ob.c)) continue;
  pois.push({ id: `w${ob.id}`, p: G.round2(ob.c), kind: t.shop ? `shop=${t.shop}` : `amenity=${t.amenity}`, name: t.name ?? t.brand, addr: t['addr:street'] ? `${t['addr:street']} ${t['addr:housenumber'] ?? ''}`.trim() : undefined, tags: pickTags(t) });
}
function pickTags(t: Record<string, string>): Record<string, string> {
  const keep = ['shop', 'amenity', 'cuisine', 'brand', 'opening_hours', 'addr:street', 'addr:housenumber', 'level', 'name', 'office', 'craft', 'tourism'];
  return Object.fromEntries(Object.entries(t).filter(([k]) => keep.includes(k)));
}
log(`Árboles OSM: ${trees.length}, locales: ${pois.length}, mobiliario: ${props.length}`);

// ---------------------------------------------------------------- reparto en tiles
const tiles = new Map<string, TileData>();
const tileFor = (p: V2) => {
  const [tx, tz] = tileOf(p);
  const k = tileKey(tx, tz);
  let t = tiles.get(k);
  if (!t) { t = { key: k, tx, tz, buildings: [], blocks: [], areas: [], asphalt: [], crosswalks: [], marks: [], trees: [], pois: [], props: [] }; tiles.set(k, t); }
  return t;
};
for (const b of buildings) tileFor(G.centroid(b.poly)).buildings.push({ ...b, poly: b.poly.map(G.round2) });
for (const b of blocks) tileFor(G.centroid(b.curb)).blocks.push(b);
for (const a of areas) tileFor(G.centroid(a.poly)).areas.push({ ...a, poly: a.poly.map(G.round2) });
for (const a of asphalt) tileFor(G.centroid(a)).asphalt.push(a);
for (const c of crosswalks) tileFor(c.c).crosswalks.push({ ...c, c: G.round2(c.c), dir: [+c.dir[0].toFixed(4), +c.dir[1].toFixed(4)] });
for (const m of marks) tileFor(m.pts[Math.floor(m.pts.length / 2)]).marks.push(m);
for (const t of trees) tileFor(t.p).trees.push(t);
for (const p of pois) tileFor(p.p).pois.push(p);
for (const p of props) tileFor(p.p).props.push(p);

// ---------------------------------------------------------------- punto de aparición
const coreBlocks = blocks.filter((b) => b.core);
const corePolys = d.zones.map(zonePolygon);
const zc = G.centroid(corePolys[0]);
let spawn: V2 = zc;
let bestD = Infinity;
for (const b of coreBlocks) {
  for (let i = 0; i < b.curb.length; i++) {
    const a = b.curb[i], c = b.curb[(i + 1) % b.curb.length];
    const r = G.distToSegment(zc, a, c);
    if (r.d < bestD) {
      bestD = r.d;
      const inward = G.perpL(G.norm(G.sub(c, a)));
      spawn = G.add(r.q, G.mul(inward, 1.8));
    }
  }
}

// ---------------------------------------------------------------- escribir
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'tiles'), { recursive: true });
const round = (_k: string, v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v);
let bytes = 0;
for (const t of tiles.values()) {
  const s = JSON.stringify(t, round);
  bytes += s.length;
  fs.writeFileSync(path.join(OUT, 'tiles', `${t.key}.json`), s);
}
const allPts = [...blocks.flatMap((b) => b.curb), ...asphalt.flat()];
const index: WorldIndex = {
  version: 1,
  generado: new Date().toISOString(),
  tileSize: TILE,
  origin: { ...ORIGIN },
  bounds: G.bboxOf(allPts),
  zones: d.zones.map((z) => ({ id: z.id, nombre: z.nombre, poligono: zonePolygon(z).map(G.round2) })),
  tiles: [...tiles.values()].map((t) => ({ key: t.key, tx: t.tx, tz: t.tz, n: t.buildings.length })),
  atribucion: ['Mapa: © colaboradores de OpenStreetMap (ODbL)', 'Parcelas y pisos: Catastro GCBA / USIG (datos abiertos)'],
  spawn: G.round2(spawn),
};
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, round, 1));
const netStr = JSON.stringify(net, round);
fs.writeFileSync(path.join(OUT, 'network.json'), netStr);
log(`Escrito: ${tiles.size} tiles (${(bytes / 1e6).toFixed(2)} MB), network.json (${(netStr.length / 1e3).toFixed(0)} KB)`);
log('Listo.');

export type { NetNode, Poi, Prop };
