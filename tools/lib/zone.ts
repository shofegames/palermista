import type { V2 } from '../../src/shared/geo';
import { centroid, distToPolygonEdge, pointInPolygon } from '../../src/shared/geom';
import type { ZoneDef } from '../osm-fetch';
import { zonePolygon } from './osm';

/** ¿Esta manzana (cara del grafo) entra en alguna zona, contando el anillo de contexto? */
export function faceInZones(poly: V2[], zones: ZoneDef[]): ZoneDef | null {
  const c = centroid(poly);
  for (const z of zones) {
    const zp = zonePolygon(z);
    if (pointInPolygon(c, zp) || distToPolygonEdge(c, zp) <= z.anillo) return z;
  }
  return null;
}

/** ¿La manzana está dentro del núcleo de la zona (no en el anillo)? */
export function faceInCore(poly: V2[], zones: ZoneDef[]): boolean {
  const c = centroid(poly);
  return zones.some((z) => pointInPolygon(c, zonePolygon(z)));
}
