import * as THREE from 'three';
import { FreeCam } from './controls/freecam';
import { Engine } from './core/engine';
import { Input } from './core/input';
import { initPhysics, Physics } from './physics/physics';
import { ThirdPersonCamera } from './player/camera';
import { Player } from './player/player';
import type { V2 } from './shared/geo';
import { distToPolyline, sampleAt } from './shared/geom';
import { laneLayout } from './shared/lanes';
import { Minimap } from './ui/minimap';
import { CAR_PAINTS, type CarType } from './vehicles/carModel';
import { DrivableCar } from './vehicles/drivable';
import { World } from './world/world';

export type Mode = 'walk' | 'drive' | 'free';

export class Game {
  engine!: Engine;
  input!: Input;
  world!: World;
  phys!: Physics;
  player!: Player;
  tpc!: ThirdPersonCamera;
  freecam!: FreeCam;
  minimap!: Minimap;
  cars: DrivableCar[] = [];
  mode: Mode = 'walk';
  private hud = {
    info: document.getElementById('hud-info')!,
    street: document.getElementById('hud-street')!,
    prompt: document.getElementById('hud-prompt')!,
    speed: document.getElementById('hud-speed')!,
  };
  private hudT = 0;
  debug = new URLSearchParams(location.search).has('debug');

  async init() {
    const app = document.getElementById('app')!;
    this.engine = new Engine(app);
    this.input = new Input(this.engine.renderer.domElement);
    await initPhysics();
    this.phys = new Physics();
    this.world = new World(this.engine.scene);
    await this.world.init();
    this.phys.addBounds(this.world.index.bounds);
    this.minimap = new Minimap(this.world.index, this.world.network);
    this.world.on('load', (t) => { this.phys.addTile(t.data); this.minimap.addTile(t.data); });
    this.world.on('unload', (t) => this.phys.removeTile(t.key));

    const [sx, sy] = this.world.index.spawn;
    const spawn = new THREE.Vector3(sx, 0.15, -sy);
    await this.world.preload(spawn);
    this.player = new Player(this.phys, this.engine.scene, spawn);
    this.tpc = new ThirdPersonCamera(this.engine.camera, this.input, this.phys);
    this.freecam = new FreeCam(this.engine.camera, this.input);
    this.spawnParkedDrivables([sx, sy], 4);
    // ?cam=x,y,z,yaw,pitch → arranca en cámara libre en esa vista
    const cam = new URLSearchParams(location.search).get('cam');
    if (cam) {
      const [x, y, z, yaw, pitch] = cam.split(',').map(Number);
      this.engine.camera.position.set(x, y, z);
      this.freecam.yaw = yaw || 0; this.freecam.pitch = pitch || 0;
      this.mode = 'free';
    }

    this.phys.onPreStep((dt) => {
      this.player.preStep(dt);
      for (const c of this.cars) c.preStep(dt, this.player.car === c ? this.input : null);
    });
    this.phys.onPostStep(() => {
      this.player.postStep();
      for (const c of this.cars) c.snapshot();
    });

    this.engine.renderer.domElement.addEventListener('click', () => this.input.requestLock());
    this.engine.onUpdate((dt, t) => this.update(dt, t));
    document.getElementById('loading')!.classList.add('hidden');
    this.engine.start();
  }

  /** Estaciona autos manejables en los carriles de estacionamiento cerca de un punto. */
  spawnParkedDrivables(near: V2, n: number) {
    const types: CarType[] = ['sedan', 'taxi', 'hatch', 'suv', 'van'];
    const spots: { p: V2; dir: V2; d: number }[] = [];
    for (const e of this.world.network.edges) {
      const lanes = laneLayout(e).filter((l) => l.kind === 'park');
      if (!lanes.length) continue;
      const r = distToPolyline(near, e.pts);
      if (r.d > 90) continue;
      for (const l of lanes) {
        for (let s = e.boxA + 10; s < e.len - e.boxB - 10; s += 14) {
          const { p, dir } = sampleAt(e.pts, s);
          const n: V2 = [-dir[1], dir[0]];
          // en calles de una mano el auto mira hacia donde circula el tránsito
          const fdir: V2 = e.oneway === -1 ? [-dir[0], -dir[1]] : dir;
          spots.push({ p: [p[0] + n[0] * l.off, p[1] + n[1] * l.off], dir: fdir, d: Math.hypot(p[0] - near[0], p[1] - near[1]) });
        }
      }
    }
    spots.sort((a, b) => a.d - b.d);
    for (let i = 0; i < Math.min(n, spots.length); i++) {
      const s = spots[i * 2] ?? spots[i];
      const yaw = Math.atan2(s.dir[1], s.dir[0]);
      this.cars.push(new DrivableCar(this.phys, this.engine.scene, types[i % types.length], CAR_PAINTS[(i * 5) % CAR_PAINTS.length], new THREE.Vector3(s.p[0], 0, -s.p[1]), yaw));
    }
  }

