import type { V2 } from './geo';

export const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: V2, s: number): V2 => [a[0] * s, a[1] * s];
export const dot = (a: V2, b: V2) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: V2, b: V2) => a[0] * b[1] - a[1] * b[0];
export const len = (a: V2) => Math.hypot(a[0], a[1]);
export const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const norm = (a: V2): V2 => {
  const l = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / l, a[1] / l];
};
/** Perpendicular a la izquierda (girar 90° antihorario). */
export const perpL = (a: V2): V2 => [-a[1], a[0]];
export const lerp = (a: V2, b: V2, t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Área con signo (positiva = antihorario en el plano este/norte). */
export function signedArea(poly: V2[]): number {
  let s = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export function centroid(poly: V2[]): V2 {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n];
    const c = p[0] * q[1] - q[0] * p[1];
    a += c; cx += (p[0] + q[0]) * c; cy += (p[1] + q[1]) * c;
  }
  if (Math.abs(a) < 1e-9) {
    const m = poly.reduce((s, p) => add(s, p), [0, 0] as V2);
    return mul(m, 1 / poly.length);
  }
  return [cx / (3 * a), cy / (3 * a)];
}

export function pointInPolygon(p: V2, poly: V2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Distancia de un punto a un segmento, y el parámetro t (0..1) del punto más cercano. */
export function distToSegment(p: V2, a: V2, b: V2): { d: number; t: number; q: V2 } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  let t = l2 > 0 ? dot(sub(p, a), ab) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const q = add(a, mul(ab, t));
  return { d: dist(p, q), t, q };
}

export function distToPolyline(p: V2, pts: V2[]): { d: number; seg: number; t: number; q: V2 } {
  let best = { d: Infinity, seg: 0, t: 0, q: pts[0] };
  for (let i = 0; i < pts.length - 1; i++) {
    const r = distToSegment(p, pts[i], pts[i + 1]);
    if (r.d < best.d) best = { d: r.d, seg: i, t: r.t, q: r.q };
  }
  return best;
}

export function distToPolygonEdge(p: V2, poly: V2[]): number {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, distToSegment(p, poly[i], poly[(i + 1) % poly.length]).d);
  return d;
}

/** Intersección de dos rectas infinitas p+t·r y q+u·s. */
export function lineIntersect(p: V2, r: V2, q: V2, s: V2): V2 | null {
  const rxs = cross(r, s);
  if (Math.abs(rxs) < 1e-9) return null;
  const t = cross(sub(q, p), s) / rxs;
  return add(p, mul(r, t));
}

/** Intersección de dos segmentos (o null). */
export function segIntersect(a: V2, b: V2, c: V2, d: V2): { p: V2; t: number; u: number } | null {
  const r = sub(b, a), s = sub(d, c);
  const rxs = cross(r, s);
  if (Math.abs(rxs) < 1e-12) return null;
  const t = cross(sub(c, a), s) / rxs;
  const u = cross(sub(c, a), r) / rxs;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { p: add(a, mul(r, t)), t, u };
}

export function polylineLength(pts: V2[]): number {
  let l = 0;
  for (let i = 0; i < pts.length - 1; i++) l += dist(pts[i], pts[i + 1]);
  return l;
}

/** Punto y dirección a una distancia s a lo largo de una polilínea. */
export function sampleAt(pts: V2[], s: number): { p: V2; dir: V2; seg: number } {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = dist(pts[i], pts[i + 1]);
    if (acc + l >= s || i === pts.length - 2) {
      const t = l > 0 ? Math.max(0, Math.min(1, (s - acc) / l)) : 0;
      return { p: lerp(pts[i], pts[i + 1], t), dir: norm(sub(pts[i + 1], pts[i])), seg: i };
    }
    acc += l;
  }
  return { p: pts[0], dir: [1, 0], seg: 0 };
}

/** Desplaza una polilínea hacia la izquierda (d>0) o derecha (d<0) con uniones a inglete. */
export function offsetPolyline(pts: V2[], d: number): V2[] {
  const out: V2[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = i > 0 ? norm(sub(pts[i], pts[i - 1])) : null;
    const next = i < n - 1 ? norm(sub(pts[i + 1], pts[i])) : null;
    if (prev && next) {
      const nrm = norm(add(perpL(prev), perpL(next)));
      const c = dot(nrm, perpL(next));
      const k = d / Math.max(0.3, c);
      out.push(add(pts[i], mul(nrm, k)));
    } else {
      const dir = (prev ?? next)!;
      out.push(add(pts[i], mul(perpL(dir), d)));
    }
  }
  return out;
}

