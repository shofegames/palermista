import * as THREE from 'three';
import { rng } from '../shared/geom';

/** Persona low-poly hecha por código, con articulaciones para animar la caminata. */
export interface HumanLook {
  skin: number;
  hair: number;
  top: number;
  bottom: number;
  shoes: number;
  height: number; // metros
  build: number; // 0.85..1.2 ancho
  longHair: boolean;
  skirt: boolean;
}

export interface HumanRig {
  root: THREE.Group;
  body: THREE.Group; // se inclina
  hipL: THREE.Group; hipR: THREE.Group;
  kneeL: THREE.Group; kneeR: THREE.Group;
  shL: THREE.Group; shR: THREE.Group;
  elL: THREE.Group; elR: THREE.Group;
  head: THREE.Group;
  look: HumanLook;
}

const SKINS = [0xf1c9a5, 0xe0ac7e, 0xc68a5b, 0x9b6a43, 0x6e4a2f, 0xf5d7bc];
const HAIRS = [0x1d1510, 0x3b2516, 0x6b4a2b, 0xa57c48, 0x2a2a2a, 0x8a8a8a, 0xd9c28a, 0x5a2e1a];
const TOPS = [0x2f4f7f, 0xb33a3a, 0x3d7a4a, 0xe8e2d4, 0x222222, 0x7a5c9e, 0xd9a030, 0x6b8fb3, 0x9c4f6e, 0x4a4a52, 0xc96d3a, 0x88a9a0];
const BOTTOMS = [0x24304a, 0x1e1e22, 0x4c4235, 0x6b6f78, 0x2c3e66, 0x8a7a5e, 0x3a2f2a];
const SHOES = [0x1a1a1a, 0xf0f0f0, 0x5a3a22, 0x2b2b4a, 0x8a1c1c];

export function randomLook(seed: number): HumanLook {
  const r = rng(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const fem = r() < 0.5;
  return {
    skin: pick(SKINS), hair: pick(HAIRS), top: pick(TOPS), bottom: pick(BOTTOMS), shoes: pick(SHOES),
    height: (fem ? 1.6 : 1.72) + (r() - 0.5) * 0.18,
    build: 0.88 + r() * 0.3,
    longHair: fem ? r() < 0.75 : r() < 0.1,
    skirt: fem && r() < 0.25,
  };
}

const geoCache = new Map<string, THREE.BufferGeometry>();
function box(w: number, h: number, d: number) {
  const k = `b${w}|${h}|${d}`;
  let g = geoCache.get(k);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); geoCache.set(k, g); }
  return g;
}
const matCache = new Map<number, THREE.MeshStandardMaterial>();
function mat(c: number) {
  let m = matCache.get(c);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }); matCache.set(c, m); }
  return m;
}

