const WINDOW = 90;      // frames looked at together
const SETTLE = 40;      // frames ignored after the start and after every change
const EVEN = 1000 / 30; // the steady beat of a device that cannot hold 60

/**
 * Keeps the picture moving evenly. A phone that cannot hold 60 frames a second is held to
 * an even 30, which looks smoother than anything uneven in between. A device that still falls
 * behind gives up some fineness, one step at a time. A phone keeps what it has given up, for it
 * only grows warmer; elsewhere, if no step helps, the limit lies in another program, say, and
 * all of it is given back.
 *
 * What can be known is found out behind the veil, by measure(), since every change shows.
 */
export class Pace {
  /** @param {(share: number) => void} setRatio  called with the share of the finest resolution to use */
  constructor(quality, setRatio) {
    const { stray } = quality;
    Object.assign(this, { quality, setRatio, step: 0, steady: false, over: 0, frames: -SETTLE * 2, spent: 0, slow: 0, tick: 0 });
    this.steps = [
      () => { quality.stray = stray; setRatio(1); },
      () => { quality.stray = stray * 1.7; }, // first what can hardly be seen
      () => setRatio(0.8),
      () => setRatio(0.64),
    ];
  }

  /**
   * Before the first frame is shown: how often the display refreshes (in Low Power Mode perhaps
   * only 30 times a second, and then nothing is slow), and how long a frame takes a phone.
   * @param {() => void} draw  draws one frame and waits until it is done
   */
  async measure(draw) {
    const refresh = () => new Promise((done) => requestAnimationFrame(done)), gaps = [], costs = [];
    for (let i = 0, last = await refresh(); i < 6; i++) { const now = await refresh(); gaps.push(now - last); last = now; }
    this.tick = Math.min(100, ...gaps.slice(1)); // a hidden tab refreshes hardly at all
    if (this.quality.name !== 'phone') return;
    for (let i = 0; i < 8; i++) { const from = performance.now(); draw(); costs.push(performance.now() - from); await refresh(); }
    const cost = costs.sort((a, b) => a - b)[4];
    this.steady = cost > 13; // it will be slower once warm
    if (cost > EVEN * 0.8) this.steps[this.step = 1]();
    if (cost > EVEN * 1.1) this.steps[this.step = 2]();
  }

  /** True if this refresh of the display should pass without a new frame. */
  waits(ms) { return this.steady && ms < EVEN * 0.8; }

  note(ms) {
    if (this.done || ms > 250) return; // long gaps: a hidden tab or a new seed
    if (++this.frames <= 0) return;
    const goal = Math.max(this.steady ? EVEN : 1000 / 60, this.tick), phone = this.quality.name === 'phone';
    this.spent += ms; if (ms > goal * 1.27) this.slow++;
    if (this.frames < WINDOW) return;
    const mean = this.spent / this.frames, behind = this.slow > WINDOW * (this.steady ? 0.25 : 0.55);
    if (behind && !this.steady && phone) this.steady = true;
    else if (behind && this.step < this.steps.length - 1) { this.before ??= mean; this.steps[++this.step](); }
    else if (behind && !phone && mean > this.before * 0.92) { this.steps[this.step = 0](); this.done = true; }
    this.frames = -SETTLE; this.spent = this.slow = 0;
  }
}