/** Simplificación Douglas-Peucker. */
export function simplify(pts: V2[], tol: number): V2[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distToSegment(pts[i], pts[a], pts[b]).d;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Quita vértices repetidos o casi colineales de un polígono cerrado. */
export function cleanPolygon(poly: V2[], eps = 0.05): V2[] {
  let out = poly.filter((p, i) => dist(p, poly[(i + 1) % poly.length]) > eps);
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
      if (Math.abs(cross(sub(b, a), sub(c, b))) < eps * Math.max(dist(a, c), 1) * 0.5) {
        out.splice(i, 1); changed = true; break;
      }
    }
  }
  return out;
}

/**
 * Achica un polígono antihorario con una distancia distinta por lado (d[i] es para el lado i→i+1).
 * Sirve para manzanas casi convexas, que es el caso de la cuadrícula porteña.
 */
export function insetPolygon(poly: V2[], d: number[]): V2[] {
  const n = poly.length;
  const lines = poly.map((a, i) => {
    const b = poly[(i + 1) % n];
    const dir = norm(sub(b, a));
    return { p: add(a, mul(perpL(dir), d[i])), r: dir };
  });
  const out: V2[] = [];
  for (let i = 0; i < n; i++) {
    const L0 = lines[(i - 1 + n) % n], L1 = lines[i];
    const x = lineIntersect(L0.p, L0.r, L1.p, L1.r);
    if (x && dist(x, poly[i]) < Math.max(d[i], d[(i - 1 + n) % n]) * 4 + 2) out.push(x);
    else out.push(add(L1.p, [0, 0]));
  }
  return out;
}

/**
 * Redondea las esquinas de un polígono (cordón de vereda en las esquinas).
 * Solo redondea esquinas con un giro mayor a `minTurnDeg`.
 */
export function filletPolygon(poly: V2[], radius: number, segs = 5, minTurnDeg = 25): V2[] {
  const n = poly.length;
  const out: V2[] = [];
  for (let i = 0; i < n; i++) {
    const a = poly[(i - 1 + n) % n], b = poly[i], c = poly[(i + 1) % n];
    const u = norm(sub(a, b)), v = norm(sub(c, b));
    const ang = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
    const turn = 180 - (ang * 180) / Math.PI;
    if (turn < minTurnDeg) { out.push(b); continue; }
    let t = radius / Math.tan(ang / 2);
    const maxT = Math.min(dist(a, b), dist(b, c)) * 0.45;
    let r = radius;
    if (t > maxT) { t = maxT; r = t * Math.tan(ang / 2); }
    const p1 = add(b, mul(u, t)), p2 = add(b, mul(v, t));
    const bis = norm(add(u, v));
    const center = add(b, mul(bis, r / Math.sin(ang / 2)));
    const a1 = Math.atan2(p1[1] - center[1], p1[0] - center[0]);
    let a2 = Math.atan2(p2[1] - center[1], p2[0] - center[0]);
    let da = a2 - a1;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    for (let k = 0; k <= segs; k++) {
      const aa = a1 + (da * k) / segs;
      out.push([center[0] + Math.cos(aa) * r, center[1] + Math.sin(aa) * r]);
    }
    a2 = 0;
  }
  return out;
}

export function bboxOf(pts: V2[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
  }
  return { minX, minY, maxX, maxY };
}

/** Recorta un polígono contra un semiplano (Sutherland-Hodgman); se queda con el lado izquierdo de a→b. */
export function clipHalfPlane(poly: V2[], a: V2, b: V2): V2[] {
  const out: V2[] = [];
  const side = (p: V2) => cross(sub(b, a), sub(p, a));
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const sp = side(p), sq = side(q);
    if (sp >= 0) out.push(p);
    if ((sp >= 0) !== (sq >= 0)) {
      const t = sp / (sp - sq);
      out.push(lerp(p, q, t));
    }
  }
  return out;
}

export function round2(p: V2): V2 {
  return [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
}

/** Generador pseudoaleatorio determinístico (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
