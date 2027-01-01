import { lonLatToWorld } from '../data/projection.js';
import { FLY, REGIONS, SUMMIT } from '../config.js';
import { loadLanes } from '../data/GeoDataLoader.js';

const DRAWN = 0.06;               // pixels per metre of the sheet of everything, drawn once at the start
const SHARP = { flying: { scale: 0.3, around: 3400 }, afoot: { scale: 1.15, around: 900 } }; // the same for the sheet of the surroundings, and its width in metres
const STROLL = [320, 1300];       // metres across on foot: the next few streets, or the whole neighbourhood
const NEAR = 1500, WIDE = 17600;  // metres across, following the visitor and with everything in it whichever way it is turned
const SEAT = 0.68;                // how far down the map the visitor sits: more is shown ahead than behind. The wide map turns about its middle
const LINE = { road: [[7, 0.62], [4.5, 0.46], [3.5, 0.36]], rail: [[7, 1], [7, 1], [7, 1]], water: [[13, 0.3], [9, 0.26], [7, 0.24]] }; // width on the ground in units of 6 m, opacity
const INK = { road: '255 246 240', rail: '255 138 92', water: '110 214 236' };

/**
 * The real place, turned like a car's navigation so that the way ahead is always up: roads, railways, streams and footprints as surveyed, without
 * any of this world's inventions. One sheet holds everything, a sharper one the surroundings;
 * each frame only moves and turns them.
 */
export class MiniMap {
  constructor({ streets, buildings, hubs }) {
    this.el = document.createElement('button');
    this.el.id = 'map'; this.el.dataset.press = '.95'; this.el.type = 'button'; this.el.title = 'Closer or wider (M)'; this.el.setAttribute('aria-label', 'Map of the real place. Press for a closer or wider view');
    this.canvas = document.createElement('canvas'); this.el.append(this.canvas);
    this.el.onclick = () => { this.wide = !this.wide; this.el.classList.toggle('wide', this.wide); };
    this.wide = false; this.span = NEAR; this.beat = 0; this.drawn = { x: Infinity, z: 0, heading: 0, span: 0, at: 0 };
    this.hubs = [...hubs, ...REGIONS.flatMap((r) => r.places ?? [])].map((h) => { const [x, z] = lonLatToWorld(h.lon, h.lat); return { x, z, name: h.nameKo ?? h.name, main: !(h.weight < 1) }; });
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

  /** On foot the lanes and paths of the neighbourhood are shown too: they are fetched the first time. */
  set afoot(on) {
    this.strolls = on; if (!on || this.asked) return;
    this.asked = true;
    loadLanes().then((lanes) => { this.lanes = lanes.map(({ foot, coords }) => {
      const points = coords.map(([lon, lat]) => lonLatToWorld(lon, lat)), xs = points.map((q) => q[0]), zs = points.map((q) => q[1]), x = (Math.min(...xs) + Math.max(...xs)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2;
      return { foot, points, x, z, reach: Math.max(Math.max(...xs) - x, Math.max(...zs) - z) + 10 };
    }); this.work = null; this.sharp.box = null; });
  }
  get afoot() { return !!this.strolls; }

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
    if (this.afoot && scale >= SHARP.flying.scale) for (const foot of [true, false]) { // footpaths as fine dashes
      g.strokeStyle = `rgb(${INK.road} / ${foot ? 0.5 : 0.36})`; g.lineWidth = Math.max(1, (foot ? 1.6 : 6) * scale); g.setLineDash(foot && scale > 0.5 ? [5 * scale, 4 * scale] : []); g.beginPath();
      for (const s of this.lanes ?? []) if (s.foot === foot && near(s, s.reach)) s.points.forEach(([x, z], k) => g[k ? 'lineTo' : 'moveTo']((x - box.x) * scale, (z - box.z) * scale));
      g.stroke(); g.setLineDash([]); yield;
    }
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
    const { box } = this.sharp, { scale, around: AROUND } = this.afoot && !this.wide ? SHARP.afoot : SHARP.flying;
    if (box?.w === AROUND && Math.max(Math.abs(p.x - box.x - AROUND / 2), Math.abs(p.z - box.z - AROUND / 2)) < AROUND * 0.12) return;
    this.spare.box = { x: p.x - AROUND / 2, z: p.z - AROUND / 2, w: AROUND, h: AROUND };
    this.work = this.#draw(this.spare.sheet, this.spare.box, scale);
  }

  /** Waiting seeds: small pods that pulse, each in its colour. With none in sight, the nearest shows as a hint at the rim. */
  /** Somebody has taken in a seed there: rings run out from the place. */
  mark({ x, z }, color) { this.marks = [...(this.marks ?? []), { x, z, color, from: performance.now() }]; }

  #sow(g, seeds, at, W, H, now) {
    const size = this.wide ? 0.72 : 1, inside = [], [mx, my] = [W / 2, H / 2];
    let nearest = null;
    seeds.forEach((s, i) => {
      const [x, y] = at(s.position), off = Math.max(Math.abs(x - mx) - mx, Math.abs(y - my) - my);
      if (off < 6) inside.push([x, y, s, i, 1]);
      else if (!nearest || off < nearest[5]) { const t = Math.min((mx - 9) / Math.abs(x - mx || 1), (my - 9) / Math.abs(y - my || 1)); nearest = [mx + (x - mx) * t, my + (y - my) * t, s, i, 0.62, off]; }
    });
    g.save();
    for (const [x, y, s, i, near] of inside.length ? inside : nearest ? [nearest] : []) {
      const beat = (now / 2100 + i * 0.382) % 1, r = size * near;
      g.strokeStyle = s.color; g.lineWidth = 1.4; g.globalAlpha = 0.85 * (1 - beat) ** 1.5; g.beginPath(); g.arc(x, y, (4 + 8 * beat) * r, 0, 7); g.stroke();
      const swell = r * (1 + 0.12 * Math.sin(beat * 6.283));
      g.globalAlpha = near < 1 ? 0.8 : 1; g.beginPath(); g.moveTo(x, y - 6.4 * swell); g.lineTo(x + 3.8 * swell, y - 0.8 * swell); g.lineTo(x, y + 5.6 * swell); g.lineTo(x - 3.8 * swell, y - 0.8 * swell); g.closePath();
      g.strokeStyle = 'rgb(8 44 104 / .8)'; g.lineWidth = 3; g.stroke(); g.strokeStyle = '#fff6f0'; g.lineWidth = 1.5; g.stroke(); g.fillStyle = s.color; g.fill();
    }
    g.restore();
  }

