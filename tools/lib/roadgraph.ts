import type { V2 } from '../../src/shared/geo';
import { signedArea, sub } from '../../src/shared/geom';
import type { OsmData } from './osm';

/** Tipos de calle por los que circulan autos (y que delimitan manzanas). */
export const VEHICLE_HIGHWAYS = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link',
]);

export interface GEdge {
  id: number;
  a: number; // nodo OSM de inicio
  b: number; // nodo OSM de fin
  pts: V2[];
  wayId: number;
  tags: Record<string, string>;
}

export interface RoadGraph {
  nodes: Map<number, V2>;
  edges: GEdge[];
  /** Aristas que salen o llegan a cada nodo. */
  adj: Map<number, number[]>;
}

export function isVehicleWay(tags: Record<string, string> | undefined): boolean {
  if (!tags?.highway || !VEHICLE_HIGHWAYS.has(tags.highway)) return false;
  if (tags.area === 'yes') return false;
  return true;
}

/** Arma el grafo de calles cortando cada vía en los nodos compartidos (cruces). */
export function buildRoadGraph(d: OsmData): RoadGraph {
  const roadWays = [...d.ways.values()].filter((w) => isVehicleWay(w.tags));
  const useCount = new Map<number, number>();
  for (const w of roadWays) {
    const ids = w.nodes!;
    ids.forEach((id, i) => {
      const inc = i === 0 || i === ids.length - 1 ? 2 : 1;
      useCount.set(id, (useCount.get(id) ?? 0) + inc);
    });
  }
  const nodes = new Map<number, V2>();
  const edges: GEdge[] = [];
  for (const w of roadWays) {
    const ids = w.nodes!.filter((id) => d.nodes.has(id));
    let start = 0;
    for (let i = 1; i < ids.length; i++) {
      const split = i === ids.length - 1 || (useCount.get(ids[i]) ?? 0) >= 2;
      if (!split) continue;
      const seg = ids.slice(start, i + 1);
      const pts = seg.map((id) => d.nodes.get(id)!.p);
      if (pts.length >= 2) {
        edges.push({ id: edges.length, a: seg[0], b: seg[seg.length - 1], pts, wayId: w.id, tags: w.tags! });
        nodes.set(seg[0], pts[0]);
        nodes.set(seg[seg.length - 1], pts[pts.length - 1]);
      }
      start = i;
    }
  }
  const adj = new Map<number, number[]>();
  for (const e of edges) {
    if (e.a === e.b) continue;
    (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)!).push(e.id);
    (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)!).push(e.id);
  }
  return { nodes, edges, adj };
}

export interface FaceHalf {
  edge: number;
  forward: boolean; // true si se recorre de a → b
}

export interface Face {
  halves: FaceHalf[];
  poly: V2[];
  /** Para cada segmento de poly (i → i+1), la media arista a la que pertenece. */
  segHalf: number[];
  area: number;
}

/**
 * Encuentra las caras acotadas del grafo plano (las manzanas, medidas desde el eje de las calles).
 * Antes poda las calles sin salida, que no encierran nada.
 */
export function findFaces(g: RoadGraph): Face[] {
  // Podar nodos de grado 1 (calles cortadas en el borde de la descarga).
  const alive = new Set(g.edges.filter((e) => e.a !== e.b).map((e) => e.id));
  const degree = (n: number) => (g.adj.get(n) ?? []).filter((e) => alive.has(e)).length;
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of [...alive]) {
      const e = g.edges[id];
      if (degree(e.a) <= 1 || degree(e.b) <= 1) { alive.delete(id); changed = true; }
    }
  }
  // Medias aristas salientes ordenadas por ángulo en cada nodo.
  type HE = { edge: number; forward: boolean; from: number; to: number; ang: number };
  const out = new Map<number, HE[]>();
  const all: HE[] = [];
  for (const id of alive) {
    const e = g.edges[id];
    const d1 = sub(e.pts[1], e.pts[0]);
    const n = e.pts.length;
    const d2 = sub(e.pts[n - 2], e.pts[n - 1]);
    const h1: HE = { edge: id, forward: true, from: e.a, to: e.b, ang: Math.atan2(d1[1], d1[0]) };
    const h2: HE = { edge: id, forward: false, from: e.b, to: e.a, ang: Math.atan2(d2[1], d2[0]) };
    for (const h of [h1, h2]) {
      (out.get(h.from) ?? out.set(h.from, []).get(h.from)!).push(h);
      all.push(h);
    }
  }
  for (const list of out.values()) list.sort((p, q) => p.ang - q.ang);
  const key = (h: HE) => `${h.edge}:${h.forward ? 1 : 0}`;
  const used = new Set<string>();
  const faces: Face[] = [];
  for (const start of all) {
    if (used.has(key(start))) continue;
    const halves: FaceHalf[] = [];
    let h = start;
    let guard = 0;
    while (!used.has(key(h)) && guard++ < 10000) {
      used.add(key(h));
      halves.push({ edge: h.edge, forward: h.forward });
      const list = out.get(h.to)!;
      // la media arista gemela (to → from) en el nodo destino
      const ti = list.findIndex((x) => x.edge === h.edge && x.forward !== h.forward);
      // siguiente = la anterior en orden antihorario (el giro más a la izquierda que deja la cara a la izquierda)
      h = list[(ti - 1 + list.length) % list.length];
    }
    const poly: V2[] = [];
    const segHalf: number[] = [];
    halves.forEach((hf, hi) => {
      const e = g.edges[hf.edge];
      const pts = hf.forward ? e.pts : [...e.pts].reverse();
      for (let i = 0; i < pts.length - 1; i++) { poly.push(pts[i]); segHalf.push(hi); }
    });
    const area = signedArea(poly);
    if (area > 50) faces.push({ halves, poly, segHalf, area });
  }
  return faces;
}
