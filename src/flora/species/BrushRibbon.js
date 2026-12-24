import { Vector3, Quaternion, Color } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { gradient } from '../../core/color.js';
import { TAU, smoothstep, plateau, lerp, grade } from '../../core/math.js';

const RED = gradient([[0, '#d8300f'], [0.35, '#f24a18'], [0.7, '#ff6426'], [1, '#ff8f4c']], 0.72);
const PALE = gradient([[0, '#ea4f22'], [0.6, '#ff8148'], [1, '#ffb384']], 0.75);
const Y = new Vector3(0, 1, 0);

/** Recursive forking ribbons, built from stacked sheets, ending in feathered combs. */
export class BrushRibbon extends TreeSpecies {
  id = 'brush'; label = 'Bifurcated brush'; swatch = '#f04a1e'; share = 0.8;
  motion = { sweep: 0.13, twist: 0.05 };
  shading = { marks: 1, sway: 1.5, streak: 0.025, glow: 0.3, night: 1 };

  constructor() {
    super({
      height: { min: 42, max: 78 },
      legs: { min: 3, max: 5, int: true },
      spread: { min: 0.42, max: 0.82, weight: 1.4 },
      depth: { min: 2, max: 3, int: true, weight: 1.4 },
      ribbon: { min: 5, max: 9 },
      layers: { min: 2, max: 4, int: true },
      twist: { min: 0.3, max: 1.4 },
      feather: { min: 6, max: 14, int: true },
      curl: { min: 0.25, max: 0.75 },
    });
  }

  suitability(s) {
    if (s.mountain) return 0;
    return plateau(24, 60, 220, 460, s.track) * (0.2 + 0.8 * smoothstep(-0.25, 0.4, s.grove)) * (1 - 0.6 * s.hub) * (1 - s.slope);
  }

  adapt(g, site, rng) {
    super.adapt(g, site, rng);
    g.spread += (0.5 - Math.min(1, site.elevation / 175)) * 0.12;
    g.legs += site.slope * 4; // braces itself on slopes
    g.feather += Math.max(0, site.elevation) * 0.018;
  }

  build(g, rng, detail, mb) {
    const H = g.height, joint = new Vector3(0, H * 0.24, 0), seg = grade(5, 14, detail);
    const paintAt = (tone) => {
      const c = [new Color(), new Color()];
      return (u, v) => { RED(tone + 0.22 * u + 0.16 * v, c[0]); PALE(0.25 + 0.6 * u, c[1]); return c; };
    };

    /** One limb: a stack of parallel sheets following an arc. */
    const limb = (from, dir, length, bend, widthDir, w, layers, tone, feather) => {
      const base = [];
      for (let i = 0; i <= seg; i++) {
        const t = i / seg;
        base.push(from.clone().addScaledVector(dir, length * t).addScaledVector(bend, length * (t * t * 0.75 - Math.sin(Math.PI * t) * 0.16)));
      }
      const stackDir = new Vector3().crossVectors(dir, widthDir).normalize();
      const L = Math.max(1, Math.ceil(layers * lerp(0.4, 1, detail)));
      const gap = feather ? 0.42 * (layers / L) : w * 0.17;
      for (let k = 0; k < L; k++) {
        const f = L > 1 ? k / (L - 1) : 0.5;
        const pts = base.map((p, i) => {
          const t = i / seg;
          // Sheets slide past one another so their pointed ends step like a comb.
          return p.clone().addScaledVector(stackDir, (f - 0.5) * gap * (L - 1)).addScaledVector(dir, (f - 0.5) * length * 0.2 * smoothstep(0.35, 1, t));
        });
        mb.ribbon(pts, () => widthDir,
          (u) => w * (0.62 + 0.38 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1))) * (feather ? lerp(1, 0.86, u) : 1),
          paintAt(tone + f * 0.22),
          { across: detail > 1.5 ? 4 : detail > 0.7 ? 2 : 1, slant: w * (feather ? 0.16 : 0.42), tip: (u) => (feather ? 0.6 * u * u : 0.12 * u),
            teeth: feather ? grade(3, 7, detail) : 0, toothLength: w * 0.42, toothJitter: () => rng.range(0.55, 1.35) });
      }
      return base[seg];
    };

    // Splayed legs meet at the joint: the crossed "X" base.
    const a0 = rng.next() * TAU;
    for (let i = 0; i < g.legs; i++) {
      const a = a0 + (i / g.legs) * TAU + rng.range(-0.25, 0.25);
      const foot = new Vector3(Math.cos(a) * H * 0.27, -H * 0.05, Math.sin(a) * H * 0.27), dir = foot.clone().sub(joint);
      const len = dir.length(); dir.normalize();
      const width = new Vector3(-Math.sin(a), 0.25, Math.cos(a)).normalize();
      limb(joint, dir, len, new Vector3(0, -0.18, 0), width, g.ribbon * 1.2, Math.max(1, g.layers - 1), 0.15 + rng.next() * 0.2, 0);
    }

    // Recursive forks. `plane` is the normal of the fork plane; it precesses with twist.
    const grow = (from, dir, plane, length, w, depth, sign) => {
      const up = new Vector3(0, 1, 0).addScaledVector(dir, -dir.y);
      const bend = up.multiplyScalar(0.55).addScaledVector(new Vector3().crossVectors(plane, dir), sign * 0.2);
      const face = new Vector3().crossVectors(plane, dir).multiplyScalar(0.62).addScaledVector(plane, 0.78).normalize();
      const terminal = depth === 0;
      const end = limb(from, dir, length, terminal ? bend.multiplyScalar(1 + g.curl) : bend, face, w, terminal ? g.feather : g.layers, 0.25 + 0.14 * (g.depth - depth), terminal);
      if (terminal) return;
      const out = dir.clone().addScaledVector(bend, 0.8).normalize();
      const nextPlane = plane.clone().applyQuaternion(new Quaternion().setFromAxisAngle(out, g.twist * rng.range(0.6, 1.2)));
      for (const s of [-1, 1]) {
        const d = out.clone().applyQuaternion(new Quaternion().setFromAxisAngle(nextPlane, s * g.spread * rng.range(0.75, 1.2)));
        d.y = Math.max(d.y, 0.22); d.lerp(Y, 0.14).normalize();
        grow(end, d, nextPlane, length * rng.range(0.7, 0.95), w * 0.86, depth - 1, s);
      }
    };
    const p0 = new Vector3(Math.cos(a0 + 0.9), 0, Math.sin(a0 + 0.9)), stem = (H * 0.76) / (1 + 0.8 * g.depth) * 1.12;
    for (const s of [-1, 1]) {
      const d = Y.clone().applyQuaternion(new Quaternion().setFromAxisAngle(p0, s * (g.spread + 0.12)));
      grow(joint, d, p0, stem * rng.range(0.9, 1.12), g.ribbon, g.depth - 1, s);
    }
  }
}