  /** @param {{x:number, z:number}} p  @param {number} heading  radians clockwise from north */
  update(p, heading) {
    const W = this.el.clientWidth, H = this.el.clientHeight; if (!W) return;
    if (this.beat++ % 3 === 0 && (this.afoot || !this.wide)) this.#follow(p);
    // Drawn again only once something has moved by a good part of a pixel, and at most thirty times a second.
    const now = performance.now(), was = this.drawn, aim = this.afoot ? STROLL[+this.wide] : this.wide ? WIDE : NEAR, still = Math.abs(aim / this.span - 1) < 0.002;
    const c = this.canvas, dpr = Math.min(devicePixelRatio, 2), w = Math.round(W * dpr), h = Math.round(H * dpr), resized = c.width !== w || c.height !== h;
    const seeds = (this.seeds?.() ?? []).filter((s) => s.state !== 'collected');
    const others = this.others?.() ?? [], plants = this.plants?.() ?? [];
    const moved = Math.hypot(p.x - was.x, p.z - was.z) * (W / this.span) + Math.abs(Math.sin((heading - was.heading) / 2)) * W;
    if (now - was.at < 28 || (still && !resized && moved < 0.4 && was.sheet === this.sharp && was.seeds === seeds.length + plants.length && (!was.pulse || now - was.at < 60))) return; // seeds pulse, fifteen times a second
    this.span = still ? aim : aim + (this.span - aim) * Math.exp(-Math.min(0.1, (now - was.at) / 1000) * 4.5);
    this.drawn = { x: p.x, z: p.z, heading, at: now, sheet: this.sharp, seeds: seeds.length + plants.length, pulse: seeds.length + others.length + (this.marks?.length ?? 0) > 0 };
    if (resized) { c.width = w; c.height = h; }

    const f = Math.max(0, (this.span - NEAR) / (WIDE - NEAR)), mid = { x: p.x + (FLY.cx - p.x) * f, z: p.z + (FLY.cz - p.z) * f };
    const k = W / this.span, x0 = W / 2, y0 = H * (SEAT + (0.5 - SEAT) * f), cos = Math.cos(heading), sin = Math.sin(heading);
    const at = (o) => { const e = (o.x - mid.x) * k, n = (o.z - mid.z) * k; return [x0 + e * cos + n * sin, y0 - e * sin + n * cos]; };
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    // The sharp sheet serves if it reaches the farthest corner whichever way the visitor turns.
    const reach = Math.hypot(W / 2, y0) / k, s = this.sharp.box;
    const covers = s && mid.x - reach >= s.x && mid.z - reach >= s.z && mid.x + reach <= s.x + s.w && mid.z + reach <= s.z + s.h;
    const { sheet, box: b } = covers ? this.sharp : this;
    g.save(); g.translate(x0, y0); g.rotate(-heading); g.drawImage(sheet, (b.x - mid.x) * k, (b.z - mid.z) * k, b.w * k, b.h * k); g.restore();
    g.font = '600 11px "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#fff6f0'; g.strokeStyle = 'rgb(8 44 104 / .85)'; g.lineWidth = 3; g.lineJoin = 'round';
    const names = []; // a name goes above its mark, or below it if another is already there
    const label = (x, y, up, text) => {
      const half = text.length * 5.5 + 2, taken = (v) => names.some((n) => Math.abs(n.x - x) < n.half + half && Math.abs(n.v - v) < 13), v = taken(y - up) && !taken(y + up + 8) ? y + up + 8 : y - up;
      names.push({ x, v, half }); g.strokeText(text, x, v); g.fillText(text, x, v);
    };
    for (const s of this.hubs) {
      const [x, y] = at(s);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      g.beginPath(); g.arc(x, y, s.main ? 3 : 2, 0, 7); g.fill();
      if (s.main || !this.wide) label(x, y, 7, s.name);
    }
    { const [x, y] = at(this.summit); g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y + 4); g.lineTo(x - 5, y + 4); g.fill(); label(x, y, 9, this.summit.name); }
    this.#sow(g, seeds, at, W, H, now);
    this.marks = this.marks?.filter((m) => now - m.from < 2600);
    for (const m of this.marks ?? []) for (const late of [0, 0.22]) {
      const t = (now - m.from) / 2600 - late, [x, y] = at(m); if (t <= 0) continue;
      g.save(); g.globalAlpha = Math.max(0, 1 - t / (1 - late)); g.strokeStyle = m.color; g.lineWidth = 2.6; g.beginPath(); g.arc(Math.min(W - 9, Math.max(9, x)), Math.min(H - 9, Math.max(9, y)), 5 + 30 * (1 - (1 - t) ** 2), 0, 7); g.stroke(); g.restore();
    }
    for (const o of others) { // whoever is beyond the map shows at its rim
      const [x, y] = at(o), t = Math.min(1, (W / 2 - 10) / Math.abs(x - W / 2 || 1), (H / 2 - 10) / Math.abs(y - H / 2 || 1));
      g.save(); g.translate(W / 2 + (x - W / 2) * t, H / 2 + (y - H / 2) * t); g.rotate(o.heading - heading); (o.afoot ? person : arrow)(g, t < 1 ? 0.62 : 0.85, o.color); g.restore();
    }
    // The visitor, always facing up the map.
    g.save(); g.translate(...at(p));
    const beam = g.createRadialGradient(0, 0, 2, 0, 0, 34); beam.addColorStop(0, 'rgb(255 106 56 / .6)'); beam.addColorStop(1, 'rgb(255 106 56 / 0)');
    g.fillStyle = beam; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 34, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45); g.fill();
    arrow(g, 1, this.own ?? '#ff6a38');
    g.restore();
    // What one has sown, over everything else: a round mark on a stem that stands on the true place. If none is on the map, the nearest shows at its rim.
    const [vx, vy] = at(p), spots = plants.map((o) => { const [x, y] = at(o); return { x, y, color: o.color, far: Math.hypot(x - vx, y - vy) }; }), seen = spots.filter(({ x, y }) => x > 4 && y > 4 && x < W - 4 && y < H + 4);
    for (const o of seen.sort((a, b) => a.y - b.y)) sprout(g, o.x, o.y, o.far < 22 ? 26 : 15, this.wide && !this.afoot ? 0.75 : 1, o.color);
    if (!seen.length && spots.length) { const o = spots.reduce((a, b) => (a.far < b.far ? a : b)), t = Math.min((o.x > vx ? W - 12 - vx : vx - 12) / Math.max(1e-3, Math.abs(o.x - vx)), (o.y > vy ? H - 12 - vy : vy - 12) / Math.max(1e-3, Math.abs(o.y - vy))); sprout(g, vx + (o.x - vx) * t, vy + (o.y - vy) * t, 0, 0.8, o.color); }
    // A compass needle in the corner: its coral half points north.
    g.save(); g.translate(W - 17, 17);
    g.fillStyle = 'rgb(8 44 104 / .8)'; g.beginPath(); g.arc(0, 0, 11, 0, 7); g.fill(); g.rotate(-heading);
    for (const [tip, ink] of [[-8.5, '#ff6a38'], [8.5, '#fff6f0']]) { g.fillStyle = ink; g.beginPath(); g.moveTo(0, tip); g.lineTo(3.4, 0); g.lineTo(-3.4, 0); g.fill(); }
    g.restore();
  }
}

