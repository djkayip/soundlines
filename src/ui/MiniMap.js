import { lonLatToWorld } from '../data/projection.js';
import { FLY, SUMMIT } from '../config.js';

const DRAWN = 0.13;               // pixels per metre of the sheet drawn once at the start
const NEAR = 3400, WIDE = 15600;  // metres across, following the visitor and with everything in it
const LINE = { road: [[7, 0.62], [4.5, 0.46], [3.5, 0.36]], rail: [[7, 1], [7, 1], [7, 1]], water: [[10, 0.5], [6, 0.4], [4, 0.34]] }; // width on the ground in units of 6 m, opacity
const INK = { road: '255 246 240', rail: '255 138 92', water: '110 214 236' };

/**
 * The real place, north up: roads, railways, streams and footprints as surveyed, without
 * any of this world's inventions. The sheet is drawn once; each frame only moves it.
 */
export class MiniMap {
  constructor({ streets, buildings, hubs }) {
    this.el = document.createElement('button');
    this.el.id = 'map'; this.el.type = 'button'; this.el.title = 'Closer or wider (M)'; this.el.setAttribute('aria-label', 'Map of the real place. Press for a closer or wider view');
    this.canvas = document.createElement('canvas'); this.el.append(this.canvas);
    this.el.onclick = () => { this.wide = !this.wide; this.el.classList.toggle('wide', this.wide); };
    this.wide = false; this.span = NEAR; this.beat = 0;
    this.hubs = hubs.map((h) => { const [x, z] = lonLatToWorld(h.lon, h.lat); return { x, z, name: h.nameKo ?? h.name, main: h.weight >= 1 }; });
    const [x, z] = lonLatToWorld(SUMMIT.lon, SUMMIT.lat); this.summit = { x, z, name: '백운대' };
    this.box = { x: FLY.cx - FLY.x - 900, z: FLY.cz - FLY.z - 900, w: (FLY.x + 900) * 2, h: (FLY.z + 900) * 2 };
    this.#draw(streets, buildings);
  }

  #draw(streets, buildings) {
    const { box } = this, sheet = (this.sheet = document.createElement('canvas'));
    sheet.width = Math.round(box.w * DRAWN); sheet.height = Math.round(box.h * DRAWN);
    const g = sheet.getContext('2d'), at = (x, z) => [(x - box.x) * DRAWN, (z - box.z) * DRAWN];
    g.fillStyle = 'rgb(255 246 240 / .17)'; g.beginPath();
    for (const b of buildings) {
      const [x, y] = at(...lonLatToWorld(b.lon, b.lat));
      if (b.area < 90 || x < 0 || y < 0 || x > sheet.width || y > sheet.height) continue;
      b.outline.forEach(([e, n], i) => g[i ? 'lineTo' : 'moveTo'](x + e * DRAWN, y - n * DRAWN)); g.closePath();
    }
    g.fill();
    g.lineCap = g.lineJoin = 'round';
    for (const kind of ['water', 'road', 'rail']) for (let rank = 3; rank > 0; rank--) {
      const [width, alpha] = LINE[kind][rank - 1];
      g.strokeStyle = `rgb(${INK[kind]} / ${alpha})`; g.lineWidth = width * 6 * DRAWN * 0.6; g.beginPath();
      for (const s of streets) if (s.kind === kind && s.rank === rank) s.coords.forEach(([lon, lat], i) => g[i ? 'lineTo' : 'moveTo'](...at(...lonLatToWorld(lon, lat))));
      g.stroke();
    }
  }

  /** @param {{x:number, z:number}} p  @param {number} heading  radians clockwise from north */
  update(p, heading) {
    if (this.beat++ % 3 || !this.el.clientWidth) return; // twenty times a second is plenty
    const dpr = Math.min(devicePixelRatio, 2), W = this.el.clientWidth, H = this.el.clientHeight, c = this.canvas, { box } = this;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    this.span += ((this.wide ? WIDE : NEAR) - this.span) * 0.2;
    const k = W / this.span, w = this.span, h = H / k, hold = (v, from, size, view) => (view >= size ? from + size / 2 : Math.min(from + size - view / 2, Math.max(from + view / 2, v)));
    const mx = hold(p.x, box.x, box.w, w), mz = hold(p.z, box.z, box.h, h), at = (o) => [(o.x - mx) * k + W / 2, (o.z - mz) * k + H / 2];
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    g.drawImage(this.sheet, ...at({ x: box.x, z: box.z }), box.w * k, box.h * k);
    g.font = '600 11px "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#fff6f0'; g.strokeStyle = 'rgb(8 44 104 / .85)'; g.lineWidth = 3; g.lineJoin = 'round';
    const label = (x, y, text) => { g.strokeText(text, x, y); g.fillText(text, x, y); };
    for (const s of this.hubs) {
      const [x, y] = at(s);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      g.beginPath(); g.arc(x, y, s.main ? 3 : 2, 0, 7); g.fill();
      if (s.main || !this.wide) label(x, y - 7, s.name);
    }
    { const [x, y] = at(this.summit); g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y + 4); g.lineTo(x - 5, y + 4); g.fill(); label(x, y - 9, this.summit.name); }
    // The visitor, with the direction they face.
    const [x, y] = at(p);
    g.save(); g.translate(x, y); g.rotate(heading);
    const beam = g.createRadialGradient(0, 0, 2, 0, 0, 34); beam.addColorStop(0, 'rgb(255 106 56 / .6)'); beam.addColorStop(1, 'rgb(255 106 56 / 0)');
    g.fillStyle = beam; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 34, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45); g.fill();
    g.beginPath(); g.moveTo(0, -8); g.lineTo(5.5, 6); g.lineTo(0, 3); g.lineTo(-5.5, 6); g.closePath(); g.fillStyle = '#ff6a38'; g.strokeStyle = '#fff6f0'; g.lineWidth = 1.5; g.stroke(); g.fill();
    g.restore();
  }
}
