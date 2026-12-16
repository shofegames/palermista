import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { V2 } from '../shared/geo';
import type { TileData } from '../shared/types';
import { CURB_H } from '../world/materials';

export { RAPIER };

/** Grupos de colisión (bit de cada grupo). */
export const G = {
  STATIC: 1,
  CURB: 2, // paredes invisibles en el cordón: solo frenan autos
  PLAYER: 4,
  VEHICLE: 8,
  PED: 16,
  TRAFFIC: 32,
  INTERIOR: 64,
} as const;
export const groups = (member: number, filter: number) => ((member & 0xffff) << 16) | (filter & 0xffff);

/** Altura de la pared invisible del cordón para los autos. */
const CURB_WALL_H = 0.7;

export async function initPhysics() {
  await RAPIER.init();
}

export class Physics {
  readonly world: RAPIER.World;
  readonly dt = 1 / 60;
  private acc = 0;
  private tileColliders = new Map<string, RAPIER.Collider[]>();
  private preStep: ((dt: number) => void)[] = [];
  private postStep: ((dt: number) => void)[] = [];
  alpha = 0;

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = this.dt;
    // Suelo infinito (la calzada está a y = 0).
    const ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(10000, 0.5, 10000).setCollisionGroups(groups(G.STATIC, 0xffff)).setFriction(1), ground);
  }

  onPreStep(fn: (dt: number) => void) { this.preStep.push(fn); }
  onPostStep(fn: (dt: number) => void) { this.postStep.push(fn); }

  update(dt: number) {
    this.acc += dt;
    let steps = 0;
    while (this.acc >= this.dt && steps < 4) {
      for (const f of this.preStep) f(this.dt);
      this.world.step();
      for (const f of this.postStep) f(this.dt);
      this.acc -= this.dt;
      steps++;
    }
    if (steps === 4) this.acc = 0;
    this.alpha = this.acc / this.dt;
  }

  /** Paredes alrededor del mapa para que no se pueda salir. */
  addBounds(b: { minX: number; minY: number; maxX: number; maxY: number }, margin = 15) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const x0 = b.minX - margin, x1 = b.maxX + margin, z0 = -(b.maxY + margin), z1 = -(b.minY - margin);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
    const g = groups(G.STATIC, 0xffff);
    for (const [px, pz, sx, sz] of [[cx, z0, hx, 1], [cx, z1, hx, 1], [x0, cz, 1, hz], [x1, cz, 1, hz]]) {
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(sx, 30, sz).setTranslation(px, 30, pz).setCollisionGroups(g), body);
    }
  }

  addTile(t: TileData) {
    if (this.tileColliders.has(t.key)) return;
    const cols: RAPIER.Collider[] = [];
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    // Edificios: paredes + techo en un solo trimesh.
    const bv: number[] = [], bi: number[] = [];
    for (const b of t.buildings) extrudePolygon(bv, bi, b.poly, CURB_H - 0.05, Math.max(CURB_H + 3, b.h), true);
    if (bi.length) cols.push(this.world.createCollider(trimesh(bv, bi).setCollisionGroups(groups(G.STATIC, 0xffff)), body));
    // Veredas: losa de 15 cm (el personaje la sube con el escalón automático).
    const sv: number[] = [], si: number[] = [];
    const cv: number[] = [], ci: number[] = [];
    const slabs: V2[][] = [...t.blocks.map((b) => b.curb), ...t.areas.filter((a) => a.standalone).map((a) => a.poly)];
    for (const poly of slabs) {
      extrudePolygon(sv, si, poly, 0, CURB_H, true);
      extrudePolygon(cv, ci, poly, 0, CURB_WALL_H, false);
    }
    if (si.length) cols.push(this.world.createCollider(trimesh(sv, si).setCollisionGroups(groups(G.STATIC, 0xffff)).setFriction(1), body));
    if (ci.length) cols.push(this.world.createCollider(trimesh(cv, ci).setCollisionGroups(groups(G.CURB, G.VEHICLE)), body));
    this.tileColliders.set(t.key, cols);
    (cols as unknown as { body: RAPIER.RigidBody }).body = body;
  }

  removeTile(key: string) {
    const cols = this.tileColliders.get(key);
    if (!cols) return;
    const body = (cols as unknown as { body: RAPIER.RigidBody }).body;
    this.world.removeRigidBody(body);
    this.tileColliders.delete(key);
  }

  hasTile(key: string) { return this.tileColliders.has(key); }

  /** Rayo contra lo estático; devuelve la distancia o null. */
  rayStatic(from: THREE.Vector3, dir: THREE.Vector3, maxDist: number, mask: number = G.STATIC): number | null {
    const ray = new RAPIER.Ray({ x: from.x, y: from.y, z: from.z }, { x: dir.x, y: dir.y, z: dir.z });
    const hit = this.world.castRay(ray, maxDist, true, undefined, groups(0xffff, mask));
    return hit ? hit.timeOfImpact : null;
  }
}

function trimesh(v: number[], i: number[]) {
  return RAPIER.ColliderDesc.trimesh(new Float32Array(v), new Uint32Array(i));
}

/** Extruye un polígono [este, norte] entre y0 e y1 (paredes y opcionalmente tapa). */
function extrudePolygon(v: number[], idx: number[], poly: V2[], y0: number, y1: number, cap: boolean) {
  const n = poly.length;
  if (n < 3) return;
  const base = v.length / 3;
  for (const p of poly) v.push(p[0], y0, -p[1]);
  for (const p of poly) v.push(p[0], y1, -p[1]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(base + i, base + j, base + n + j, base + i, base + n + j, base + n + i);
  }
  if (cap) {
    let faces: number[][];
    try {
      faces = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), []);
    } catch { return; }
    for (const [a, b, c] of faces) idx.push(base + n + a, base + n + c, base + n + b);
  }
}
