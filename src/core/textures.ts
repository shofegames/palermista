import * as THREE from 'three';
import { rng } from '../shared/geom';

/** Texturas generadas por código (sin imágenes externas). */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

function tex(c: HTMLCanvasElement, repeat = true, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, seed: number, size = 1) {
  const r = rng(seed);
  for (let i = 0; i < (w * h) / (size * size) * 0.5; i++) {
    const v = (r() - 0.5) * amount;
    ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    ctx.fillRect(r() * w, r() * h, size, size);
  }
}

const cache = new Map<string, THREE.Texture>();
function cached(key: string, make: () => THREE.Texture): THREE.Texture {
  let t = cache.get(key);
  if (!t) { t = make(); cache.set(key, t); }
  return t;
}

/** Asfalto porteño gastado. UV en metros / 4. */
export const asphaltTex = () => cached('asphalt', () => {
  const [c, x] = canvas(512, 512);
  x.fillStyle = '#4a4c4f'; x.fillRect(0, 0, 512, 512);
  noise(x, 512, 512, 0.16, 1, 2);
  noise(x, 512, 512, 0.1, 2, 1);
  const r = rng(7);
  // parches y grietas
  for (let i = 0; i < 6; i++) {
    x.fillStyle = `rgba(30,30,32,${0.05 + r() * 0.06})`;
    x.beginPath(); x.ellipse(r() * 512, r() * 512, 20 + r() * 60, 10 + r() * 40, r() * 3, 0, 7); x.fill();
  }
  x.strokeStyle = 'rgba(20,20,20,0.35)'; x.lineWidth = 1;
  for (let i = 0; i < 10; i++) {
    x.beginPath(); let px = r() * 512, py = r() * 512; x.moveTo(px, py);
    for (let k = 0; k < 8; k++) { px += (r() - 0.5) * 40; py += (r() - 0.5) * 40; x.lineTo(px, py); }
    x.stroke();
  }
  return tex(c);
});

/** Vereda de baldosas grises de 40 cm con vainillas (UV en metros / 1.6 → 4×4 baldosas). */
export const sidewalkTex = () => cached('sidewalk', () => {
  const [c, x] = canvas(512, 512);
  const r = rng(11);
  const n = 4, s = 512 / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const v = 168 + Math.floor(r() * 18);
    x.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
    x.fillRect(i * s, j * s, s, s);
    // 9 panes (cuadraditos en relieve) típicos de la baldosa porteña
    x.fillStyle = 'rgba(0,0,0,0.07)';
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      x.fillRect(i * s + 8 + a * (s - 16) / 3 + 3, j * s + 8 + b * (s - 16) / 3 + 3, (s - 16) / 3 - 6, (s - 16) / 3 - 6);
    }
  }
  x.strokeStyle = 'rgba(70,65,60,0.55)'; x.lineWidth = 3;
  for (let i = 0; i <= n; i++) {
    x.beginPath(); x.moveTo(i * s, 0); x.lineTo(i * s, 512); x.stroke();
    x.beginPath(); x.moveTo(0, i * s); x.lineTo(512, i * s); x.stroke();
  }
  noise(x, 512, 512, 0.12, 12, 2);
  // manchas y alguna baldosa floja más oscura
  for (let i = 0; i < 3; i++) {
    x.fillStyle = `rgba(60,55,50,${0.08 + r() * 0.1})`;
    x.fillRect(Math.floor(r() * n) * s, Math.floor(r() * n) * s, s, s);
  }
  return tex(c);
});

/** Hormigón del cordón. */
export const curbTex = () => cached('curb', () => {
  const [c, x] = canvas(128, 128);
  x.fillStyle = '#a9a7a1'; x.fillRect(0, 0, 128, 128);
  noise(x, 128, 128, 0.2, 21, 1);
  return tex(c);
});

