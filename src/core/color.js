import { Color } from 'three';

/*
 * The frame is tone-mapped with ACES at the very end, which shifts hue and
 * contrast. Palette colours are authored as the colour we want to *see*, so we
 * run them backwards through three's ACES fit to get the scene-linear value.
 */
const IN = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]];
const OUT = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]];

function invert3(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  return [[A, c * h - b * i, b * f - c * e], [B, a * i - c * g, c * d - a * f], [C, b * g - a * h, a * e - b * d]]
    .map((r) => r.map((v) => v / det));
}
const mul = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const IN_INV = invert3(IN), OUT_INV = invert3(OUT);

function invFit(y) {
  y = Math.min(Math.max(y, 0), 0.97);
  const a = 1 - 0.983729 * y, b = 0.0245786 - 0.432951 * y, c = -(0.000090537 + 0.238081 * y);
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

/**
 * Scene-linear Color that displays as `hex` after ACES.
 * `ceiling` limits the display-linear value so highlights keep headroom.
 */
export function C(hex, ceiling = 0.82) {
  const c = new Color(hex);
  const y = mul(OUT_INV, [c.r, c.g, c.b].map((v) => Math.min(v, ceiling)));
  // Saturated blues and corals fall outside what ACES can reach from positive
  // sRGB; small negative components are kept on purpose (targets are half-float).
  const [r, g, b] = mul(IN_INV, y.map(invFit)).map((v) => v * 0.6);
  return new Color(r, g, b);
}

/** Piecewise-linear gradient over [t, hex] stops, returning reused-safe new Colors. */
export function gradient(stops, ceiling) {
  const s = stops.map(([t, hex]) => [t, C(hex, ceiling)]);
  return (t, target = new Color()) => {
    if (t <= s[0][0]) return target.copy(s[0][1]);
    for (let i = 1; i < s.length; i++) {
      if (t <= s[i][0]) return target.lerpColors(s[i - 1][1], s[i][1], (t - s[i - 1][0]) / (s[i][0] - s[i - 1][0]));
    }
    return target.copy(s[s.length - 1][1]);
  };
}

export const glslVec3 = (c) => `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`;
