import * as THREE from 'three';
import type { V2 } from '../shared/geo';
import { dist, norm, offsetPolyline, perpL, sub } from '../shared/geom';

/** Acumula vértices y arma una sola BufferGeometry (para fusionar todo lo de un tile por material). */
export class GeoBuilder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  private r = 1; private g = 1; private b = 1;

  get count() { return this.pos.length / 3; }

  color(c: THREE.Color | number) {
    const cc = typeof c === 'number' ? new THREE.Color(c) : c;
    this.r = cc.r; this.g = cc.g; this.b = cc.b;
    return this;
  }

  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number): number {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, w);
    this.col.push(this.r, this.g, this.b);
    return this.count - 1;
  }

  tri(a: number, b: number, c: number) { this.idx.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number) { this.idx.push(a, b, c, a, c, d); }

  /** Polígono horizontal (puntos [este, norte]) a la altura y, mirando hacia arriba. UV en metros / escala. */
  flat(poly: V2[], y: number, uvScale = 1, holes: V2[][] = []) {
    if (poly.length < 3) return;
    const contour = poly.map((p) => new THREE.Vector2(p[0], p[1]));
    const hs = holes.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])));
    let faces: number[][];
    try {
      faces = THREE.ShapeUtils.triangulateShape(contour, hs);
    } catch {
      return;
    }
    const all = [...poly, ...holes.flat()];
    const base = this.count;
    for (const p of all) this.v(p[0], y, -p[1], 0, 1, 0, p[0] / uvScale, p[1] / uvScale);
    for (const [a, b, c] of faces) {
      const A = all[a], B = all[b], C = all[c];
      const s = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
      if (s >= 0) this.tri(base + a, base + b, base + c);
      else this.tri(base + a, base + c, base + b);
    }
  }

  /** Pared vertical a lo largo de a→b (de y0 a y1), con la cara hacia la derecha de a→b (afuera de un polígono antihorario). */
  wall(a: V2, b: V2, y0: number, y1: number, u0: number, u1: number, v0: number, v1: number) {
    const d = norm(sub(b, a));
    const nx = d[1], nz = d[0]; // normal (d.n, -d.e) en (este, norte) → three (d.n, 0, d.e)
    const i0 = this.v(a[0], y0, -a[1], nx, 0, nz, u0, v0);
    const i1 = this.v(b[0], y0, -b[1], nx, 0, nz, u1, v0);
    const i2 = this.v(b[0], y1, -b[1], nx, 0, nz, u1, v1);
    const i3 = this.v(a[0], y1, -a[1], nx, 0, nz, u0, v1);
    this.quad(i0, i1, i2, i3);
  }

  /** Cinta horizontal a lo largo de una polilínea (demarcación, sendas). */
  ribbon(pts: V2[], width: number, y: number, uvLen = 1) {
    if (pts.length < 2) return;
    const l = offsetPolyline(pts, width / 2), r = offsetPolyline(pts, -width / 2);
    let acc = 0;
    const base = this.count;
    for (let i = 0; i < pts.length; i++) {
      if (i > 0) acc += dist(pts[i - 1], pts[i]);
      this.v(l[i][0], y, -l[i][1], 0, 1, 0, 0, acc / uvLen);
      this.v(r[i][0], y, -r[i][1], 0, 1, 0, 1, acc / uvLen);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = base + i * 2;
      // l(i), r(i), r(i+1), l(i+1): visto desde arriba es antihorario si l está a la izquierda
      this.quad(a + 1, a + 3, a + 2, a);
    }
  }

  /** Rectángulo horizontal centrado en c, con eje largo según dir. */
  rect(c: V2, dir: V2, lenAlong: number, widthAcross: number, y: number) {
    const n = perpL(dir);
    const hx = lenAlong / 2, hy = widthAcross / 2;
    const p = (s: number, t: number): V2 => [c[0] + dir[0] * s + n[0] * t, c[1] + dir[1] * s + n[1] * t];
    const A = p(-hx, -hy), B = p(hx, -hy), C = p(hx, hy), D = p(-hx, hy);
    const i0 = this.v(A[0], y, -A[1], 0, 1, 0, 0, 0);
    const i1 = this.v(B[0], y, -B[1], 0, 1, 0, 1, 0);
    const i2 = this.v(C[0], y, -C[1], 0, 1, 0, 1, 1);
    const i3 = this.v(D[0], y, -D[1], 0, 1, 0, 0, 1);
    this.quad(i0, i1, i2, i3);
  }

  build(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Convierte [este, norte] a Vector3 de Three a la altura y. */
export function v3(p: V2, y = 0): THREE.Vector3 {
  return new THREE.Vector3(p[0], y, -p[1]);
}
