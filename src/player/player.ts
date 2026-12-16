import * as THREE from 'three';
import { animateHuman, createHuman, type HumanRig } from '../actors/human';
import type { Input } from '../core/input';
import { G, groups, RAPIER, type Physics } from '../physics/physics';
import type { DrivableCar } from '../vehicles/drivable';

const RADIUS = 0.3;
const HALF = 0.55; // mitad del cilindro de la cápsula → 1.7 m en total
const WALK = 2.0;
const RUN = 6.2;
const JUMP = 4.8;

/** Jugador a pie: controlador de personaje cinemático de Rapier. */
export class Player {
  readonly rig: HumanRig;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private cc: RAPIER.KinematicCharacterController;
  private vy = 0;
  grounded = true;
  private phase = 0;
  private amp = 0;
  heading = 0; // hacia dónde mira el modelo (radianes, 0 = -Z)
  car: DrivableCar | null = null;
  /** Movimiento deseado del cuadro (lo calcula update, lo aplica preStep). */
  private wish = new THREE.Vector3();
  private wantJump = false;
  private prev = new THREE.Vector3();
  private cur = new THREE.Vector3();
  speed = 0;

  constructor(private phys: Physics, scene: THREE.Scene, spawn: THREE.Vector3) {
    this.rig = createHuman({ skin: 0xe0ac7e, hair: 0x2b1d12, top: 0x1f6fb2, bottom: 0x2a2f3a, shoes: 0xf0f0f0, height: 1.76, build: 1.0, longHair: false, skirt: false });
    scene.add(this.rig.root);
    this.body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y + HALF + RADIUS + 0.05, spawn.z));
    this.collider = phys.world.createCollider(
      RAPIER.ColliderDesc.capsule(HALF, RADIUS).setCollisionGroups(groups(G.PLAYER, G.STATIC | G.VEHICLE | G.PED | G.TRAFFIC | G.INTERIOR)),
      this.body,
    );
    this.cc = phys.world.createCharacterController(0.03);
    this.cc.enableAutostep(0.42, 0.12, false);
    this.cc.enableSnapToGround(0.35);
    this.cc.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.cc.setMinSlopeSlideAngle((60 * Math.PI) / 180);
    this.cc.setSlideEnabled(true);
    this.cc.setApplyImpulsesToDynamicBodies(true);
    this.cc.setCharacterMass(75);
    const t = this.body.translation();
    this.cur.set(t.x, t.y, t.z);
    this.prev.copy(this.cur);
  }

  /** Lee el teclado respecto de la cámara (yaw). */
  update(dt: number, input: Input, camYaw: number) {
    if (this.car) return;
    const f = input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    const s = input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    const run = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    const fwd = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    const right = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    this.wish.set(0, 0, 0).addScaledVector(fwd, f).addScaledVector(right, s);
    if (this.wish.lengthSq() > 1) this.wish.normalize();
    this.wish.multiplyScalar(run ? RUN : WALK);
    if (input.wasPressed('Space') && this.grounded) this.wantJump = true;
    // girar el modelo hacia donde camina
    if (this.wish.lengthSq() > 0.01) {
      const target = Math.atan2(-this.wish.x, -this.wish.z);
      let d = target - this.heading;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.heading += d * Math.min(1, dt * 12);
    }
  }

  preStep(dt: number) {
    if (this.car) return;
    if (this.wantJump && this.grounded) { this.vy = JUMP; this.grounded = false; }
    this.wantJump = false;
    this.vy -= 9.81 * dt * (this.vy < 0 ? 1.6 : 1);
    const desired = { x: this.wish.x * dt, y: this.vy * dt, z: this.wish.z * dt };
    this.cc.computeColliderMovement(this.collider, desired, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, groups(G.PLAYER, G.STATIC | G.VEHICLE | G.PED | G.TRAFFIC | G.INTERIOR));
    const mv = this.cc.computedMovement();
    this.grounded = this.cc.computedGrounded();
    if (this.grounded && this.vy < 0) this.vy = 0;
    const t = this.body.translation();
    this.body.setNextKinematicTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z });
    this.speed = Math.hypot(mv.x, mv.z) / dt;
    // no caer al vacío nunca
    if (t.y < -5) this.body.setNextKinematicTranslation({ x: t.x, y: 2, z: t.z });
  }

  postStep() {
    this.prev.copy(this.cur);
    const t = this.body.translation();
    this.cur.set(t.x, t.y, t.z);
  }

  /** Posición de los pies interpolada. */
  feet(alpha = 1): THREE.Vector3 {
    return new THREE.Vector3().lerpVectors(this.prev, this.cur, alpha).add(new THREE.Vector3(0, -(HALF + RADIUS), 0));
  }

  sync(alpha: number, dt: number) {
    const r = this.rig.root;
    r.visible = !this.car;
    if (this.car) return;
    r.position.copy(this.feet(alpha));
    r.rotation.y = this.heading;
    const targetAmp = Math.min(1, this.speed / RUN) * (this.speed > 0.3 ? 1 : 0);
    this.amp += (targetAmp - this.amp) * Math.min(1, dt * 8);
    this.phase += dt * (4 + this.speed * 1.6);
    animateHuman(this.rig, this.phase, Math.max(this.amp, this.speed > 0.3 ? 0.35 : 0), !this.grounded);
  }

  enterCar(car: DrivableCar) {
    this.car = car;
    car.occupied = true;
    this.collider.setEnabled(false);
  }

  /** Baja del auto por la puerta del conductor (izquierda); si está tapada, por la derecha. */
  exitCar(): boolean {
    const car = this.car;
    if (!car) return false;
    const p = car.position();
    const left = car.left();
    const shape = new RAPIER.Capsule(HALF, RADIUS);
    for (const side of [1, -1, 0]) {
      const spot = side === 0
        ? p.clone().addScaledVector(car.forward(), -3.2)
        : p.clone().addScaledVector(left, side * 1.55);
      spot.y = Math.max(p.y, 0) + HALF + RADIUS + 0.2;
      let blocked = false;
      this.phys.world.intersectionsWithShape(spot, { x: 0, y: 0, z: 0, w: 1 }, shape, () => { blocked = true; return false; }, undefined, groups(G.PLAYER, G.STATIC | G.VEHICLE | G.TRAFFIC | G.INTERIOR));
      if (blocked) continue;
      this.body.setTranslation(spot, true);
      this.cur.copy(spot); this.prev.copy(spot);
      this.collider.setEnabled(true);
      car.occupied = false;
      this.car = null;
      this.vy = 0;
      this.heading = car.yaw() - Math.PI / 2;
      return true;
    }
    return false;
  }
}