  private nearestCar(maxD: number): DrivableCar | null {
    const p = this.player.feet();
    let best: DrivableCar | null = null, bd = maxD;
    for (const c of this.cars) {
      const d = c.position().setY(p.y).distanceTo(p);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  private update(dt: number, t: number) {
    const i = this.input;
    if (i.wasPressed('F9')) {
      this.mode = this.mode === 'free' ? (this.player.car ? 'drive' : 'walk') : 'free';
      this.freecam.yaw = this.tpc.yaw; this.freecam.pitch = this.tpc.pitch;
    }
    // subir / bajar del auto
    let near: DrivableCar | null = null;
    if (this.mode !== 'free') {
      if (this.player.car) {
        if (i.wasPressed('KeyF') && Math.abs(this.player.car.forwardSpeed()) < 4 && this.player.exitCar()) this.mode = 'walk';
      } else {
        near = this.nearestCar(3.6);
        if (near && i.wasPressed('KeyF')) { this.player.enterCar(near); this.mode = 'drive'; near = null; }
      }
    }
    if (this.mode === 'walk') this.player.update(dt, i, this.tpc.yaw);
    this.phys.update(this.engine.paused ? 0 : dt);
    const alpha = this.phys.alpha;
    for (const c of this.cars) c.sync(alpha, dt);
    this.player.sync(alpha, dt);

    // cámara
    if (this.mode === 'free') this.freecam.update(dt);
    else if (this.player.car) {
      const car = this.player.car;
      const f = car.forward();
      this.tpc.update(dt, car.mesh.position, { dist: 7.5, height: 1.9, followYaw: Math.atan2(-f.x, -f.z) });
    } else {
      this.tpc.update(dt, this.player.rig.root.position, { dist: 4.2, height: 1.55 });
    }
    const focus = this.player.car ? this.player.car.mesh.position : this.player.rig.root.position;
    this.engine.focus.copy(this.mode === 'free' ? this.engine.camera.position : focus);
    this.world.update(this.mode === 'free' ? this.engine.camera.position : focus);

    // HUD
    const p: V2 = [focus.x, -focus.z];
    const camYaw = this.mode === 'free' ? this.freecam.yaw : this.tpc.yaw;
    this.minimap.draw(p, camYaw, this.player.car ? Math.atan2(-this.player.car.forward().x, -this.player.car.forward().z) : this.player.heading);
    this.hud.prompt.style.display = near ? 'block' : 'none';
    if (near) this.hud.prompt.textContent = 'F  subir al auto';
    if (this.player.car) this.hud.speed.innerHTML = `${this.player.car.speedKmh.toFixed(0)}<small>km/h</small>`;
    else this.hud.speed.textContent = '';
    if (t - this.hudT > 0.25) {
      this.hudT = t;
      const st = this.world.nearestStreet(p);
      this.hud.street.textContent = st && st.d < 30 ? st.edge.name : '';
      const info = this.engine.renderer.info;
      this.hud.info.textContent = this.debug
        ? `${this.engine.fps.toFixed(0)} fps · ${info.render.calls} draw calls · ${(info.render.triangles / 1000).toFixed(0)}k tris\n` +
          `tiles: ${this.world.tiles.size}/${this.world.index.tiles.length}  pos: ${p[0].toFixed(1)}, ${p[1].toFixed(1)}  modo: ${this.mode}`
        : `${this.engine.fps.toFixed(0)} fps`;
    }
    i.endFrame();
  }
}