function part(parent: THREE.Object3D, w: number, h: number, d: number, color: number, y: number, z = 0) {
  const m = new THREE.Mesh(box(w, h, d), mat(color));
  m.position.set(0, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** Arma la persona. El origen está entre los pies; mira hacia -Z. */
export function createHuman(look: HumanLook): HumanRig {
  const s = look.height / 1.75;
  const bw = look.build;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const legLen = 0.86 * s, thigh = legLen * 0.5, shin = legLen * 0.5;
  const hipY = legLen + 0.06 * s;

  // piernas
  const mkLeg = (x: number) => {
    const hip = new THREE.Group(); hip.position.set(x * bw, hipY, 0); body.add(hip);
    part(hip, 0.15 * bw, thigh, 0.17, look.skirt ? look.skin : look.bottom, -thigh / 2);
    const knee = new THREE.Group(); knee.position.set(0, -thigh, 0); hip.add(knee);
    part(knee, 0.13 * bw, shin, 0.15, look.skirt ? look.skin : look.bottom, -shin / 2);
    part(knee, 0.14 * bw, 0.08, 0.26, look.shoes, -shin - 0.02, -0.05);
    return [hip, knee] as const;
  };
  const [hipL, kneeL] = mkLeg(-0.1);
  const [hipR, kneeR] = mkLeg(0.1);
  // torso
  const torsoH = 0.58 * s;
  part(body, 0.38 * bw, 0.16 * s, 0.22, look.skirt ? look.bottom : look.bottom, hipY + 0.02);
  if (look.skirt) part(body, 0.44 * bw, 0.32 * s, 0.3, look.bottom, hipY - 0.12 * s);
  part(body, 0.42 * bw, torsoH, 0.24, look.top, hipY + 0.08 * s + torsoH / 2);
  const shY = hipY + 0.08 * s + torsoH - 0.04;
  // brazos
  const armLen = 0.62 * s;
  const mkArm = (x: number) => {
    const sh = new THREE.Group(); sh.position.set(x * (0.26 * bw), shY, 0); body.add(sh);
    part(sh, 0.11, armLen * 0.5, 0.12, look.top, -armLen * 0.25);
    const el = new THREE.Group(); el.position.set(0, -armLen * 0.5, 0); sh.add(el);
    part(el, 0.1, armLen * 0.42, 0.11, look.skin, -armLen * 0.21);
    part(el, 0.09, 0.09, 0.1, look.skin, -armLen * 0.46);
    return [sh, el] as const;
  };
  const [shL, elL] = mkArm(-1);
  const [shR, elR] = mkArm(1);
  // cabeza
  const head = new THREE.Group(); head.position.set(0, shY + 0.04, 0); body.add(head);
  part(head, 0.1, 0.08, 0.1, look.skin, 0.03);
  part(head, 0.21, 0.25 * s, 0.23, look.skin, 0.17 * s);
  part(head, 0.23, 0.08, 0.25, look.hair, 0.29 * s, 0.01);
  if (look.longHair) part(head, 0.23, 0.26 * s, 0.07, look.hair, 0.16 * s, 0.12);
  else part(head, 0.22, 0.12, 0.05, look.hair, 0.22 * s, 0.11);
  // ojos (mirando a -Z)
  part(head, 0.035, 0.025, 0.01, 0x1a1a1a, 0.19 * s, -0.118).position.x = -0.05;
  part(head, 0.035, 0.025, 0.01, 0x1a1a1a, 0.19 * s, -0.118).position.x = 0.05;
  return { root, body, hipL, hipR, kneeL, kneeR, shL, shR, elL, elR, head, look };
}

/** Pose de caminata/carrera. phase en radianes, amp 0 (quieto) a 1 (corriendo). */
export function animateHuman(r: HumanRig, phase: number, amp: number, airborne = false) {
  const sw = Math.sin(phase);
  const legA = 0.55 * amp + 0.05 * Math.sign(amp);
  if (airborne) {
    r.hipL.rotation.x = 0.6; r.hipR.rotation.x = -0.2; r.kneeL.rotation.x = -1.0; r.kneeR.rotation.x = -0.5;
    r.shL.rotation.x = 2.6; r.shR.rotation.x = 2.4; r.elL.rotation.x = 0.3; r.elR.rotation.x = 0.3;
    return;
  }
  r.hipL.rotation.x = sw * legA;
  r.hipR.rotation.x = -sw * legA;
  r.kneeL.rotation.x = -Math.max(0, -Math.cos(phase)) * legA * 1.6;
  r.kneeR.rotation.x = -Math.max(0, Math.cos(phase)) * legA * 1.6;
  r.shL.rotation.x = -sw * legA * 0.9;
  r.shR.rotation.x = sw * legA * 0.9;
  r.elL.rotation.x = 0.25 + amp * 0.9;
  r.elR.rotation.x = 0.25 + amp * 0.9;
  r.body.rotation.x = -0.12 * amp * amp;
  r.body.position.y = Math.abs(Math.cos(phase)) * 0.04 * amp;
}
