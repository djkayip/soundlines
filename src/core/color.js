import { Color } from 'three';

/*
 * The frame is tone-mapped at the very end with AgX, as three and Blender have it: bright
 * light rolls off softly to white and strong colours do not burn out. By itself it is a grey,
 * low picture, so it wears a look (`EXPOSE`, `PUNCH`, `RICH`), chosen so that greys come out as
 * bright as they did under ACES, for which all light in this world was set. Palette colours are
 * authored as the colour we want to *see*, so we run them backwards through the same curve
 * to get the scene-linear value.
 */
const EXPOSE = 3, PUNCH = 1.8, RICH = 1.2; // light before the curve, contrast and saturation after it
const REC2020 = [[0.6274, 0.3293, 0.0433], [0.0691, 0.9195, 0.0113], [0.0164, 0.088, 0.8956]];
const INSET = [[0.856627153315983, 0.0951212405381588, 0.0482516061458583], [0.137318972929847, 0.761241990602591, 0.101439036467562], [0.11189821299995, 0.0767994186031903, 0.811302368396859]];
const OUTSET = [[1.1271005818144368, -0.11060664309660323, -0.016493938717834573], [-0.1413297634984383, 1.157823702216272, -0.016493938717834257], [-0.14132976349843826, -0.11060664309660294, 1.2519364065950405]];
const EV_MIN = -12.47393, EV_MAX = 4.026069, LUMA = [0.2126, 0.7152, 0.0722];

function invert3(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  return [[A, c * h - b * i, b * f - c * e], [B, a * i - c * g, c * d - a * f], [C, b * g - a * h, a * e - b * d]]
    .map((r) => r.map((v) => v / det));
}
const mul = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const times = (a, b) => a.map((r) => [0, 1, 2].map((k) => r[0] * b[0][k] + r[1] * b[1][k] + r[2] * b[2][k]));
const ENTER = times(INSET, REC2020), LEAVE = invert3(REC2020), ENTER_BACK = invert3(ENTER), OUTSET_BACK = invert3(OUTSET);
const curve = (x) => ((((((15.5 * x - 40.14) * x + 31.96) * x - 6.868) * x + 0.4298) * x + 0.1191) * x) - 0.00232;
/** Where the curve reaches y. */
function uncurve(y) {
  let low = 0, high = 1;
  for (let i = 0; i < 26; i++) { const mid = (low + high) / 2; if (curve(mid) < y) low = mid; else high = mid; }
  return (low + high) / 2;
}
const saturated = (v, by) => { const l = LUMA[0] * v[0] + LUMA[1] * v[1] + LUMA[2] * v[2]; return v.map((c) => l + (c - l) * by); };

/** What a scene-linear colour looks like on screen, display-linear. The same sum as GLSL_TONE. */
export function shown(rgb) {
  let v = mul(ENTER, rgb).map((c) => Math.max(0, curve(Math.min(1, Math.max(0, (Math.log2(Math.max(c * EXPOSE, 1e-10)) - EV_MIN) / (EV_MAX - EV_MIN))))) ** PUNCH);
  v = mul(OUTSET, saturated(v, RICH)).map((c) => Math.max(0, c) ** 2.2);
  return mul(LEAVE, v).map((c) => Math.min(1, Math.max(0, c)));
}

/**
 * Scene-linear Color that displays as `hex`.
 * `ceiling` limits the display-linear value so highlights keep headroom.
 */
export function C(hex, ceiling = 0.82) {
  const c = new Color(hex), seen = mul(REC2020, [c.r, c.g, c.b].map((v) => Math.min(v, ceiling))).map((v) => Math.max(0, v) ** (1 / 2.2));
  // Strong blues and corals fall outside what the curve can reach from positive
  // sRGB; small negative components are kept on purpose (targets are half-float).
  const v = saturated(mul(OUTSET_BACK, seen), 1 / RICH).map((y) => 2 ** (uncurve(Math.min(0.985, Math.max(0.004, y)) ** (1 / PUNCH)) * (EV_MAX - EV_MIN) + EV_MIN));
  return new Color(...mul(ENTER_BACK, v).map((x) => x / EXPOSE));
}

const mat3 = (m) => `mat3(${[0, 1, 2].map((k) => m.map((r) => r[k].toFixed(7)).join(', ')).join(', ')})`;
/** vec3 tone(vec3 scene): the curve above, to display-linear. */
export const GLSL_TONE = /* glsl */`
vec3 tone(vec3 c){
  c = clamp((log2(max(${mat3(ENTER)} * c * ${EXPOSE.toFixed(4)}, 1e-10)) - (${EV_MIN})) / ${(EV_MAX - EV_MIN).toFixed(6)}, 0., 1.);
  c = max((((((15.5 * c - 40.14) * c + 31.96) * c - 6.868) * c + .4298) * c + .1191) * c - .00232, 0.);
  c = pow(c, vec3(${PUNCH.toFixed(4)})); float l = dot(c, vec3(${LUMA.join(', ')})); c = mix(vec3(l), c, ${RICH.toFixed(4)});
  return clamp(${mat3(LEAVE)} * pow(max(${mat3(OUTSET)} * c, 0.), vec3(2.2)), 0., 1.);
}`;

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
