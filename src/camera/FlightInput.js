import { clamp } from '../core/math.js';

const ACTIVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']);

/** Keyboard and pointer, reduced to one virtual stick. Dragging moves the stick; a second finger is the turbo. */
export class FlightInput {
  constructor(dom, isActive) {
    this.keys = new Set(); this.drag = null; this.second = null;
    // Keys aimed at a control in the panel stay with that control.
    const elsewhere = (e) => e.target instanceof Element && e.target.closest('input, button, select, textarea');
    addEventListener('keydown', (e) => {
      if (!isActive() || elsewhere(e) || e.metaKey || e.ctrlKey || e.altKey || !ACTIVE.has(e.code)) return;
      e.preventDefault(); this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.clear());
    dom.addEventListener('pointerdown', (e) => {
      if (!isActive()) return;
      dom.setPointerCapture(e.pointerId);
      if (!this.drag) this.drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: 0, y: 0 }; else this.second = e.pointerId;
    });
    dom.addEventListener('pointermove', (e) => {
      if (this.drag?.id !== e.pointerId) return;
      const reach = Math.min(170, innerWidth * 0.3);
      this.drag.x = clamp((e.clientX - this.drag.x0) / reach, -1, 1); this.drag.y = clamp((e.clientY - this.drag.y0) / reach, -1, 1);
    });
    const up = (e) => { if (this.drag?.id === e.pointerId) this.drag = null; if (this.second === e.pointerId) this.second = null; };
    dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up);
  }

  clear() { this.keys.clear(); this.drag = this.second = null; }

  read() {
    const k = (...codes) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    return {
      pitch: clamp(k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') - (this.drag?.y ?? 0), -1, 1),
      turn: clamp(k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') + (this.drag?.x ?? 0), -1, 1),
      lift: k('KeyE') - k('KeyQ'),
      turbo: k('Space') === 1 || this.second !== null,
      slow: k('ShiftLeft', 'ShiftRight') === 1,
    };
  }
}
