import * as THREE from 'three';
import type { Input } from '../core/input';
import { G, groups, RAPIER, type Physics } from '../physics/physics';
import { createCarMesh, type CarType } from './carModel';

/**
 * Auto manejable con el vehículo de Rapier (suspensión por rayos).
 * Eje local: +X adelante, +Z derecha.
 */
export class DrivableCar {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly ctrl: RAPIER.DynamicRayCastVehicleController;
  readonly mesh: THREE.Group;
  private wheels: THREE.Mesh[];
  readonly type: CarType;
  private steer = 0;
  occupied = false;
  /** Posición/rotación del paso anterior y actual, para interpolar. */
  private prevPos = new THREE.Vector3();
  private prevRot = new THREE.Quaternion();
  private curPos = new THREE.Vector3();
  private curRot = new THREE.Quaternion();
  speedKmh = 0;
  private spinAngle = [0, 0, 0, 0];

  constructor(phys: Physics, scene: THREE.Scene, type: CarType, color: number, pos: THREE.Vector3, yaw: number) {
    this.type = type;
    const { root, wheels, spec } = createCarMesh(type, color);
    this.mesh = root;
    this.wheels = wheels;
    scene.add(root);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.body = phys.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y + 0.05, pos.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setCcdEnabled(true)
        .setCanSleep(false)
        .enabledRotations(false, true, false) // ciudad plana: sin vuelcos
        .setLinearDamping(0.05)
        .setAngularDamping(0.6),
    );
    // Carrocería: caja desde 0.28 m (para no tocar el cordón de 15 cm con el piso) hasta casi el techo.
    const hy = (spec.height - 0.28 - 0.1) / 2;
    this.collider = phys.world.createCollider(
      RAPIER.ColliderDesc.cuboid(spec.length / 2 - 0.05, hy, spec.width / 2 - 0.02)
        .setTranslation(0, 0.28 + hy, 0)
        .setMassProperties(1200, { x: 0, y: 0.42, z: 0 }, { x: 430, y: 2300, z: 2100 }, { x: 0, y: 0, z: 0, w: 1 })
        .setFriction(0.5)
        .setRestitution(0.1)
        .setCollisionGroups(groups(G.VEHICLE, G.STATIC | G.CURB | G.PLAYER | G.VEHICLE | G.PED | G.TRAFFIC))
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      this.body,
    );
    this.ctrl = phys.world.createVehicleController(this.body);
    const rest = 0.22;
    for (const [x, z] of [[spec.wheelBase / 2, -spec.track / 2], [spec.wheelBase / 2, spec.track / 2], [-spec.wheelBase / 2, -spec.track / 2], [-spec.wheelBase / 2, spec.track / 2]]) {
      this.ctrl.addWheel({ x, y: spec.wheelRadius + rest, z }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, rest, spec.wheelRadius);
    }
    for (let i = 0; i < 4; i++) {
      this.ctrl.setWheelSuspensionStiffness(i, 30);
      this.ctrl.setWheelSuspensionCompression(i, 2.4);
      this.ctrl.setWheelSuspensionRelaxation(i, 3.0);
      this.ctrl.setWheelFrictionSlip(i, 2.2);
      this.ctrl.setWheelMaxSuspensionTravel(i, 0.25);
      this.ctrl.setWheelMaxSuspensionForce(i, 20000);
      this.ctrl.setWheelSideFrictionStiffness(i, 1.0);
    }
    this.snapshot();
    this.snapshot();
  }

  /** Control desde el teclado (si está ocupado) y paso de física. */
  preStep(dt: number, input: Input | null) {
    let throttle = 0, brake = 0, steerIn = 0, hand = false;
    const v = this.body.linvel();
    const fwd = this.forward();
    const vf = v.x * fwd.x + v.y * fwd.y + v.z * fwd.z;
    if (input && this.occupied) {
      const up = input.isDown('KeyW') || input.isDown('ArrowUp');
      const down = input.isDown('KeyS') || input.isDown('ArrowDown');
      steerIn = input.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);
      hand = input.isDown('Space');
      if (up) { if (vf < -0.5) brake = 1; else throttle = 1; }
      if (down) { if (vf > 0.5) brake = 1; else throttle = -0.55; }
    } else {
      brake = 1.6; // freno de mano puesto: cuesta empujarlo
    }
    const maxSteer = 0.6 * (1 - Math.min(0.6, Math.abs(vf) / 30));
    this.steer += (steerIn * maxSteer - this.steer) * Math.min(1, dt * 6);
    const speedCap = throttle > 0 ? (vf < 25 ? 1 : 0) : 1; // ~90 km/h
    const engine = throttle * 2600 * speedCap;
    for (let i = 0; i < 4; i++) {
      this.ctrl.setWheelSteering(i, i < 2 ? this.steer : 0);
      this.ctrl.setWheelEngineForce(i, i >= 2 ? engine : 0);
      this.ctrl.setWheelBrake(i, brake * 45 + (hand && i >= 2 ? 80 : 0));
    }
    this.ctrl.updateVehicle(dt, undefined, groups(0xffff, G.STATIC));
    this.speedKmh = Math.abs(vf) * 3.6;
  }

  snapshot() {
    this.prevPos.copy(this.curPos);
    this.prevRot.copy(this.curRot);
    const t = this.body.translation(), r = this.body.rotation();
    this.curPos.set(t.x, t.y, t.z);
    this.curRot.set(r.x, r.y, r.z, r.w);
  }

  /** Actualiza la malla interpolando entre pasos de física. */
  sync(alpha: number, dt: number) {
    this.mesh.position.lerpVectors(this.prevPos, this.curPos, alpha);
    this.mesh.quaternion.slerpQuaternions(this.prevRot, this.curRot, alpha);
    for (let i = 0; i < 4; i++) {
      const c = this.ctrl.wheelChassisConnectionPointCs(i)!;
      const susp = this.ctrl.wheelSuspensionLength(i) ?? 0.22;
      const w = this.wheels[i];
      w.position.set(c.x, c.y - susp, c.z);
      this.spinAngle[i] -= (this.speedKmh / 3.6) * dt / 0.31 * Math.sign(this.forwardSpeed());
      w.rotation.set(0, i < 2 ? this.steer : 0, this.spinAngle[i], 'YXZ');
    }
  }

  forward(): THREE.Vector3 {
    const r = this.body.rotation();
    return new THREE.Vector3(1, 0, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
  }

  forwardSpeed(): number {
    const v = this.body.linvel(), f = this.forward();
    return v.x * f.x + v.y * f.y + v.z * f.z;
  }

  position(): THREE.Vector3 {
    const t = this.body.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  yaw(): number {
    const f = this.forward();
    return Math.atan2(-f.z, f.x);
  }

  /** Lado izquierdo (puerta del conductor en Argentina). */
  left(): THREE.Vector3 {
    const r = this.body.rotation();
    return new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
  }
}
