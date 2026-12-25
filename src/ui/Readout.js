/** A line of figures for tuning on real devices, shown with ?perf=1 and refreshed once a second. */
export class Readout {
  constructor() {
    this.el = Object.assign(document.createElement('div'), { id: 'perf', textContent: '…' });
    document.body.append(this.el);
    this.times = []; this.work = 0; this.since = 0;
  }
  note(ms, work, { pace, canvas, render, forest }) {
    this.times.push(ms); this.work += work; this.since += ms;
    if (this.since < 1000) return;
    const n = this.times.length, worst = Math.max(...this.times);
    this.el.textContent = `${(n * 1000 / this.since).toFixed(0)} fps${pace.steady ? ' (30 held)' : ''}  worst ${worst.toFixed(0)} ms  script ${(this.work / n).toFixed(1)} ms\n`
      + `${canvas.width}x${canvas.height}  ${pace.quality.name} step ${pace.step}  ${(render.triangles / 1e6).toFixed(2)} M triangles  ${render.calls} calls  ${forest.drawn} trees in ${forest.commands}`;
    this.times.length = 0; this.work = this.since = 0;
  }
}
