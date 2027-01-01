/**
 * How everything that is pressed answers the finger: it gives way at the touch, however short that was, and springs back past
 * its size when let go. Forces only, no timetable, so quick presses run into each other.
 */
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const IN = [1600, 70], OUT = [420, calm ? 41 : 11]; // stiffness and damping on the way in, and back

export class Spring {
  /** @param {HTMLElement} el  @param {number} least  share of its size under the finger */
  constructor(el, least) { this.el = el; this.least = calm ? 1 - (1 - least) * 0.3 : least; this.size = this.goal = 1; this.speed = 0; }

  press() { this.goal = this.least; this.back = false; this.#run(); }
  release() { if (this.goal === 1) return; if (this.size > this.goal + this.#near) this.back = true; else this.goal = 1; this.#run(); } // first all the way in
  tap() { this.press(); this.release(); }
  /** A push from within, as when something has come in. */
  swell(speed) { if (calm || this.goal < 1) return; this.speed += speed; this.#run(); }

  get #near() { return (1 - this.least) * 0.12; }
  #run() {
    if (this.turning) return;
    this.turning = true; let last = performance.now();
    const step = (now) => {
      for (let left = Math.min(0.05, Math.max(0, now - last) / 1000); left > 0; left -= 0.004) {
        const dt = Math.min(0.004, left), [stiff, damp] = this.goal < 1 ? IN : OUT;
        this.speed += ((this.goal - this.size) * stiff - this.speed * damp) * dt; this.size += this.speed * dt;
        if (this.back && this.size < this.goal + this.#near) { this.goal = 1; this.back = false; }
      }
      last = now;
      if (Math.abs(this.goal - this.size) < 0.002 && Math.abs(this.speed) < 0.02) { this.size = this.goal; this.speed = 0; this.turning = false; }
      const { size } = this; this.el.style.scale = size === 1 ? '' : `${(size + (1 - size) * 0.25).toFixed(4)} ${size.toFixed(4)}`; // pressed flat, it grows a little broad
      if (this.turning) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

/** A short knock in the hand, where the device can give one (an iPhone gives pages none). */
export const knock = (ms = 8) => navigator.vibrate?.(ms);

/** Every button on the page, those made later too. `data-press` sets how far one gives way; 'own' leaves it to itself. */
export function springs() {
  const all = new WeakMap(), held = new Map(); let lifted = -Infinity;
  const of = (e) => {
    const el = e.target instanceof Element && e.target.closest('button, label.check'); if (!el || el.dataset.press === 'own' || el.matches(':disabled') || el.querySelector(':disabled')) return null;
    if (!all.has(el)) all.set(el, new Spring(el, +el.dataset.press || 0.88)); return all.get(el);
  };
  addEventListener('pointerdown', (e) => { if (e.button) return; const s = of(e); if (s) { held.set(e.pointerId, s); s.press(); knock(); } }, true);
  for (const end of ['pointerup', 'pointercancel']) addEventListener(end, (e) => { lifted = performance.now(); held.get(e.pointerId)?.release(); held.delete(e.pointerId); }, true);
  addEventListener('click', (e) => { if (!held.size && performance.now() - lifted > 500) of(e)?.tap(); }, true); // from the keyboard
}
