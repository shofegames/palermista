import * as THREE from 'three';
import type { V2 } from '../shared/geo';
import { distToPolyline } from '../shared/geom';
import type { NetEdge, Network, TileData, WorldIndex } from '../shared/types';
import { getMaterials } from './materials';
import { buildTileGroup, disposeGroup } from './tileMeshes';

export interface LoadedTile {
  key: string;
  data: TileData;
  group: THREE.Group;
}

type TileListener = (t: LoadedTile) => void;

/**
 * Mundo por tiles: carga los tiles cercanos a un punto y descarga los lejanos.
 * Agrandar el mapa es sumar tiles al índice: este código no cambia.
 */
export class World {
  index!: WorldIndex;
  network!: Network;
  readonly root = new THREE.Group();
  readonly tiles = new Map<string, LoadedTile>();
  private loading = new Set<string>();
  private onLoad: TileListener[] = [];
  private onUnload: TileListener[] = [];
  loadRadius = 520;
  unloadRadius = 760;

  constructor(private scene: THREE.Scene) {
    this.root.name = 'world';
    scene.add(this.root);
  }

  async init(base = 'world/') {
    const [idx, net] = await Promise.all([
      fetch(base + 'index.json').then((r) => r.json()),
      fetch(base + 'network.json').then((r) => r.json()),
    ]);
    this.index = idx;
    this.network = net;
    this.base = base;
    // Suelo de fondo para que no se vea el vacío más allá del mapa.
    const b = idx.bounds;
    const size = Math.max(b.maxX - b.minX, b.maxY - b.minY) + 3000;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), getMaterials().groundPlane);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set((b.minX + b.maxX) / 2, -0.04, -(b.minY + b.maxY) / 2);
    ground.receiveShadow = true;
    ground.name = 'suelo';
    this.scene.add(ground);
  }
  private base = 'world/';

  on(event: 'load' | 'unload', fn: TileListener) {
    (event === 'load' ? this.onLoad : this.onUnload).push(fn);
    if (event === 'load') for (const t of this.tiles.values()) fn(t);
  }

  /** Llamar cada tanto con la posición del jugador o de la cámara (coordenadas de Three). */
  update(pos: THREE.Vector3) {
    const S = this.index.tileSize;
    for (const ref of this.index.tiles) {
      const cx = (ref.tx + 0.5) * S, cz = (ref.tz + 0.5) * S;
      const d = Math.hypot(pos.x - cx, pos.z - cz) - S * 0.707;
      const loaded = this.tiles.has(ref.key);
      if (!loaded && d < this.loadRadius && !this.loading.has(ref.key) && this.loading.size < 3) this.load(ref.key);
      else if (loaded && d > this.unloadRadius) this.unload(ref.key);
    }
  }

  /** Carga todos los tiles a menos de `radius` y espera a que terminen. */
  async preload(pos: THREE.Vector3, radius = this.loadRadius) {
    const S = this.index.tileSize;
    const keys = this.index.tiles
      .filter((r) => Math.hypot(pos.x - (r.tx + 0.5) * S, pos.z - (r.tz + 0.5) * S) - S * 0.707 < radius)
      .map((r) => r.key);
    await Promise.all(keys.map((k) => this.load(k)));
  }

  private async load(key: string) {
    if (this.tiles.has(key) || this.loading.has(key)) return;
    this.loading.add(key);
    try {
      const data: TileData = await fetch(`${this.base}tiles/${key}.json`).then((r) => r.json());
      const group = buildTileGroup(data);
      group.updateMatrixWorld(true);
      this.root.add(group);
      const t = { key, data, group };
      this.tiles.set(key, t);
      for (const fn of this.onLoad) fn(t);
    } catch (e) {
      console.error('No se pudo cargar el tile', key, e);
    } finally {
      this.loading.delete(key);
    }
  }

  private unload(key: string) {
    const t = this.tiles.get(key);
    if (!t) return;
    for (const fn of this.onUnload) fn(t);
    this.root.remove(t.group);
    disposeGroup(t.group);
    this.tiles.delete(key);
  }

  /** Calle más cercana a un punto [este, norte]. */
  nearestStreet(p: V2): { edge: NetEdge; d: number } | null {
    let best: { edge: NetEdge; d: number } | null = null;
    for (const e of this.network.edges) {
      if (!e.name) continue;
      const r = distToPolyline(p, e.pts);
      if (!best || r.d < best.d) best = { edge: e, d: r.d };
    }
    return best;
  }
}
