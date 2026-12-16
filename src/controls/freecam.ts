import * as THREE from 'three';
import type { Input } from '../core/input';

/** Cámara libre para recorrer el mapa: WASD, Q/E para bajar/subir, Shift rápido, mouse para mirar. */
export class FreeCam {
  yaw = 0;
  pitch = -0.35;
  speed = 18;
  enabled = true;

  constructor(private cam: THREE.PerspectiveCamera, private input: Input) {}

  update(dt: number) {
    if (!this.enabled) return;
    const i = this.input;
    this.yaw -= i.mouseDX * 0.0022;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - i.mouseDY * 0.0022));
    if (i.wheel) this.speed = Math.max(3, Math.min(200, this.speed * (i.wheel < 0 ? 1.2 : 1 / 1.2)));
    const fwd = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const v = new THREE.Vector3();
    v.addScaledVector(fwd, i.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']));
    v.addScaledVector(right, i.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']));
    v.y += i.axis(['KeyQ'], ['KeyE']);
    const sp = this.speed * (i.isDown('ShiftLeft') || i.isDown('ShiftRight') ? 4 : 1);
    if (v.lengthSq() > 0) this.cam.position.addScaledVector(v.normalize(), sp * dt);
    this.cam.position.y = Math.max(0.6, this.cam.position.y);
    this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  lookAt(target: THREE.Vector3) {
    const d = target.clone().sub(this.cam.position);
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  }
}
