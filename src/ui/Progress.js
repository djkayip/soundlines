/**
 * How far the start has come, as a ring that closes. The parts of the start, and where in it each begins: measured from the
 * click to the lifted veil. Where the parts are counted (ruins) the ring follows the count, elsewhere it runs on at the pace
 * this device has shown so far, slower towards the end of a part, so that it never stands still, overtakes or turns back.
 */
const PARTS = { land: 0, ruins: 0.28, trees: 0.46, near: 0.86, picture: 0.89 }, ORDER = [...Object.values(PARTS), 1];
const WHOLE = 11.5;              // seconds that all of it takes where it was measured
const ROUND = 2 * Math.PI * 47;  // length of the ring in the drawing

export class Progress {
  constructor(el) {
    this.el = el; this.ring = el.querySelector('.run'); this.figure = el.querySelector('b'); this.shown = 0; this.from = 0; this.to = ORDER[1]; this.count = null; this.pace = 1;
    this.began = this.since = this.last = performance.now(); this.ring.style.strokeDasharray = ROUND; this.#draw();
    const turn = () => { if (this.over) return; this.#draw(); requestAnimationFrame(turn); }; requestAnimationFrame(turn);
  }

  /** A part has begun; `share`: how much of it is done, if that is counted. */
  part(name, share = null) {
    const from = PARTS[name], now = performance.now(); if (from === undefined || from < this.from) return;
    if (from > this.from) { this.from = from; this.to = ORDER[ORDER.indexOf(from) + 1]; this.since = now; this.pace = Math.min(8, Math.max(0.3, (now - this.began) / 1000 / (from * WHOLE))); }
    this.count = share;
  }

  done() { this.over = true; this.shown = 1; this.#paint(); }

  #draw() {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000), wide = this.to - this.from, t = (now - this.since) / 1000 / (wide * WHOLE * this.pace); this.last = now;
    const goal = this.from + wide * (this.count ?? (t < 0.8 ? t : 1 - 0.2 * Math.exp(-(t - 0.8) / 0.2)));
    this.shown = Math.max(this.shown, this.shown + (goal - this.shown) * (1 - Math.exp(-6 * dt))); this.#paint();
  }

  #paint() { const n = Math.floor(this.shown * 100 + 1e-6); this.ring.style.strokeDashoffset = ROUND * (1 - this.shown); if (n !== this.said) { this.figure.textContent = `${this.said = n}`; this.el.setAttribute('aria-valuenow', n); } }
}