function arrow(g, size, color) {
  g.scale(size, size); g.beginPath(); g.moveTo(0, -8); g.lineTo(5.5, 6); g.lineTo(0, 3); g.lineTo(-5.5, 6); g.closePath();
  g.lineJoin = 'round'; g.strokeStyle = 'rgb(8 44 104 / .8)'; g.lineWidth = 3.6; g.stroke(); g.strokeStyle = '#fff6f0'; g.lineWidth = 1.7; g.stroke(); g.fillStyle = color; g.fill();
}

/** A plant one has sown: two dishes on a stem, in a round mark of its colour, `up` pixels above its place. */
function sprout(g, x, y, up, size, color) {
  g.save(); g.translate(x, y); g.scale(size, size); g.lineCap = 'round';
  if (up) for (const [ink, wide] of [['rgb(8 44 104 / .85)', 4], ['#fff6f0', 1.8]]) { g.strokeStyle = ink; g.lineWidth = wide; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -up + 8); g.stroke(); }
  g.translate(0, -up); g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fillStyle = '#fff6f0'; g.strokeStyle = 'rgb(8 44 104 / .85)'; g.lineWidth = 3; g.stroke(); g.fill(); g.beginPath(); g.arc(0, 0, 7.6, 0, 7); g.fillStyle = color; g.fill();
  g.strokeStyle = '#3a0d1c'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, 4.4); g.lineTo(0, -3.4); g.stroke(); g.lineWidth = 2; g.beginPath(); g.moveTo(-4.4, -3.4); g.lineTo(4.4, -3.4); g.moveTo(-2.8, 0.7); g.lineTo(2.8, 0.7); g.stroke();
  g.restore();
}

/** One on foot: a round mark, with a nib that shows which way they look. */
function person(g, size, color) {
  g.scale(size, size); g.beginPath(); g.moveTo(0, -11); g.lineTo(4.6, -4.6); g.arc(0, 0, 6.2, -0.82, Math.PI + 0.82); g.closePath();
  g.lineJoin = 'round'; g.strokeStyle = 'rgb(8 44 104 / .8)'; g.lineWidth = 3.6; g.stroke(); g.strokeStyle = '#fff6f0'; g.lineWidth = 1.7; g.stroke(); g.fillStyle = color; g.fill();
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
