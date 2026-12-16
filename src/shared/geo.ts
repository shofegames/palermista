/**
 * Proyección fija de lat/lon a metros locales.
 * El origen NUNCA cambia: así cualquier zona nueva encaja con las anteriores.
 * Coordenadas 2D del mundo: [este, norte] en metros.
 * En Three.js: x = este, y = altura, z = -norte.
 */
export const ORIGIN = { lat: -34.58, lon: -58.42 } as const;
const R = 6378137;
const DEG = Math.PI / 180;
const COS0 = Math.cos(ORIGIN.lat * DEG);

export type V2 = [number, number];

export function project(lat: number, lon: number): V2 {
  return [(lon - ORIGIN.lon) * DEG * R * COS0, (lat - ORIGIN.lat) * DEG * R];
}

export function unproject(e: number, n: number): { lat: number; lon: number } {
  return { lat: ORIGIN.lat + n / (R * DEG), lon: ORIGIN.lon + e / (R * DEG * COS0) };
}

/** Tamaño de tile (chunk) en metros. */
export const TILE = 200;

/** Tile que contiene un punto [este, norte]. Se indexa en el plano de Three (x, z=-norte). */
export function tileOf(p: V2): [number, number] {
  return [Math.floor(p[0] / TILE), Math.floor(-p[1] / TILE)];
}

export function tileKey(tx: number, tz: number): string {
  return `${tx}_${tz}`;
}
