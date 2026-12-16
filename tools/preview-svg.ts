/** Dibuja un plano 2D (SVG) del mundo generado, para revisar la geometría. Uso: npx tsx tools/preview-svg.ts */
import fs from 'node:fs';
import path from 'node:path';
import type { Network, TileData, WorldIndex } from '../src/shared/types';
import { ROOT } from './lib/osm';

const W = path.join(ROOT, 'public', 'world');
const index: WorldIndex = JSON.parse(fs.readFileSync(path.join(W, 'index.json'), 'utf8'));
const net: Network = JSON.parse(fs.readFileSync(path.join(W, 'network.json'), 'utf8'));
const tiles: TileData[] = index.tiles.map((t) => JSON.parse(fs.readFileSync(path.join(W, 'tiles', `${t.key}.json`), 'utf8')));
const b = index.bounds;
const pad = 20;
const sx = (x: number) => (x - b.minX + pad).toFixed(1);
const sy = (y: number) => (b.maxY - y + pad).toFixed(1);
const pts = (p: [number, number][]) => p.map(([x, y]) => `${sx(x)},${sy(y)}`).join(' ');
const out: string[] = [];
const w = b.maxX - b.minX + pad * 2, h = b.maxY - b.minY + pad * 2;
out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * 1.5}" height="${h * 1.5}" viewBox="0 0 ${w} ${h}" style="background:#cfd3c9">`);
for (const t of tiles) for (const a of t.asphalt) out.push(`<polygon points="${pts(a)}" fill="#55585c"/>`);
for (const t of tiles) for (const a of t.areas) out.push(`<polygon points="${pts(a.poly)}" fill="#8fbf6a" opacity="0.8"/>`);
for (const t of tiles) for (const bl of t.blocks) out.push(`<polygon points="${pts(bl.curb)}" fill="${bl.core ? '#e9dcc0' : '#d6d2c8'}" stroke="#999" stroke-width="0.3"/>`);
for (const t of tiles) for (const bd of t.buildings) {
  const l = Math.min(1, bd.levels / 15);
  const col = bd.levelsSource === 'estimado' ? '#d07070' : `rgb(${Math.round(200 - l * 140)},${Math.round(190 - l * 120)},${Math.round(230 - l * 80)})`;
  out.push(`<polygon points="${pts(bd.poly)}" fill="${col}" stroke="#333" stroke-width="0.15"><title>${bd.addr ?? bd.id} — ${bd.levels} pisos (${bd.levelsSource})</title></polygon>`);
}
for (const t of tiles) for (const m of t.marks) out.push(`<polyline points="${pts(m.pts)}" fill="none" stroke="${m.kind === 'double-yellow' ? '#ffd000' : '#fff'}" stroke-width="${m.kind === 'stop' ? 0.5 : 0.15}" ${m.kind === 'dash' ? 'stroke-dasharray="3 5"' : ''}/>`);
for (const t of tiles) for (const c of t.crosswalks) {
  const n = [-c.dir[1], c.dir[0]];
  const a: [number, number] = [c.c[0] + n[0] * c.w / 2, c.c[1] + n[1] * c.w / 2];
  const z: [number, number] = [c.c[0] - n[0] * c.w / 2, c.c[1] - n[1] * c.w / 2];
  out.push(`<polyline points="${pts([a, z])}" stroke="#fff" stroke-width="${c.d}" stroke-dasharray="0.5 0.6" opacity="0.9"/>`);
}
for (const t of tiles) for (const tr of t.trees) out.push(`<circle cx="${sx(tr.p[0])}" cy="${sy(tr.p[1])}" r="2.2" fill="#3f7d3a" opacity="0.8"/>`);
for (const t of tiles) for (const p of t.props) {
  const col = p.kind === 'bus-stop' ? '#e33' : p.kind === 'subway-entrance' ? '#0a0' : '#444';
  out.push(`<circle cx="${sx(p.p[0])}" cy="${sy(p.p[1])}" r="${p.kind === 'bus-stop' || p.kind === 'subway-entrance' ? 2 : 0.7}" fill="${col}"/>`);
}
for (const n of net.nodes) if (n.signal) out.push(`<circle cx="${sx(n.p[0])}" cy="${sy(n.p[1])}" r="1.6" fill="none" stroke="#f60" stroke-width="0.6"/>`);
for (const e of net.edges) {
  if (!e.name) continue;
  const m = e.pts[Math.floor(e.pts.length / 2)];
  out.push(`<text x="${sx(m[0])}" y="${sy(m[1])}" font-size="5" fill="#000" font-family="sans-serif">${e.name}${e.oneway ? (e.oneway === 1 ? ' →' : ' ←') : ''}</text>`);
}
for (const z of index.zones) out.push(`<polygon points="${pts(z.poligono)}" fill="none" stroke="#c00" stroke-width="1" stroke-dasharray="4 3"/>`);
out.push(`<circle cx="${sx(index.spawn[0])}" cy="${sy(index.spawn[1])}" r="3" fill="#00f"/>`);
out.push('</svg>');
fs.mkdirSync(path.join(ROOT, 'tools', 'out'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'tools', 'out', 'mapa.svg'), out.join('\n'));
console.log('tools/out/mapa.svg');
