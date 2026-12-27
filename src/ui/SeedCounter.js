/** A faceted pod with its fan of threads, the same form as in the world (seedGeometry.js). */
const ICON = `<svg viewBox="0 0 24 32" aria-hidden="true">
  <g fill="none" stroke="currentColor" stroke-width=".9" stroke-linecap="round"><path d="M12 13 5.4 4.4M12 13l-3-9.8M12 13l3-9.8M12 13l6.6-8.6"/></g>
  <g fill="currentColor"><path d="m5.4 2.9 1 1.5-1 1.5-1-1.5zM9 1.6l1 1.5-1 1.5-1-1.5zM15 1.6l1 1.5-1 1.5-1-1.5zM18.6 2.9l1 1.5-1 1.5-1-1.5z"/>
  <path opacity=".5" d="M12 12 6.2 20 12 31z"/><path opacity=".78" d="M12 12l5.8 8L12 31z"/></g>
  <path class="core" d="m12 16 2.3 4.6L12 26l-2.3-5.4z"/></svg>`;

/** How many seeds have been gathered, at the top of the view. */
export class SeedCounter {
  constructor(count = 0) {
    this.el = Object.assign(document.createElement('div'), { id: 'seeds' });
    this.el.setAttribute('role', 'status');
    this.el.innerHTML = `<i class="halo"></i>${ICON}<span class="count"><b></b></span>`;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.show(count);
  }
  show(count) {
    this.count = count; this.el.setAttribute('aria-label', `Seeds gathered: ${count}`);
    const row = this.el.querySelector('.count'); row.replaceChildren(Object.assign(document.createElement('b'), { textContent: count }));
    return row;
  }

  /** The number rolls on, the counter swells once and a glow in the seed's colour runs out from it. */
  gather(count, color) {
    const before = this.count, row = this.show(count), [now] = row.children, soft = 'cubic-bezier(.22, .9, .3, 1)';
    this.el.style.setProperty('--tone', color);
    this.el.querySelector('.halo').animate([{ opacity: 0, scale: 0.5 }, { opacity: 0.95, scale: 1, offset: 0.22 }, { opacity: 0, scale: 1.7 }], { duration: 1500, easing: 'ease-out' });
    this.el.querySelector('svg').animate([{ color }, { color, offset: 0.35 }, { color: 'inherit' }], { duration: 1600 });
    if (this.calm) return;
    const old = Object.assign(document.createElement('b'), { textContent: before, className: 'old' }); row.append(old);
    old.animate([{ translate: '0 0', opacity: 1 }, { translate: '0 -70%', opacity: 0 }], { duration: 420, easing: soft, fill: 'forwards' }).onfinish = () => old.remove();
    now.animate([{ translate: '0 70%', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 520, easing: soft });
    this.el.animate([{ scale: 1 }, { scale: 1.16, offset: 0.24, easing: 'ease-in-out' }, { scale: 0.97, offset: 0.55, easing: 'ease-in-out' }, { scale: 1 }], { duration: 820, easing: 'ease-out' });
  }
}
