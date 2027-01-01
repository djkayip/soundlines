/** A seed for the panel, as little as can be: a clear coat and, set in it, a kernel of one colour. No lines, no ornament; proportion and light do it. */
const FORM = 'M40 3C47 3 53.6 9.6 59.7 18.8 68.3 31.7 75 49.4 75 66.6 75 92.4 59.6 109 40 109S5 92.4 5 66.6C5 49.4 11.7 31.7 20.3 18.8 26.4 9.6 33 3 40 3z';
const svg = (inside) => `<svg viewBox="0 0 80 112" aria-hidden="true">${inside}</svg>`;

export const COAT = svg(`<defs><linearGradient id="seed-rim" x1=".15" y1="0" x2=".85" y2="1"><stop stop-color="#fff" stop-opacity=".95"/><stop offset=".42" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity=".7"/></linearGradient></defs><path class="coat" d="${FORM}" stroke="url(#seed-rim)"/>`);
export const KERNEL = svg(`<defs><linearGradient id="seed-kernel" x1="0" y1="0" x2="0" y2="1"><stop class="lit"/><stop class="full" offset=".7"/></linearGradient></defs><path d="${FORM}" fill="url(#seed-kernel)" transform="translate(40 58) scale(.81) translate(-40 -57)"/>`);

/** Colours of a kernel: a little lighter above, and figures that can be read on it. */
export function tones(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), [r, g, b] = c.map((v) => (v / 255) ** 2.2);
  const mix = (to, t) => `rgb(${c.map((v, i) => Math.round(v + (to[i] - v) * t)).join(' ')})`;
  return { full: hex, lit: mix([255, 255, 255], 0.26), ink: 0.21 * r + 0.72 * g + 0.07 * b > 0.45 ? mix([32, 16, 60], 0.82) : '#fff' };
}
