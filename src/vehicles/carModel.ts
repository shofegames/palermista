import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Modelos de auto hechos por código. Eje local: +X adelante, +Y arriba, Z a lo ancho.
 * Cada tipo da tres geometrías para poder instanciarlas:
 *  - paint: carrocería (se pinta con el color de la instancia)
 *  - detail: vidrios, ópticas, paragolpes, techo de taxi (colores por vértice)
 *  - wheel: una rueda (centrada en su eje)
 */
export type CarType = 'sedan' | 'hatch' | 'van' | 'taxi' | 'suv';

export interface CarSpec {
  length: number;
  width: number;
  height: number;
  wheelBase: number;
  wheelRadius: number;
  track: number;
}

export const CAR_SPECS: Record<CarType, CarSpec> = {
  sedan: { length: 4.45, width: 1.76, height: 1.45, wheelBase: 2.62, wheelRadius: 0.31, track: 1.5 },
  taxi: { length: 4.45, width: 1.76, height: 1.45, wheelBase: 2.62, wheelRadius: 0.31, track: 1.5 },
  hatch: { length: 3.95, width: 1.7, height: 1.48, wheelBase: 2.5, wheelRadius: 0.3, track: 1.46 },
  suv: { length: 4.4, width: 1.82, height: 1.68, wheelBase: 2.64, wheelRadius: 0.36, track: 1.56 },
  van: { length: 4.3, width: 1.83, height: 1.82, wheelBase: 2.7, wheelRadius: 0.32, track: 1.52 },
};

type Pt = [number, number];
const PROFILES: Record<CarType, { body: Pt[]; glass: Pt[] }> = {
  sedan: {
    body: [[-2.22, 0.32], [-2.24, 0.82], [-2.08, 0.98], [-1.35, 1.02], [-0.92, 1.42], [0.48, 1.44], [1.18, 1.02], [2.12, 0.86], [2.24, 0.62], [2.2, 0.32]],
    glass: [[-1.28, 1.03], [-0.9, 1.38], [0.46, 1.4], [1.1, 1.03]],
  },
  taxi: {
    body: [[-2.22, 0.32], [-2.24, 0.82], [-2.08, 0.98], [-1.35, 1.02], [-0.92, 1.42], [0.48, 1.44], [1.18, 1.02], [2.12, 0.86], [2.24, 0.62], [2.2, 0.32]],
    glass: [[-1.28, 1.03], [-0.9, 1.38], [0.46, 1.4], [1.1, 1.03]],
  },
  hatch: {
    body: [[-1.97, 0.34], [-1.98, 0.95], [-1.82, 1.44], [0.42, 1.47], [1.05, 1.02], [1.88, 0.86], [1.98, 0.62], [1.95, 0.34]],
    glass: [[-1.86, 1.05], [-1.74, 1.4], [0.4, 1.43], [0.98, 1.04]],
  },
  suv: {
    body: [[-2.18, 0.4], [-2.2, 1.0], [-2.05, 1.64], [0.55, 1.67], [1.2, 1.15], [2.12, 1.0], [2.2, 0.7], [2.16, 0.4]],
    glass: [[-2.05, 1.18], [-1.97, 1.6], [0.52, 1.62], [1.12, 1.17]],
  },
  van: {
    body: [[-2.14, 0.36], [-2.15, 1.8], [0.75, 1.82], [1.45, 1.1], [2.1, 0.92], [2.16, 0.62], [2.13, 0.36]],
    glass: [[0.7, 1.15], [0.72, 1.74], [0.76, 1.76], [1.38, 1.13]],
  },
};

function extrudeProfile(pts: Pt[], width: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 1 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  return g.toNonIndexed();
}

function colorize(g: THREE.BufferGeometry, c: number): THREE.BufferGeometry {
  const col = new THREE.Color(c);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (g.index) return g.toNonIndexed();
  return g;
}

function boxAt(w: number, h: number, d: number, x: number, y: number, z: number, c: number) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  return colorize(g, c);
}

function strip(g: THREE.BufferGeometry) {
  // dejar solo position/normal/color para poder fusionar
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  return g;
}

export interface CarGeometries {
  paint: THREE.BufferGeometry;
  detail: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
  spec: CarSpec;
}

const cache = new Map<CarType, CarGeometries>();

