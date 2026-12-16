import fs from 'node:fs';
import path from 'node:path';
import { project, type V2 } from '../../src/shared/geo';
import type { OsmElement } from '../overpass';
import type { ZoneDef } from '../osm-fetch';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');

export interface OsmData {
  zones: ZoneDef[];
  nodes: Map<number, OsmElement & { p: V2 }>;
  ways: Map<number, OsmElement>;
  relations: Map<number, OsmElement>;
}

export function loadZones(): ZoneDef[] {
  const dir = path.join(ROOT, 'zones');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as ZoneDef);
}

/** Carga y une el OSM crudo de todas las zonas (o de las indicadas). */
export function loadOsm(zoneIds?: string[]): OsmData {
  const zones = loadZones().filter((z) => !zoneIds || zoneIds.includes(z.id));
  const nodes = new Map<number, OsmElement & { p: V2 }>();
  const ways = new Map<number, OsmElement>();
  const relations = new Map<number, OsmElement>();
  for (const z of zones) {
    const file = path.join(ROOT, 'data', 'osm', `${z.id}.json`);
    if (!fs.existsSync(file)) {
      console.warn(`  (falta ${path.relative(ROOT, file)}: corré npm run osm -- ${z.id})`);
      continue;
    }
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const e of raw.elements as OsmElement[]) {
      if (e.type === 'node') {
        const prev = nodes.get(e.id);
        if (!prev || (!prev.tags && e.tags)) nodes.set(e.id, { ...e, p: project(e.lat!, e.lon!) });
      } else if (e.type === 'way') {
        const prev = ways.get(e.id);
        if (!prev || (!prev.tags && e.tags)) ways.set(e.id, e);
      } else relations.set(e.id, e);
    }
  }
  return { zones, nodes, ways, relations };
}

export function wayPoints(d: OsmData, w: OsmElement): V2[] {
  const out: V2[] = [];
  for (const id of w.nodes ?? []) {
    const n = d.nodes.get(id);
    if (n) out.push(n.p);
  }
  return out;
}

export function zonePolygon(z: ZoneDef): V2[] {
  return z.poligono.map(([lat, lon]) => project(lat, lon));
}
