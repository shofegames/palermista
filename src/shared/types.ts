import type { V2 } from './geo';

/** Todas las coordenadas 2D son [este, norte] en metros desde el origen fijo (ver geo.ts). */

export interface ZoneInfo {
  id: string;
  nombre: string;
  poligono: V2[];
}

export interface TileRef {
  key: string;
  tx: number;
  tz: number;
  /** Cantidad de edificios (para estadísticas). */
  n: number;
}

export interface WorldIndex {
  version: number;
  generado: string;
  tileSize: number;
  origin: { lat: number; lon: number };
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  zones: ZoneInfo[];
  tiles: TileRef[];
  atribucion: string[];
  /** Punto de aparición del jugador. */
  spawn: V2;
}

export type LevelsSource = 'catastro' | 'osm' | 'estimado';

export interface Building {
  id: string;
  poly: V2[]; // antihorario
  /** Altura total en metros. */
  h: number;
  levels: number;
  levelsSource: LevelsSource;
  kind: string;
  core: boolean;
  addr?: string;
  smp?: string;
  name?: string;
  /** Lados del polígono que dan a la calle (índice i = lado i → i+1). */
  front?: number[];
}

export interface Block {
  id: string;
  /** Borde del cordón (vereda elevada). */
  curb: V2[];
  core: boolean;
  park?: boolean;
}

export interface Area {
  id: string;
  kind: 'park' | 'garden' | 'grass' | 'playground' | 'pitch' | 'plaza';
  poly: V2[];
  name?: string;
  /** Si no está dentro de una manzana, se dibuja con su propio cordón. */
  standalone: boolean;
}

export interface Crosswalk {
  /** Centro de la senda. */
  c: V2;
  /** Dirección de la calle (la senda la cruza de lado a lado). */
  dir: V2;
  /** Largo de la senda (ancho de la calzada). */
  w: number;
  /** Profundidad (ancho de las franjas). */
  d: number;
  /** Desplazamiento lateral del centro de la calzada respecto de c. */
  node: number;
  edge: number;
}

export interface RoadMark {
  pts: V2[];
  kind: 'dash' | 'double-yellow' | 'solid' | 'stop' | 'bus';
}

export interface Tree {
  p: V2;
  species: 'platano' | 'jacaranda' | 'fresno' | 'tilo' | 'palo-borracho' | 'tipa' | 'generico';
  h: number;
}

export interface Poi {
  id: string;
  p: V2;
  kind: string; // shop=..., amenity=...
  name?: string;
  addr?: string;
  tags: Record<string, string>;
}

export interface Prop {
  p: V2;
  kind: 'lamp' | 'bench' | 'bin' | 'container' | 'bus-stop' | 'subway-entrance' | 'signal' | 'bike' | 'kiosk' | 'hydrant' | 'sign';
  rot?: number;
  data?: Record<string, string | number | boolean>;
}

export interface TileData {
  key: string;
  tx: number;
  tz: number;
  buildings: Building[];
  blocks: Block[];
  areas: Area[];
  asphalt: V2[][];
  crosswalks: Crosswalk[];
  marks: RoadMark[];
  trees: Tree[];
  pois: Poi[];
  props: Prop[];
}

// ---------- Red (tránsito, peatones, transporte) ----------

export interface NetNode {
  id: number;
  p: V2;
  /** ¿Cruce con semáforo? */
  signal: boolean;
  /** Grado en el grafo vehicular. */
  deg: number;
  /** Nodo en el borde del mundo (los autos entran y salen por acá). */
  border: boolean;
}

export interface NetEdge {
  id: number;
  a: number;
  b: number;
  pts: V2[];
  name: string;
  highway: string;
  /** 1 = solo a→b, -1 = solo b→a, 0 = doble mano. */
  oneway: 0 | 1 | -1;
  lanesFwd: number;
  lanesBwd: number;
  /** Distancia del eje al cordón izquierdo / derecho (según el sentido a→b). */
  curbL: number;
  curbR: number;
  /** Estacionamiento permitido a la izquierda / derecha (sentido a→b). */
  parkL: boolean;
  parkR: boolean;
  /** Carril exclusivo de colectivos a la derecha. */
  busLane: boolean;
  maxspeed: number;
  /** Distancia libre al cruce en cada punta (dónde termina la senda). */
  boxA: number;
  boxB: number;
  len: number;
}

export interface Network {
  nodes: NetNode[];
  edges: NetEdge[];
}
