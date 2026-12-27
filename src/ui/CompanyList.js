/** The craft from above, as in the world (src/company/whaleGeometry.js). */
const WHALE = '<svg viewBox="0 0 22 24" aria-hidden="true"><path d="M11 1c2.2 0 3.6 2.4 3.6 5.6l6.6 7-1.6.4-5.4-2.6c-.5 3-1.4 5.6-2.3 7.4l3.6 3.4-4.5-.9-4.5.9 3.6-3.4C9.2 17 8.3 14.4 7.8 11.4L2.4 14l-1.6-.4 6.6-7C7.4 3.4 8.8 1 11 1z"/></svg>';

/** Who is in the valley: a small whale each, in their colour, the visitor's own first. */
export class CompanyList {
  constructor() { this.el = Object.assign(document.createElement('ul'), { id: 'company', hidden: true }); this.el.setAttribute('role', 'status'); this.shown = new Map(); }

  /** @param {string[]} colours */
  show(colours) {
    this.el.hidden = !colours.length; this.el.setAttribute('aria-label', `Visitors here: ${colours.length}`);
    for (const [c, el] of this.shown) if (!colours.includes(c)) { this.shown.delete(c); el.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.4 }], { duration: 400 }).onfinish = () => el.remove(); }
    colours.forEach((c, i) => {
      let el = this.shown.get(c);
      if (!el) { el = document.createElement('li'); el.innerHTML = WHALE; el.style.color = c; this.shown.set(c, el); this.el.append(el); el.animate([{ opacity: 0, translate: '0 -6px' }, { opacity: 1, translate: '0 0' }], { duration: 600, easing: 'ease-out' }); }
      el.classList.toggle('own', i === 0); if (i === 0 && this.el.firstChild !== el) this.el.prepend(el);
    });
  }

  /** One of them has taken in a seed: a ring in its colour. */
  gather(whose, color) { this.shown.get(whose)?.animate([{ boxShadow: `0 0 0 0 ${color}`, scale: 1 }, { boxShadow: `0 0 0 3px ${color}`, scale: 1.3, offset: 0.25 }, { boxShadow: `0 0 0 9px transparent`, scale: 1 }], { duration: 1300, easing: 'ease-out' }); }
}