export function carGeometries(type: CarType): CarGeometries {
  const c = cache.get(type);
  if (c) return c;
  const spec = CAR_SPECS[type];
  const prof = PROFILES[type];
  const paint = strip(extrudeProfile(prof.body, spec.width, 0.06));
  paint.computeVertexNormals();
  const W = spec.width / 2;
  const xs = prof.body.map((p) => p[0]);
  const front = Math.max(...xs), back = Math.min(...xs);
  const parts: THREE.BufferGeometry[] = [];
  // vidrios (un poco más anchos que la carrocería para que se vean)
  parts.push(strip(colorize(extrudeProfile(prof.glass, spec.width + 0.02, 0), 0x4d6072)));
  // paragolpes
  parts.push(boxAt(0.12, 0.22, spec.width - 0.04, front, 0.42, 0, 0x2a2a2a));
  parts.push(boxAt(0.12, 0.22, spec.width - 0.04, back, 0.42, 0, 0x2a2a2a));
  // faros y luces traseras
  const fy = type === 'van' || type === 'suv' ? 0.85 : 0.72;
  for (const s of [-1, 1]) {
    parts.push(boxAt(0.08, 0.12, 0.32, front + 0.01, fy, s * (W - 0.24), 0xf4f1e0));
    parts.push(boxAt(0.08, 0.14, 0.34, back - 0.01, fy + 0.04, s * (W - 0.22), 0xc0141e));
    // espejos
    parts.push(boxAt(0.12, 0.1, 0.12, 0.7, 1.05, s * (W + 0.04), 0x222222));
  }
  // patente
  parts.push(boxAt(0.02, 0.12, 0.4, front + 0.07, 0.42, 0, 0xeeeeee));
  parts.push(boxAt(0.02, 0.12, 0.4, back - 0.07, 0.6, 0, 0xeeeeee));
  if (type === 'taxi') {
    // techo amarillo de los taxis porteños + cartel "TAXI"
    const roof = prof.body.filter((p) => p[1] > 1.35);
    const x0 = Math.min(...roof.map((p) => p[0])), x1 = Math.max(...roof.map((p) => p[0]));
    parts.push(boxAt(x1 - x0 + 0.1, 0.03, spec.width - 0.12, (x0 + x1) / 2, 1.455, 0, 0xf2c200));
    parts.push(boxAt(0.32, 0.16, 0.62, (x0 + x1) / 2 + 0.1, 1.55, 0, 0xf6e7a0));
  }
  const detail = mergeGeometries(parts.map((p) => { strip(p); p.computeVertexNormals(); return p; }))!;
  // rueda: neumático + llanta, eje en Z
  const tire = colorize(new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, 0.22, 14).toNonIndexed(), 0x1c1c1c);
  const rim = colorize(new THREE.CylinderGeometry(spec.wheelRadius * 0.6, spec.wheelRadius * 0.6, 0.235, 10).toNonIndexed(), 0xa9adb3);
  const wheel = mergeGeometries([strip(tire), strip(rim)])!;
  wheel.rotateX(Math.PI / 2);
  const res = { paint, detail, wheel, spec };
  cache.set(type, res);
  return res;
}

export const CAR_PAINTS = [0xe9e9e9, 0xc4c7cc, 0x8d9096, 0x3b3e44, 0x1d1f22, 0x7a1b1b, 0x1f3a66, 0x274d34, 0xb9a47a, 0x5e2b45, 0x9a9ea3, 0xf0f0f0, 0x2e5b8c];

export const paintMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.5 });
export const detailMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.2 });
export const wheelMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });

/** Auto como objetos normales (para el auto del jugador). */
export function createCarMesh(type: CarType, color: number) {
  const g = carGeometries(type);
  const root = new THREE.Group();
  const pm = paintMaterial.clone();
  pm.color.set(type === 'taxi' ? 0x141414 : color);
  const body = new THREE.Mesh(g.paint, pm);
  const detail = new THREE.Mesh(g.detail, detailMaterial);
  body.castShadow = detail.castShadow = true;
  root.add(body, detail);
  const wheels: THREE.Mesh[] = [];
  const s = g.spec;
  for (const [x, z] of [[s.wheelBase / 2, s.track / 2], [s.wheelBase / 2, -s.track / 2], [-s.wheelBase / 2, s.track / 2], [-s.wheelBase / 2, -s.track / 2]]) {
    const w = new THREE.Mesh(g.wheel, wheelMaterial);
    w.position.set(x, s.wheelRadius, z);
    w.castShadow = true;
    root.add(w);
    wheels.push(w);
  }
  return { root, wheels, spec: s };
}