export const grassTex = () => cached('grass', () => {
  const [c, x] = canvas(256, 256);
  x.fillStyle = '#5d7f3a'; x.fillRect(0, 0, 256, 256);
  const r = rng(31);
  for (let i = 0; i < 5000; i++) {
    const g = 90 + r() * 70;
    x.fillStyle = `rgba(${g * 0.6},${g},${g * 0.35},0.5)`;
    x.fillRect(r() * 256, r() * 256, 1, 2 + r() * 3);
  }
  for (let i = 0; i < 8; i++) {
    x.fillStyle = 'rgba(120,100,60,0.18)';
    x.beginPath(); x.ellipse(r() * 256, r() * 256, 10 + r() * 30, 6 + r() * 20, r() * 3, 0, 7); x.fill();
  }
  return tex(c);
});

/** Pintura vial blanca un poco gastada. */
export const paintTex = () => cached('paint', () => {
  const [c, x] = canvas(64, 256);
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 64, 256);
  const r = rng(41);
  for (let i = 0; i < 900; i++) {
    x.fillStyle = `rgba(80,80,80,${r() * 0.6})`;
    x.fillRect(r() * 64, r() * 256, 1 + r() * 3, 1 + r() * 3);
  }
  return tex(c);
});

/**
 * Un módulo de fachada: un piso de ancho de una ventana. UV (0..1, 0..1).
 * Pared blanca (se tiñe con el color de vértice) con ventana, marco, persiana y balcón.
 */
export const facadeTex = (variant: number) => cached('facade' + variant, () => {
  const [c, x] = canvas(256, 256);
  const r = rng(100 + variant);
  x.fillStyle = '#f2f0ea'; x.fillRect(0, 0, 256, 256);
  noise(x, 256, 256, 0.07, 101 + variant, 2);
  // líneas de losa
  x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(0, 0, 256, 6);
  const wx = variant === 2 ? 30 : 52, ww = variant === 2 ? 196 : 152;
  const wy = 46, wh = variant === 1 ? 150 : 140;
  // vano oscuro
  x.fillStyle = '#2b3238'; x.fillRect(wx, wy, ww, wh);
  // vidrio con reflejo del cielo
  const grd = x.createLinearGradient(wx, wy, wx + ww, wy + wh);
  grd.addColorStop(0, '#6f8aa0'); grd.addColorStop(0.5, '#3c4f60'); grd.addColorStop(1, '#5c7488');
  x.fillStyle = grd; x.fillRect(wx + 6, wy + 6, ww - 12, wh - 12);
  // persiana de enrollar a medio bajar (muy porteño)
  const blind = (0.15 + r() * 0.5) * wh;
  x.fillStyle = variant === 1 ? '#c9c3b5' : '#8a8478';
  x.fillRect(wx + 4, wy + 4, ww - 8, blind);
  x.fillStyle = 'rgba(0,0,0,0.18)';
  for (let yy = wy + 8; yy < wy + blind; yy += 6) x.fillRect(wx + 4, yy, ww - 8, 1);
  // marco y parante central
  x.strokeStyle = '#d9d6cf'; x.lineWidth = 5; x.strokeRect(wx + 3, wy + 3, ww - 6, wh - 6);
  x.fillStyle = '#d9d6cf'; x.fillRect(wx + ww / 2 - 2, wy + blind, 4, wh - blind);
  // balcón con baranda
  if (variant !== 3) {
    x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(wx - 16, wy + wh + 2, ww + 32, 10);
    x.fillStyle = '#e8e6e0'; x.fillRect(wx - 16, wy + wh - 4, ww + 32, 8);
    x.strokeStyle = '#3a3a3a'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(wx - 14, wy + wh - 50); x.lineTo(wx + ww + 14, wy + wh - 50); x.stroke();
    for (let xx = wx - 14; xx <= wx + ww + 14; xx += 9) { x.beginPath(); x.moveTo(xx, wy + wh - 50); x.lineTo(xx, wy + wh - 4); x.stroke(); }
  } else {
    x.fillStyle = '#d6d2c8'; x.fillRect(wx - 6, wy + wh - 2, ww + 12, 8);
  }
  return tex(c);
});

