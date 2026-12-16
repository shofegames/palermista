import * as THREE from 'three';
import type { Input } from '../core/input';
import { G, type Physics } from '../physics/physics';

/** Cámara en tercera persona con órbita por mouse y choque contra paredes. */
export class ThirdPersonCamera {
  yaw = 0;
  pitch = -0.18;
  dist = 4.2;
  private curDist = 4.2;
  private lastMouse = 0;
  private smoothTarget = new THREE.Vector3();
  private first = true;

  constructor(private cam: THREE.PerspectiveCamera, private input: Input, private phys: Physics) {}

  /**
   * target: punto a mirar. followYaw: si se da (auto), la cámara vuelve sola detrás del vehículo.
   */
  update(dt: number, target: THREE.Vector3, opts: { dist: number; height: number; followYaw?: number }) {
    const i = this.input;
    if (i.mouseDX || i.mouseDY) this.lastMouse = performance.now();
    this.yaw -= i.mouseDX * 0.0024;
    this.pitch = Math.max(-1.2, Math.min(0.5, this.pitch - i.mouseDY * 0.0024));
    if (i.wheel) this.dist = Math.max(2.5, Math.min(14, this.dist + i.wheel * 0.6));
    if (opts.followYaw !== undefined && performance.now() - this.lastMouse > 1500) {
      let d = opts.followYaw - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * Math.min(1, dt * 2.5);
      this.pitch += (-0.2 - this.pitch) * Math.min(1, dt * 1.5);
    }
    if (this.first) { this.smoothTarget.copy(target); this.first = false; }
    this.smoothTarget.lerp(target, Math.min(1, dt * 14));
    const want = Math.max(opts.dist, this.dist * (opts.dist / 4.2));
    const pivot = this.smoothTarget.clone().add(new THREE.Vector3(0, opts.height, 0));
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    const hit = this.phys.rayStatic(pivot, dir, want + 0.3, G.STATIC | G.INTERIOR);
    const allowed = hit !== null ? Math.max(0.6, hit - 0.3) : want;
    // acercarse rápido si hay pared, alejarse despacio
    this.curDist += (allowed - this.curDist) * Math.min(1, dt * (allowed < this.curDist ? 20 : 4));
    this.cam.position.copy(pivot).addScaledVector(dir, this.curDist);
    if (this.cam.position.y < 0.3) this.cam.position.y = 0.3;
    this.cam.lookAt(pivot);
  }

  /** Yaw para "mirar hacia adelante" como la cámara (para el movimiento del jugador). */
  get forwardYaw() { return this.yaw; }
}
