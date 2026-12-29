/** The craft from above, and the form of one on foot from the front, as in the world (src/company/whaleGeometry.js, walkerGeometry.js). */
const WHALE = '<svg viewBox="0 0 22 24" aria-hidden="true"><path d="M11 1c2.2 0 3.6 2.4 3.6 5.6l6.6 7-1.6.4-5.4-2.6c-.5 3-1.4 5.6-2.3 7.4l3.6 3.4-4.5-.9-4.5.9 3.6-3.4C9.2 17 8.3 14.4 7.8 11.4L2.4 14l-1.6-.4 6.6-7C7.4 3.4 8.8 1 11 1z"/></svg>';
const WALKER = '<svg viewBox="0 0 22 24" aria-hidden="true"><path d="M11 .8c2 0 3.2 1.7 3.2 4v1c1.2.2 1.8 1.2 1.8 2.5v.9c.9.3 1.4 1.1 1.3 2.2l-1.2 9.2c-.2 1.5-1 2.4-2.2 2.4H8.1c-1.2 0-2-.9-2.2-2.4l-1.2-9.2c-.1-1.1.4-1.9 1.3-2.2v-.9c0-1.3.6-2.3 1.8-2.5v-1c0-2.3 1.2-4 3.2-4z"/><path class="drop" d="M11 2.9c1.3 0 2 1 2 2.6 0 2.3-1.1 4.4-2 7.2-.9-2.8-2-4.9-2-7.2 0-1.6.7-2.6 2-2.6z"/></svg>';

/** Who is in the valley, in their colour, the visitor's own first: a small whale for one who flies, an upright form for one on foot. */
export class CompanyList {
  constructor() { this.el = Object.assign(document.createElement('ul'), { id: 'company', hidden: true }); this.el.setAttribute('role', 'status'); this.shown = new Map(); }

  /** @param {{color:string, afoot:boolean}[]} crew */
  show(crew) {
    const here = new Set(crew.map((c) => c.color));
    this.el.hidden = !crew.length; this.el.setAttribute('aria-label', `Visitors here: ${crew.length}, on foot: ${crew.filter((c) => c.afoot).length}`);
    for (const [c, el] of this.shown) if (!here.has(c)) { this.shown.delete(c); el.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.4 }], { duration: 400 }).onfinish = () => el.remove(); }
    crew.forEach(({ color, afoot }, i) => {
      let el = this.shown.get(color); const before = el?.dataset.is, is = afoot ? 'walker' : 'whale';
      if (!el) { el = document.createElement('li'); el.style.color = color; this.shown.set(color, el); this.el.append(el); el.animate([{ opacity: 0, translate: '0 -6px' }, { opacity: 1, translate: '0 0' }], { duration: 600, easing: 'ease-out' }); }
      if (before !== is) { el.dataset.is = is; el.innerHTML = afoot ? WALKER : WHALE; if (before) el.firstChild.animate([{ opacity: 0, scale: 0.5 }, { opacity: 1, scale: 1 }], { duration: 350, easing: 'ease-out' }); }
      el.classList.toggle('own', i === 0); if (i === 0 && this.el.firstChild !== el) this.el.prepend(el);
    });
  }

  /** One of them has taken in a seed: a ring in its colour. */
  gather(whose, color) { this.shown.get(whose)?.animate([{ boxShadow: `0 0 0 0 ${color}`, scale: 1 }, { boxShadow: `0 0 0 3px ${color}`, scale: 1.3, offset: 0.25 }, { boxShadow: `0 0 0 9px transparent`, scale: 1 }], { duration: 1300, easing: 'ease-out' }); }
}