/** Planta baja: locales con vidriera y cortina metálica, o puerta de edificio. UV (0..1, 0..1) = un módulo de ~4 m. */
export const groundTex = (variant: number) => cached('ground' + variant, () => {
  const [c, x] = canvas(256, 256);
  const r = rng(200 + variant);
  x.fillStyle = '#dcd8ce'; x.fillRect(0, 0, 256, 256);
  noise(x, 256, 256, 0.08, 201 + variant, 2);
  // zócalo
  x.fillStyle = '#6b665e'; x.fillRect(0, 236, 256, 20);
  if (variant === 0 || variant === 1) {
    // local: vidriera + marquesina
    x.fillStyle = '#20262b'; x.fillRect(18, 60, 220, 176);
    const grd = x.createLinearGradient(0, 60, 0, 236);
    grd.addColorStop(0, '#7f97a8'); grd.addColorStop(1, '#31404c');
    x.fillStyle = grd; x.fillRect(24, 66, 208, 168);
    if (variant === 1) {
      // cortina metálica bajada hasta la mitad
      const h = 60 + r() * 80;
      x.fillStyle = '#8d9196'; x.fillRect(20, 62, 216, h);
      x.fillStyle = 'rgba(0,0,0,0.25)';
      for (let yy = 66; yy < 62 + h; yy += 5) x.fillRect(20, yy, 216, 1);
    }
    x.fillStyle = '#3d3d3d'; x.fillRect(122, 66, 6, 170);
    // marquesina / cartel
    const hue = Math.floor(r() * 360);
    x.fillStyle = `hsl(${hue},45%,38%)`; x.fillRect(10, 22, 236, 32);
    x.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 7; i++) x.fillRect(30 + i * 28, 33, 18, 10);
  } else {
    // puerta de edificio de departamentos
    x.fillStyle = '#5a4632'; x.fillRect(80, 40, 96, 196);
    x.fillStyle = '#2a3a46'; x.fillRect(90, 52, 34, 120); x.fillRect(132, 52, 34, 120);
    x.strokeStyle = '#b9a173'; x.lineWidth = 3; x.strokeRect(80, 40, 96, 196);
    x.fillStyle = '#cfc7b4'; x.fillRect(190, 120, 14, 22); // portero eléctrico
    // ventanita
    x.fillStyle = '#2b3238'; x.fillRect(12, 70, 50, 90); x.fillRect(206, 70, 40, 90);
  }
  return tex(c);
});

/** Medianera: pared ciega con revoque gastado. UV en metros / 6. */
export const medianeraTex = () => cached('medianera', () => {
  const [c, x] = canvas(256, 256);
  x.fillStyle = '#c4bcad'; x.fillRect(0, 0, 256, 256);
  noise(x, 256, 256, 0.12, 301, 3);
  const r = rng(302);
  for (let i = 0; i < 10; i++) {
    x.fillStyle = `rgba(90,80,60,${0.04 + r() * 0.08})`;
    const px = r() * 256;
    x.fillRect(px, r() * 100, 8 + r() * 30, 80 + r() * 160); // chorreaduras
  }
  x.fillStyle = 'rgba(0,0,0,0.06)';
  for (let yy = 0; yy < 256; yy += 43) x.fillRect(0, yy, 256, 2);
  return tex(c);
});

/** Azotea: membrana / baldosa cerámica. UV en metros / 4. */
export const roofTex = () => cached('roof', () => {
  const [c, x] = canvas(256, 256);
  x.fillStyle = '#8e8a84'; x.fillRect(0, 0, 256, 256);
  x.strokeStyle = 'rgba(0,0,0,0.12)'; x.lineWidth = 2;
  for (let i = 0; i <= 256; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.stroke(); x.beginPath(); x.moveTo(0, i); x.lineTo(256, i); x.stroke(); }
  noise(x, 256, 256, 0.15, 401, 2);
  return tex(c);
});
