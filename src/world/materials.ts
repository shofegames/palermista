import * as THREE from 'three';
import {
  asphaltTex, curbTex, facadeTex, grassTex, groundTex, medianeraTex, paintTex, roofTex, sidewalkTex,
} from '../core/textures';

export const CURB_H = 0.15;
export const FACADE_VARIANTS = 4;
export const GROUND_VARIANTS = 3;

export interface Materials {
  asphalt: THREE.Material;
  sidewalk: THREE.Material;
  curb: THREE.Material;
  grass: THREE.Material;
  grassFlat: THREE.Material;
  paint: THREE.Material;
  yellow: THREE.Material;
  facade: THREE.Material[];
  ground: THREE.Material[];
  medianera: THREE.Material;
  roof: THREE.Material;
  groundPlane: THREE.Material;
}

let mats: Materials | null = null;

export function getMaterials(): Materials {
  if (mats) return mats;
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...p });
  const decal = (p: THREE.MeshStandardMaterialParameters) => std({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...p });
  mats = {
    asphalt: std({ map: asphaltTex(), roughness: 0.95 }),
    sidewalk: std({ map: sidewalkTex(), roughness: 0.92 }),
    curb: std({ map: curbTex(), roughness: 0.9 }),
    grass: std({ map: grassTex(), roughness: 1 }),
    grassFlat: decal({ map: grassTex(), roughness: 1 }),
    paint: decal({ map: paintTex(), roughness: 0.7, color: 0xf4f4f0 }),
    yellow: decal({ map: paintTex(), roughness: 0.7, color: 0xf2c200 }),
    facade: Array.from({ length: FACADE_VARIANTS }, (_, i) => std({ map: facadeTex(i), vertexColors: true, roughness: 0.85 })),
    ground: Array.from({ length: GROUND_VARIANTS }, (_, i) => std({ map: groundTex(i), vertexColors: true, roughness: 0.8 })),
    medianera: std({ map: medianeraTex(), vertexColors: true, roughness: 0.95 }),
    roof: std({ map: roofTex(), roughness: 0.95 }),
    groundPlane: std({ color: 0x7d7a73, roughness: 1 }),
  };
  return mats;
}
