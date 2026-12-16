import type { V2 } from '../shared/geo';
import { polylineLength, sampleAt } from '../shared/geom';
import type { Network, TileData, WorldIndex } from '../shared/types';

/**
 * Minimapa circular que gira con la cámara. El plano (manzanas, calles, edificios) se dibuja una vez
 * en un canvas grande; los nombres de calle se dibujan derechos en cada cuadro.
 */
export class Minimap {
  private el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private map: HTMLCanvasElement;
  private mctx: CanvasRenderingContext2D;
  private ppm = 2; // píxeles por metro en el plano base
  private ox = 0;
  private oy = 0;
  private labels: { p: V2; name: string; ang: number }[] = [];
  private drawnTiles = new Set<string>();
  size = 210;
  zoom = 1.6; // píxeles por metro en pantalla
  markers: { p: V2; color: string; r: number }[] = [];

  constructor(index: WorldIndex, private net: Network) {
    this.el = document.createElement('canvas');
    this.el.id = 'minimap';
    this.el.width = this.el.height = this.size * devicePixelRatio;
    this.el.style.width = this.el.style.height = `${this.size}px`;
    document.getElementById('hud')!.appendChild(this.el);
    this.ctx = this.el.getContext('2d')!;
    const b = index.bounds;
    this.ox = b.minX - 50;
    this.oy = b.maxY + 50;
    this.map = document.createElement('canvas');
    this.map.width = Math.ceil((b.maxX - b.minX + 100) * this.ppm);
    this.map.height = Math.ceil((b.maxY - b.minY + 100) * this.ppm);
    this.mctx = this.map.getContext('2d')!;
    this.mctx.fillStyle = '#3d4a45';
    this.mctx.fillRect(0, 0, this.map.width, this.map.height);
    this.drawRoads();
    // etiquetas: una por calle cada ~120 m
    const seen: { name: string; p: V2 }[] = [];
    for (const e of net.edges) {
      if (!e.name || e.len < 30) continue;
      const L = polylineLength(e.pts);
      const { p, dir } = sampleAt(e.pts, L / 2);
      if (seen.some((s) => s.name === e.name && Math.hypot(s.p[0] - p[0], s.p[1] - p[1]) < 130)) continue;
      seen.push({ name: e.name, p });
      this.labels.push({ p, name: shortName(e.name), ang: Math.atan2(dir[1], dir[0]) });
    }
  }

  private toMap(p: V2): [number, number] {
    return [(p[0] - this.ox) * this.ppm, (this.oy - p[1]) * this.ppm];
  }

  private path(ctx: CanvasRenderingContext2D, pts: V2[], close: boolean) {
    ctx.beginPath();
    pts.forEach((p, i) => { const [x, y] = this.toMap(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    if (close) ctx.closePath();
  }

  private drawRoads() {
    const c = this.mctx;
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const e of this.net.edges) {
      c.strokeStyle = /^(primary|secondary)/.test(e.highway) ? '#c9c4b0' : '#9a9a96';
      c.lineWidth = (e.curbL + e.curbR) * this.ppm;
      this.path(c, e.pts, false);
      c.stroke();
    }
  }

  /** Suma al plano base lo de un tile (manzanas, parques, edificios). */
  addTile(t: TileData) {
    if (this.drawnTiles.has(t.key)) return;
    this.drawnTiles.add(t.key);
    const c = this.mctx;
    c.globalCompositeOperation = 'source-over';
    for (const bl of t.blocks) { c.fillStyle = '#5f6b66'; this.path(c, bl.curb, true); c.fill(); }
    for (const a of t.areas) { c.fillStyle = '#4f7a46'; this.path(c, a.poly, true); c.fill(); }
    for (const b of t.buildings) { c.fillStyle = b.core ? '#7d8a85' : '#717c78'; this.path(c, b.poly, true); c.fill(); }
  }

  /** p: posición del jugador [este, norte]; heading: hacia dónde mira la cámara (radianes, 0 = norte, + = antihorario). */
  draw(p: V2, heading: number, playerHeading: number) {
    const ctx = this.ctx;
    const S = this.size * devicePixelRatio;
    const z = this.zoom * devicePixelRatio;
    ctx.save();
    ctx.clearRect(0, 0, S, S);
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#2f3a36'; ctx.fillRect(0, 0, S, S);
    ctx.translate(S / 2, S / 2);
    ctx.rotate(heading);
    const [mx, my] = this.toMap(p);
    const k = z / this.ppm;
    ctx.scale(k, k);
    ctx.translate(-mx, -my);
    ctx.drawImage(this.map, 0, 0);
    ctx.restore();
    // marcadores
    ctx.save();
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); ctx.clip();
    const tr = (q: V2): [number, number] => {
      const dx = (q[0] - p[0]) * z, dy = -(q[1] - p[1]) * z;
      const c = Math.cos(heading), s = Math.sin(heading);
      return [S / 2 + dx * c - dy * s, S / 2 + dx * s + dy * c];
    };
    for (const m of this.markers) {
      const [x, y] = tr(m.p);
      ctx.fillStyle = m.color; ctx.beginPath(); ctx.arc(x, y, m.r * devicePixelRatio, 0, 7); ctx.fill();
    }
    // nombres de calle, siempre derechos
    ctx.font = `${10 * devicePixelRatio}px "Segoe UI", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const l of this.labels) {
      const [x, y] = tr(l.p);
      if (Math.hypot(x - S / 2, y - S / 2) > S / 2 - 16) continue;
      let a = -l.ang + heading;
      while (a > Math.PI / 2) a -= Math.PI;
      while (a < -Math.PI / 2) a += Math.PI;
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.lineWidth = 3 * devicePixelRatio; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.strokeText(l.name, 0, 0);
      ctx.fillStyle = '#fff'; ctx.fillText(l.name, 0, 0);
      ctx.restore();
    }
    ctx.restore();
    // flecha del jugador
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(heading - playerHeading);
    ctx.fillStyle = '#ffd23f'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5 * devicePixelRatio;
    const a = 8 * devicePixelRatio;
    ctx.beginPath(); ctx.moveTo(0, -a); ctx.lineTo(a * 0.7, a * 0.8); ctx.lineTo(0, a * 0.35); ctx.lineTo(-a * 0.7, a * 0.8); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // borde y norte
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3 * devicePixelRatio;
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); ctx.stroke();
    const nx = S / 2 + Math.sin(heading) * (S / 2 - 12 * devicePixelRatio), ny = S / 2 - Math.cos(heading) * (S / 2 - 12 * devicePixelRatio);
    ctx.fillStyle = '#e8463a'; ctx.beginPath(); ctx.arc(nx, ny, 8 * devicePixelRatio, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `bold ${10 * devicePixelRatio}px sans-serif`; ctx.fillText('N', nx, ny + 0.5);
  }
}

function shortName(n: string): string {
  return n.replace(/^Avenida /, 'Av. ').replace(/^Calzada Circular /, '').replace('Raúl Scalabrini Ortiz', 'Scalabrini Ortiz');
}
