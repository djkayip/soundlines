const WINDOW = 90;      // frames looked at together
const SETTLE = 40;      // frames ignored after the start and after every change
const EVEN = 1000 / 30; // the steady beat of a device that cannot hold 60
const PROBE = 5;        // refreshes let pass, once, to time the display itself

/**
 * Keeps the picture moving evenly. A phone that cannot hold 60 frames a second is held to
 * an even 30, which looks smoother than anything uneven in between. A device that still falls
 * behind gives up some fineness, one step at a time; if no step helps, the limit lies
 * elsewhere (another program, say) and all of it is given back.
 *
 * Before any of that it lets a few refreshes pass undrawn and times them: in Low Power Mode
 * a browser may offer only 30 a second, and then nothing is slow and nothing need change.
 */
export class Pace {
  /** @param {(share: number) => void} setRatio  called with the share of the finest resolution to use */
  constructor(quality, setRatio) {
    const { stray, shadowEvery } = quality;
    Object.assign(this, { quality, setRatio, step: 0, steady: false, over: 0, frames: -SETTLE * 2, spent: 0, slow: 0, probe: 0, ago: 0, tick: 0 });
    this.steps = [
      () => { quality.stray = stray; quality.shadowEvery = shadowEvery; setRatio(1); },
      () => { quality.stray = stray * 1.7; quality.shadowEvery = shadowEvery + 2; }, // first what cannot be seen: an iPhone 12 gains next to nothing from fewer pixels
      () => setRatio(0.8),
      () => setRatio(0.64),
    ];
  }

  /** True if this refresh of the display should pass without a new frame. */
  waits(ms) {
    if (!this.probe) return this.steady && ms < EVEN * 0.8;
    // The first two may still be held up by the last frame drawn.
    if (this.probe <= PROBE - 2) this.tick = Math.min(this.tick, ms - this.ago);
    this.ago = ms;
    return --this.probe > 0;
  }

  note(ms) {
    if (this.done || ms > 250) return; // long gaps: a hidden tab or a new seed
    if (++this.frames <= 0) return;
    const goal = Math.max(this.steady ? EVEN : 1000 / 60, this.tick);
    this.spent += ms; if (ms > goal * 1.27) this.slow++;
    if (this.frames < WINDOW) return;
    const mean = this.spent / this.frames, behind = this.slow > WINDOW * 0.55;
    if (behind && !this.tick) { this.probe = PROBE; this.ago = 0; this.tick = 100; }
    else if (behind && !this.steady && this.quality.name === 'phone') this.steady = true;
    else if (behind && this.step < this.steps.length - 1) { this.before ??= mean; this.steps[++this.step](); }
    else if (behind && mean > this.before * 0.92) { this.steps[this.step = 0](); this.done = true; }
    this.frames = -SETTLE; this.spent = this.slow = 0;
  }
}
