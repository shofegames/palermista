import * as THREE from 'three';

/** Render, escena, cámara, luces y bucle principal. */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly timer = new THREE.Timer();
  private updaters: ((dt: number, t: number) => void)[] = [];
  fps = 0;
  private frames = 0;
  private fpsT = 0;
  /** Punto que siguen las sombras (normalmente el jugador). */
  readonly focus = new THREE.Vector3();
  paused = false;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.15, 2500);
    this.scene.background = new THREE.Color(0xa9c6de);
    this.scene.fog = new THREE.Fog(0xb7cbd9, 250, 900);

    this.hemi = new THREE.HemisphereLight(0xcfe3f5, 0x8a8170, 1.05);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = -110; s.right = 110; s.top = 110; s.bottom = -110; s.near = 1; s.far = 600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    this.setSunAngle(0.95, 2.3);

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  /** Dirección del sol: elevación y azimut en radianes. */
  sunDir = new THREE.Vector3();
  setSunAngle(elev: number, azim: number) {
    this.sunDir.set(Math.cos(elev) * Math.sin(azim), Math.sin(elev), Math.cos(elev) * Math.cos(azim)).normalize();
  }

  onUpdate(fn: (dt: number, t: number) => void) { this.updaters.push(fn); }

  start() {
    this.renderer.setAnimationLoop((time) => this.tick(time));
  }

  /** Avanza un cuadro a mano (pruebas automáticas con la pestaña en segundo plano). */
  step(dt: number, render = true) {
    this.manualT += dt;
    for (const u of this.updaters) u(dt, this.manualT);
    if (render) this.renderFrame();
  }
  private manualT = 0;

  private renderFrame() {
    const step = 220 / 2048;
    const fx = Math.round(this.focus.x / step) * step, fz = Math.round(this.focus.z / step) * step;
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx + this.sunDir.x * 300, this.sunDir.y * 300, fz + this.sunDir.z * 300);
    this.renderer.render(this.scene, this.camera);
  }

  private tick(time: number) {
    this.timer.update(time);
    const dt = Math.min(0.05, this.timer.getDelta());
    const t = this.timer.getElapsed();
    if (!this.paused) for (const u of this.updaters) u(dt, t);
    // Las sombras siguen al foco, en pasos de un texel para que no tiemblen.
    this.renderFrame();
    this.frames++;
    if (t - this.fpsT >= 0.5) { this.fps = this.frames / (t - this.fpsT); this.frames = 0; this.fpsT = t; }
  }
}
