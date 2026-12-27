import { lonLatToWorld } from '../data/projection.js';
import { FLY, SUMMIT } from '../config.js';

const DRAWN = 0.06;               // pixels per metre of the sheet of everything, drawn once at the start
const SHARP = 0.3, AROUND = 3000; // the same for the sheet of the surroundings, and its width in metres
const NEAR = 1500, WIDE = 15600;  // metres across, following the visitor and with everything in it
const LINE = { road: [[7, 0.62], [4.5, 0.46], [3.5, 0.36]], rail: [[7, 1], [7, 1], [7, 1]], water: [[13, 0.3], [9, 0.26], [7, 0.24]] }; // width on the ground in units of 6 m, opacity
const INK = { road: '255 246 240', rail: '255 138 92', water: '110 214 236' };

/**
 * The real place, north up: roads, railways, streams and footprints as surveyed, without
 * any of this world's inventions. One sheet holds everything, a sharper one the surroundings;
 * each frame only moves them.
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
    const { box } = this;
    this.houses = buildings.filter((b) => b.area >= 90).map((b) => { const [x, z] = lonLatToWorld(b.lon, b.lat); return { x, z, outline: b.outline }; }).filter((h) => h.x > box.x && h.z > box.z && h.x < box.x + box.w && h.z < box.z + box.h);
    this.lines = streets.map(({ kind, rank, coords, under }) => {
      const points = coords.map(([lon, lat]) => lonLatToWorld(lon, lat)), xs = points.map((q) => q[0]), zs = points.map((q) => q[1]);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2;
      return { kind, rank, points, under, wave: kind === 'water' ? wavy(points) : null, x, z, reach: Math.max(Math.max(...xs) - x, Math.max(...zs) - z) + 30 };
    });
    [this.sheet, this.sharp, this.spare] = [document.createElement('canvas'), { sheet: document.createElement('canvas') }, { sheet: document.createElement('canvas') }];
    for (const _ of this.#draw(this.sheet, box, DRAWN));
  }

  /** Draws a stretch of the map on a canvas, in several short turns so that no frame is held up. */
  *#draw(sheet, box, scale) {
    sheet.width = Math.round(box.w * scale); sheet.height = Math.round(box.h * scale); // this also wipes it
    const g = sheet.getContext('2d');
    const near = (s, r) => s.x + r > box.x && s.x - r < box.x + box.w && s.z + r > box.z && s.z - r < box.z + box.h;
    const houses = this.houses.filter((h) => near(h, 150));
    g.fillStyle = 'rgb(255 246 240 / .2)';
    for (let i = 0; i < houses.length; i += 300) {
      g.beginPath();
      for (const { x, z, outline } of houses.slice(i, i + 300)) {
        const u = (x - box.x) * scale, v = (z - box.z) * scale;
        outline.forEach(([e, n], k) => g[k ? 'lineTo' : 'moveTo'](u + e * scale, v - n * scale)); g.closePath();
      }
      g.fill(); yield;
    }
    g.lineCap = g.lineJoin = 'round';
    for (const kind of ['water', 'road', 'rail']) {
      for (let rank = 3; rank > 0; rank--) {
        const [width, alpha] = LINE[kind][rank - 1];
        g.strokeStyle = `rgb(${INK[kind]} / ${alpha})`; g.lineWidth = width * 6 * scale * 0.6; g.beginPath();
        const trace = (points) => points.forEach(([x, z], k) => g[k ? 'lineTo' : 'moveTo']((x - box.x) * scale, (z - box.z) * scale));
        const lines = this.lines.filter((s) => s.kind === kind && s.rank === rank && near(s, s.reach));
        lines.forEach((s) => s.under || trace(s.points)); g.stroke();
        if (lines.some((s) => s.under)) { g.setLineDash([10, 34].map((d) => d * scale)); g.beginPath(); lines.forEach((s) => s.under && trace(s.points)); g.stroke(); g.setLineDash([]); } // through a tunnel
        if (kind === 'water') { g.strokeStyle = `rgb(${INK.water} / .85)`; g.lineWidth = Math.max(1, 5 * scale); g.beginPath(); lines.forEach((s) => trace(s.wave)); g.stroke(); }
      }
      yield;
    }
  }

  /** Keeps a sharp sheet of the surroundings ready: the next one is drawn, unseen, before the visitor leaves this one. */
  #follow(p) {
    if (this.work) { if (this.work.next().done) { this.work = null; [this.sharp, this.spare] = [this.spare, this.sharp]; } return; }
    const { box } = this.sharp;
    if (box && Math.max(Math.abs(p.x - box.x - AROUND / 2), Math.abs(p.z - box.z - AROUND / 2)) < AROUND * 0.12) return;
    this.spare.box = { x: p.x - AROUND / 2, z: p.z - AROUND / 2, w: AROUND, h: AROUND };
    this.work = this.#draw(this.spare.sheet, this.spare.box, SHARP);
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
    if (!this.wide) this.#follow(p);
    const s = this.sharp.box, covers = s && mx - w / 2 >= s.x && mz - h / 2 >= s.z && mx + w / 2 <= s.x + s.w && mz + h / 2 <= s.z + s.h;
    const { sheet, box: b } = covers ? this.sharp : this;
    g.drawImage(sheet, ...at(b), b.w * k, b.h * k);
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

/** Water is drawn as a fine wave along a pale band, so that nobody takes it for a road. */
function wavy(points, tall = 8, long = 58) {
  const out = []; let run = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], d = Math.hypot(bx - ax, bz - az) || 1, n = Math.max(1, Math.ceil(d / 7));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) { const t = k / n, o = Math.sin(((run + d * t) / long) * 2 * Math.PI) * tall; out.push([ax + (bx - ax) * t - ((bz - az) / d) * o, az + (bz - az) * t + ((bx - ax) / d) * o]); }
    run += d;
  }
  return out;
}
