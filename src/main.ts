import * as THREE from 'three';
import { FreeCam } from './controls/freecam';
import { Engine } from './core/engine';
import { Input } from './core/input';
import { World } from './world/world';

async function main() {
  const app = document.getElementById('app')!;
  const engine = new Engine(app);
  const input = new Input(engine.renderer.domElement);
  const world = new World(engine.scene);
  await world.init();

  const [sx, sy] = world.index.spawn;
  const cam = engine.camera;
  cam.position.set(sx + 60, 45, -sy + 60);
  const freecam = new FreeCam(cam, input);
  freecam.lookAt(new THREE.Vector3(sx, 0, -sy));

  // ?cam=x,y,z,yaw,pitch para posicionar la cámara (capturas de prueba)
  const camParam = new URLSearchParams(location.search).get('cam');
  if (camParam) {
    const [x, y, z, yaw, pitch] = camParam.split(',').map(Number);
    cam.position.set(x, y, z);
    freecam.yaw = yaw ?? 0;
    freecam.pitch = pitch ?? -0.3;
  }

  await world.preload(cam.position);
  document.getElementById('loading')!.classList.add('hidden');

  engine.renderer.domElement.addEventListener('click', () => input.requestLock());

  const hudInfo = document.getElementById('hud-info')!;
  const hudStreet = document.getElementById('hud-street')!;
  let hudT = 0;
  engine.onUpdate((dt, t) => {
    freecam.update(dt);
    engine.focus.copy(cam.position);
    world.update(cam.position);
    if (t - hudT > 0.25) {
      hudT = t;
      const p: [number, number] = [cam.position.x, -cam.position.z];
      const st = world.nearestStreet(p);
      hudStreet.textContent = st && st.d < 25 ? st.edge.name : '';
      const info = engine.renderer.info;
      hudInfo.textContent =
        `${engine.fps.toFixed(0)} fps · ${info.render.calls} draw calls · ${(info.render.triangles / 1000).toFixed(0)}k tris\n` +
        `tiles: ${world.tiles.size}/${world.index.tiles.length}  pos: ${p[0].toFixed(0)}, ${p[1].toFixed(0)}\n` +
        `Click para mirar · WASD mover · Q/E bajar/subir · Shift rápido · rueda velocidad`;
    }
    input.endFrame();
  });
  engine.start();
  (window as unknown as { game: unknown }).game = { engine, world, freecam, THREE };
}

main().catch((e) => {
  console.error(e);
  document.querySelector('#loading .sub')!.textContent = 'Error al cargar: ' + (e as Error).message;
});
