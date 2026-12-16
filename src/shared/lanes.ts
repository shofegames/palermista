import type { NetEdge } from './types';

export const PARK_W = 2.3;

export interface Lane {
  /** +1 circula a→b, -1 circula b→a, 0 estacionamiento. */
  dir: 1 | -1 | 0;
  /** Desplazamiento lateral del centro del carril respecto del eje (positivo = izquierda de a→b). */
  off: number;
  w: number;
  kind: 'drive' | 'park' | 'bus';
  /** Índice dentro de su sentido, 0 = el carril más a la derecha según el sentido de circulación. */
  idx: number;
}

/**
 * Distribución de carriles de una calle, desde el cordón derecho (sentido a→b) hacia el izquierdo.
 * En Argentina se circula por la derecha; en calles de una mano se estaciona sobre la izquierda.
 */
export function laneLayout(e: Pick<NetEdge, 'curbL' | 'curbR' | 'lanesFwd' | 'lanesBwd' | 'parkL' | 'parkR' | 'busLane'>): Lane[] {
  const total = e.curbL + e.curbR;
  let parkL = e.parkL, parkR = e.parkR;
  const nDrive = Math.max(1, e.lanesFwd + e.lanesBwd);
  const driveW = () => (total - PARK_W * ((parkL ? 1 : 0) + (parkR ? 1 : 0))) / nDrive;
  if (driveW() < 2.7 && parkR) parkR = false;
  if (driveW() < 2.7 && parkL) parkL = false;
  const lw = driveW();
  const lanes: Lane[] = [];
  let x = -e.curbR;
  if (parkR) { lanes.push({ dir: 0, off: x + PARK_W / 2, w: PARK_W, kind: 'park', idx: 0 }); x += PARK_W; }
  for (let i = 0; i < e.lanesFwd; i++) {
    lanes.push({ dir: 1, off: x + lw / 2, w: lw, kind: e.busLane && i === 0 ? 'bus' : 'drive', idx: i });
    x += lw;
  }
  for (let i = e.lanesBwd - 1; i >= 0; i--) {
    lanes.push({ dir: -1, off: x + lw / 2, w: lw, kind: 'drive', idx: i });
    x += lw;
  }
  if (parkL) lanes.push({ dir: 0, off: x + PARK_W / 2, w: PARK_W, kind: 'park', idx: 0 });
  return lanes;
}
