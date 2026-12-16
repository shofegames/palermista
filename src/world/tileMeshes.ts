import * as THREE from 'three';
import { GeoBuilder } from '../core/mesh';
import type { V2 } from '../shared/geo';
import { dist, hashStr, offsetPolyline, perpL, polylineLength, sampleAt } from '../shared/geom';
import type { Building, TileData } from '../shared/types';
import { CURB_H, FACADE_VARIANTS, GROUND_VARIANTS, getMaterials, type Materials } from './materials';

/** Colores de fachada habituales en Palermo (se mezclan con el módulo de ventana). */
const FACADE_COLORS = [0xf1ebe0, 0xe8dcc6, 0xded6c8, 0xcfc8bd, 0xf4efe6, 0xd9c4a4, 0xc9b59a, 0xb7a58c, 0xe2d2bc, 0xbfb8ae, 0xd8cfc0, 0xc48a68, 0xa8a49c];

const GROUND_FLOOR = 4.0;
const FLOOR = 2.9;
const PARAPET = 0.7;

export function buildTileGroup(t: TileData): THREE.Group {
  const m = getMaterials();
  const group = new THREE.Group();
  group.name = `tile ${t.key}`;
  const B = new Map<THREE.Material, GeoBuilder>();
  const gb = (mat: THREE.Material) => { let b = B.get(mat); if (!b) { b = new GeoBuilder(); B.set(mat, b); } return b; };

  // Asfalto
  for (const a of t.asphalt) gb(m.asphalt).flat(a, 0, 4);

  // Veredas (manzanas) con cordón
  for (const bl of t.blocks) slab(gb(m.sidewalk), gb(m.curb), bl.curb, 1.6);

  // Áreas verdes
  for (const a of t.areas) {
    if (a.standalone) slab(gb(m.grass), gb(m.curb), a.poly, 3);
    else gb(m.grassFlat).flat(a.poly, CURB_H + 0.01, 3);
  }

  // Sendas peatonales: franjas paralelas a la calle
  for (const c of t.crosswalks) {
    const n = perpL(c.dir);
    const bars = Math.floor((c.w - 0.6) / 1.0);
    const start = -((bars - 1) * 1.0) / 2;
    for (let i = 0; i < bars; i++) {
      const o = start + i * 1.0;
      gb(m.paint).rect([c.c[0] + n[0] * o, c.c[1] + n[1] * o], c.dir, c.d, 0.5, 0.012);
    }
  }

  // Demarcación
  for (const mk of t.marks) {
    if (mk.kind === 'dash') for (const seg of dashes(mk.pts, 3, 5)) gb(m.paint).ribbon(seg, 0.12, 0.01, 3);
    else if (mk.kind === 'double-yellow') {
      gb(m.yellow).ribbon(offsetPolyline(mk.pts, 0.12), 0.1, 0.01, 3);
      gb(m.yellow).ribbon(offsetPolyline(mk.pts, -0.12), 0.1, 0.01, 3);
    } else if (mk.kind === 'stop') gb(m.paint).ribbon(mk.pts, 0.45, 0.011, 1);
    else gb(m.paint).ribbon(mk.pts, 0.2, 0.01, 3);
  }

  // Edificios
  for (const b of t.buildings) building(b, m, gb);

  for (const [mat, b] of B) {
    const geo = b.build();
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, mat);
    const isBuilding = m.facade.includes(mat) || m.ground.includes(mat) || mat === m.medianera || mat === m.roof;
    mesh.castShadow = isBuilding;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}

/** Losa elevada (vereda o cantero) con el cordón de hormigón alrededor. */
function slab(top: GeoBuilder, side: GeoBuilder, poly: V2[], uv: number) {
  top.flat(poly, CURB_H, uv);
  let acc = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const l = dist(a, b);
    side.wall(a, b, 0, CURB_H, acc, acc + l, 0, CURB_H);
    acc += l;
  }
  // canto superior del cordón
  const closed = [...poly, poly[0]];
  side.ribbon(offsetPolyline(closed, 0.11), 0.22, CURB_H + 0.003, 1);
}

function dashes(pts: V2[], on: number, off: number): V2[][] {
  const L = polylineLength(pts);
  const out: V2[][] = [];
  for (let s = off / 2; s + on <= L; s += on + off) {
    out.push([sampleAt(pts, s).p, sampleAt(pts, s + on).p]);
  }
  return out;
}

function building(b: Building, m: Materials, gb: (mat: THREE.Material) => GeoBuilder) {
  const h = hashStr(b.id);
  const color = new THREE.Color(FACADE_COLORS[h % FACADE_COLORS.length]);
  // leve variación
  color.offsetHSL(0, 0, ((h >>> 8) % 7 - 3) * 0.012);
  const facadeMat = m.facade[(h >>> 4) % FACADE_VARIANTS];
  const front = new Set(b.front ?? []);
  const base = CURB_H;
  const top = Math.max(base + 3, b.h);
  const poly = b.poly;
  const med = gb(m.medianera).color(color.clone().offsetHSL(0, -0.05, -0.04));
  const fac = gb(facadeMat).color(color);
  const roofLine = top - PARAPET;
  const upperFloors = Math.max(0, Math.round((roofLine - (base + GROUND_FLOOR)) / FLOOR));
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length];
    const len = dist(a, c);
    if (len < 0.05) continue;
    if (front.has(i) && len > 1.2) {
      const gv = (h >>> (6 + (i % 4))) % GROUND_VARIANTS;
      const gnd = gb(m.ground[gv]).color(color);
      const gTop = Math.min(top, base + GROUND_FLOOR);
      const kg = Math.max(1, Math.round(len / 4));
      gnd.wall(a, c, base, gTop, 0, kg, 0, (gTop - base) / GROUND_FLOOR);
      if (upperFloors > 0) {
        const k = Math.max(1, Math.round(len / 3.2));
        const fTop = base + GROUND_FLOOR + upperFloors * FLOOR;
        fac.wall(a, c, base + GROUND_FLOOR, fTop, 0, k, 0, upperFloors);
        if (top > fTop) med.wall(a, c, fTop, top, 0, len / 6, fTop / 6, top / 6);
      } else if (top > gTop) med.wall(a, c, gTop, top, 0, len / 6, gTop / 6, top / 6);
    } else {
      med.wall(a, c, base, top, 0, len / 6, base / 6, top / 6);
    }
  }
  gb(m.roof).flat(poly, top, 4);
}

export function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
  });
}

