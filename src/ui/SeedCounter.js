import { Spring, knock } from './press.js';
import { COAT, KERNEL, tones } from './seedIcon.js';

/**
 * The seeds in the hand, and the button that sows them, as one thing: a seed under the thumb with their number in it, in the
 * colour of the one that goes next. It goes at the touch itself; the button gives way and springs back when let go.
 */
export class SeedCounter {
  constructor() {
    this.el = Object.assign(document.createElement('button'), { id: 'seeds', type: 'button', lang: 'ko', title: 'Key O' });
    this.el.innerHTML = `<i class="halo"></i><span class="pod">${COAT}<span class="kernel">${KERNEL}<span class="count"></span></span></span>`;
    this.pod = this.el.querySelector('.pod'); this.row = this.el.querySelector('.count');
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.el.dataset.press = 'own'; this.springs = [new Spring(this.pod, 0.88), new Spring(this.el.querySelector('.kernel'), 0.82)]; // the kernel gives way within its coat
    this.lifted = -Infinity;
    const up = () => { if (!this.held) return; this.held = false; this.lifted = performance.now(); for (const s of this.springs) s.release(); setTimeout(() => this.el.blur()); };
    this.el.addEventListener('pointerdown', (e) => { if (e.button) return; this.held = true; for (const s of this.springs) s.press(); this.#sow(); });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) this.el.addEventListener(end, up);
    this.el.addEventListener('click', () => { if (!this.held && performance.now() - this.lifted > 500) this.press(); }); // from a keyboard or a screen reader, where no finger came first
    this.el.addEventListener('contextmenu', (e) => e.preventDefault()); // a thumb that rests
    this.show(0);
  }

  /** Sown by a key: the button moves as if it had been pressed. */
  press() { for (const s of this.springs) s.tap(); this.#sow(); }
  #sow() { knock(12); this.onSow?.(); }

  /** @param {string} [tone]  colour of the seed that goes next */
  show(count, tone) {
    this.count = count; this.el.classList.toggle('none', !count); if (tone) { const { full, lit, ink } = tones(tone), { style } = this.el; style.setProperty('--full', full); style.setProperty('--lit', lit); style.setProperty('--figure', ink); }
    this.el.setAttribute('aria-label', count ? `씨앗 심기, ${count}개 있음` : '씨앗 없음');
    this.row.replaceChildren(Object.assign(document.createElement('b'), { textContent: count }));
  }

  /** The number rolls on, the seed swells once and a glow in the colour of the one gathered runs out from it. */
  gather(count, tone, color) {
    const before = this.count, soft = 'cubic-bezier(.22, .9, .3, 1)'; this.show(count, tone);
    this.el.style.setProperty('--gift', color);
    this.el.querySelector('.halo').animate([{ opacity: 0, scale: 0.5 }, { opacity: 0.95, scale: 1, offset: 0.22 }, { opacity: 0, scale: 1.7 }], { duration: 1500, easing: 'ease-out' });
    if (this.still) return;
    const [now] = this.row.children, old = Object.assign(document.createElement('b'), { textContent: before, className: 'old' }); this.row.append(old);
    old.animate([{ translate: '0 0', opacity: 1 }, { translate: '0 -70%', opacity: 0 }], { duration: 420, easing: soft, fill: 'forwards' }).onfinish = () => old.remove();
    now.animate([{ translate: '0 70%', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 520, easing: soft });
    this.springs[1].swell(4.5); this.springs[0].swell(1.5);
  }
}
