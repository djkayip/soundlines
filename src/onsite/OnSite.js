import * as THREE from 'three';
import { beyond, clamp } from '../core/math.js';
import { FLY } from '../config.js';
import { lonLatToWorld } from '../data/projection.js';
import { regionAt } from '../open/Region.js';
import { Footing } from './Footing.js';
import { Heading, screenTurn } from './Heading.js';
import { Leap } from './Leap.js';
import { deviceOf, helpFor } from './help.js';

const EYE = 1.6;                   // metres above the ground
const PATIENCE = 20;               // seconds without a sign from the satellites before one is told
const CLOSEST = 4;                 // times two fingers can draw the view nearer: a seed 100 m off then looks as if it were 25 m away
const VAGUE = 40;                  // metres of uncertainty worth telling
const SAY = {                      // what the visitor is told, in Korean as the place names are
  tap: '눌러서 걷기를 시작하세요. 위치와 동작 사용을 허용해 주세요.',
  seek: '실제 위치를 찾고 있어요.',
  here: '이제 걸으면 이 세계에서도 함께 걸어요. 방향이 어긋나면 화면을 옆으로 밀어 맞추세요. 주변을 살피며 걸어 주세요. 걷는 모습은 다른 방문자에게도 보여요.',
  vague: (m) => `위치가 아직 흐릿해요 (±${Math.round(m)} m). 하늘이 트인 곳에서 더 잘 맞아요.`,
  wait: '이곳의 숲을 불러오고 있어요. 잠시만 기다려 주세요.',
  away: (home) => `지금 계신 곳은 이 골짜기 밖이라 ${home}에서 시작해요. 걸은 만큼 이곳에서도 움직여요.`,
  reach: '씨앗이 바로 앞에 있어요. 화면에서 씨앗을 눌러 보세요.',
  far: (m) => `씨앗까지 ${m} m예요. 조금 더 가까이 걸어가서 눌러 주세요.`,
  met: (m) => `${m} m쯤 떨어진 곳에 다른 사람이 걷고 있어요. 화면으로 둘러보세요.`,
  leap: '제자리에서 폴짝 뛰어 보세요. 높이 솟아올라요. 그대로 걸으면 하늘을 떠서 나아가고, 멈추면 천천히 내려와요. 뛰기 전에 주변을 살피고 휴대폰을 꼭 쥐어 주세요.',
  aloft: '걷는 동안 하늘에 뜬 채로 나아가요. 멈춰 서면 천천히 내려와요. 화면보다 발밑과 주변을 먼저 살펴 주세요.',
  still: '이 기기에는 방향 센서가 없거나 꺼져 있어요. 화면을 밀어 둘러보세요.',
};

/**
 * The visitor stands in the real valley, phone in hand: satellites and steps say where (`Footing`), gyroscope and compass
 * which way they look (`Heading`), and the world shows that very place, and others the visitor in it (`Company`).
 */
export class OnSite {
  /**
   * @param {(x:number, z:number) => number} ground
   * @param {(x:number, z:number, near:{x:number, z:number}, y?:number) => {x:number, z:number}} open  the nearest place that is not inside a trunk or a wall; `y`: for eyes at this height, who may pass over walls
   * @param {(x:number, z:number, y:number) => number} roof  underside of whatever masonry hangs above
   * @param {(x:number, z:number, y:number) => number} top  top of what lies below, ground or masonry
   */
  constructor(dom, ground, open, roof = () => Infinity, top = ground) {
    this.roof = roof; this.top = top; this.leap = new Leap(); this.apple = /iphone|ipad/.test(deviceOf(navigator).phone ?? '');
    this.ground = ground; this.open = open; this.on = false; this.footing = new Footing(); this.heading = new Heading();
    this.position = new THREE.Vector3(); this.aside = { x: 0, z: 0 }; this.want = { x: 0, z: 0 }; this.asked = { x: Infinity, z: 0 };
    this.home = { x: 0, z: 0 }; // where one begins who is not in the valley
    this.share = true;          // whether other visitors see where one is: all do, for now
    this.placed = false; this.note = null;
    this.zoom = this.pull = 1;  // how many times nearer everything is drawn, as through a telescope, and what the fingers ask for
    this.pinching = false;
    let finger = null, second = null, spread = 0; // two fingers pinch
    const apart = () => Math.max(20, Math.hypot(finger.x - second.x, finger.y - second.y));
    for (const k of ['gesturestart', 'gesturechange']) document.addEventListener(k, (e) => { if (this.on) e.preventDefault(); }, { passive: false }); // or Safari enlarges the page itself
    dom.addEventListener('pointerdown', (e) => { if (this.on && finger && !second && e.pointerId !== finger.id) { second = { id: e.pointerId, x: e.clientX, y: e.clientY }; finger.still = false; spread = apart(); dom.setPointerCapture(e.pointerId); } else if (this.on && !finger) { finger = { id: e.pointerId, x: e.clientX, y: e.clientY, from: [e.clientX, e.clientY], since: performance.now(), still: true }; dom.setPointerCapture(e.pointerId); } });
    dom.addEventListener('pointermove', (e) => {
      if (second && (e.pointerId === second.id || e.pointerId === finger.id)) {
        const one = e.pointerId === second.id ? second : finger; one.x = e.clientX; one.y = e.clientY;
        const now = apart(); this.closer(now / spread); spread = now; return;
      }
      if (finger?.id !== e.pointerId) return;
      if (finger.still && Math.hypot(e.clientX - finger.from[0], e.clientY - finger.from[1]) < 12) return; // a finger laid down is never quite still
      finger.still = false; const k = this.span / innerHeight; this.heading.nudge((e.clientX - finger.x) * k, (e.clientY - finger.y) * k); finger.x = e.clientX; finger.y = e.clientY;
    });
    for (const k of ['pointerup', 'pointercancel']) dom.addEventListener(k, (e) => {
      if (second && (e.pointerId === second.id || e.pointerId === finger.id)) { if (e.pointerId === finger.id) finger = { ...finger, ...second }; second = null; this.release(); return; } // the finger that stays goes on as before
      if (finger?.id !== e.pointerId) return; if (k === 'pointerup' && this.on && finger.still && performance.now() - finger.since < 700) this.onTouch?.((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2); finger = null; });
    this.span = 1.1;            // radians from the bottom of the view to its top
    document.addEventListener('visibilitychange', () => { if (!this.on || document.hidden) return; this.#wake(); if (this.blind === 'denied') this.#locate(); }); // back from the settings, perhaps: it may be allowed now
  }

  /** Draws the view nearer by so many times; past the limits it gives way less and less. */
  closer(times) { this.pinching = true; const p = (this.pull = clamp(this.pull * times, 0.3, CLOSEST * 3)); this.zoom = p > CLOSEST ? CLOSEST * (p / CLOSEST) ** 0.2 : p < 1 ? p ** 0.2 : p; }
  /** The fingers let go: it springs back. */
  release() { this.pinching = false; this.zoom = this.pull = 1; }


  /** Call straight from a press of a button: an iPhone asks for its sensors only then. */
  async start(heading = 0) {
    const ask = (E) => { try { return E?.requestPermission?.() ?? 'granted'; } catch { return 'denied'; } };
    const answers = Promise.allSettled([ask(window.DeviceOrientationEvent), ask(window.DeviceMotionEvent)]);
    const turn = (this.turn = (this.turn ?? 0) + 1);
    this.stop(); this.turn = turn; this.on = true; this.footing.reset(); this.leap.reset(); this.placed = false; this.anchor = null; this.away = false; this.blind = null; this.calm = false; this.asked.x = Infinity;
    if (!this.heading.known) { this.heading.trim = -heading; this.heading.tilt = 0; }
    this.#say('seek');
    const [facing] = await answers;
    if (turn !== this.turn || !this.on) return;
    if (facing.status === 'rejected') { this.#say('tap', true); return; } // opened by a link, without a press
    this.ears = new AbortController(); const { signal } = this.ears;
    this.barred = facing.value === 'denied'; this.saidStill = false;
    if (facing.value === 'granted') {
      addEventListener('deviceorientation', (e) => this.#turn(e), { signal });
      addEventListener('deviceorientationabsolute', (e) => { if (e.alpha === null) return; const now = performance.now(); if (!(now - this.heading.last < 500)) this.heading.turn(e.alpha, e.beta, e.gamma, now); this.heading.absolute(e.alpha, e.beta, e.gamma, now); }, { signal });
      addEventListener('devicemotion', ({ accelerationIncludingGravity: a }) => { if (!a || a.x === null) return; const now = performance.now(); this.footing.feel(a.x, a.y, a.z, this.heading.heading, now); if (this.leap.feel(a.x, a.y, a.z, now)) this.#leapt(); }, { signal });
    }
    this.#wake(); this.since = performance.now();
    this.#locate();
  }

  /** One has jumped, or pressed the space bar where there is nothing to jump with. */
  jump() { if (this.on && this.footing.known && !this.waits && this.leap.go()) this.#leapt(); }
  #leapt() { this.jumped = true; if (this.what === 'leap') this.note = null; }

  #locate() {
    if (!navigator.geolocation) { this.#lost('weak'); return; }
    if (this.watch !== undefined) navigator.geolocation.clearWatch(this.watch);
    this.watch = navigator.geolocation.watchPosition((p) => this.#fix(p), (e) => { if (e.code === 1 || !this.footing.known) this.#lost(e.code === 1 ? 'denied' : 'weak'); }, { enableHighAccuracy: true, maximumAge: 0, timeout: PATIENCE * 1000 });
  }

  stop() {
    this.on = false; this.release(); this.turn = (this.turn ?? 0) + 1; this.ears?.abort(); this.ears = null;
    if (this.watch !== undefined) navigator.geolocation.clearWatch(this.watch); this.watch = undefined;
    this.lock?.release?.().catch(() => {}); this.lock = null; this.note = null;
  }

  /** Keeps the screen from going dark while one walks. */
  async #wake() { try { const lock = await navigator.wakeLock?.request('screen'); if (this.on) this.lock = lock; else lock?.release(); } catch { /* low battery: it may refuse */ } }

  #turn(e) {
    if (e.alpha === null || e.beta === null) return;
    const now = performance.now(), { heading } = this, first = !heading.known;
    heading.turn(e.alpha, e.beta, e.gamma, now); if (first) heading.trim = 0;
    if (Number.isFinite(e.webkitCompassHeading)) heading.compass(e.webkitCompassHeading, e.webkitCompassAccuracy ?? 15, now); else if (e.absolute) heading.absolute(e.alpha, e.beta, e.gamma, now);
  }

  #fix({ coords: { longitude, latitude, accuracy, speed, heading } }) {
    const now = performance.now(); let [x, z] = lonLatToWorld(longitude, latitude);
    if (!this.anchor && accuracy > 1500) return;
    if (this.blind) { this.blind = null; this.footing.reset(); }
    this.refused = 0;
    if (!this.anchor) {
      this.away = beyond(x - FLY.cx, z - FLY.cz, FLY) > 0; // too far off to be shown: only one's steps count
      this.anchor = this.away ? { x: this.home.x - x, z: this.home.z - z } : { x: 0, z: 0 }; this.#say(this.away ? 'away' : 'here', false, this.homeName);
    } else if (this.away && beyond(x - FLY.cx, z - FLY.cz, FLY) < -50 && accuracy < 100) { this.away = false; this.anchor = { x: 0, z: 0 }; this.#say('here'); } // come to the valley
    x += this.anchor.x; z += this.anchor.z;
    this.footing.fix(x, z, accuracy, speed ?? undefined, Number.isFinite(heading) ? (heading * Math.PI) / 180 : undefined, now);
  }

  /** No place to be had, and why: one stands at the start, and can still look about and step out. */
  #lost(why) {
    if (this.blind === why || (this.anchor && this.footing.known)) return; // told already, or it was known and will be again
    if (!this.blind) this.footing.begin(this.home.x, this.home.z, performance.now());
    this.blind = why; if (why === 'denied') this.refused = (this.refused ?? 0) + 1; this.#help(why);
  }

  /** The name of the place where one begins who is not in the valley. */
  get homeName() { const r = regionAt(this.home.x, this.home.z); return r?.places?.[0].nameKo ?? '원흥역'; }

  /** Says at length what is wrong and what to do about it. */
  #help(why) { this.what = why === 'motion' ? 'motion' : 'blind'; this.told = performance.now(); this.note = { ...helpFor(why, deviceOf(navigator), this.refused > 1, this.homeName), press: true }; }

  /** The visitor has read it and goes on as things are. */
  dismiss() { this.calm = true; this.note = null; }

  #say(what, press = false, ...rest) { this.what = what; this.told = performance.now(); this.note = { text: typeof SAY[what] === 'function' ? SAY[what](...rest) : SAY[what], press }; }

  /** How far off the nearest seed is, and what a finger laid on one has done. */
  seeds(nearest, reach) {
    if (nearest > reach + 6) { this.met = false; if (this.what === 'reach') this.note = null; }
    else if (nearest < reach && !this.met && !this.note?.press && this.what !== 'wait') { this.met = true; this.#say('reach'); }
  }
  touched(answer) { if (!answer) return; if (!answer.near) this.#say('far', false, Math.round(answer.away)); else if (this.what === 'reach' || this.what === 'far') this.note = null; }

  /** Another one on foot has come near: metres to them. */
  others(nearest) {
    if (nearest > 110) this.greeted = false;
    else if (nearest < 80 && !this.greeted && !this.note) { this.greeted = true; this.#say('met', false, Math.round(nearest)); }
  }

  get facing() { return this.heading.facing; }

  /** While the land one is to be set down on is still being worked out. */
  get waiting() { return !!this.waits; }
  set waiting(on) { if (on === this.waiting) return; this.waits = on; if (!on) { this.placed = false; this.asked.x = Infinity; } if (on) this.#say('wait'); else if (!this.blind) this.#say(this.away ? 'away' : 'here', false, this.homeName); else if (this.calm) this.note = null; else this.#help(this.blind); }

  /** @returns {boolean}  whether the view has to be set down elsewhere rather than glide there */
  update(dt) {
    const now = performance.now(), { footing, heading, position: p } = this;
    heading.screen = screenTurn({ type: screen.orientation?.type, angle: screen.orientation?.angle, turned: window.orientation, apple: this.apple }, heading.known ? heading.raw : null, heading.screen);
    heading.update(dt);
    const { x, z } = footing.update(dt, now);
    if (this.on && this.since) { // what there is to say
      const vague = footing.accuracy > VAGUE && footing.fixed > 0 && !this.away;
      if (!heading.known && now - this.since > 2500 && !this.saidStill && this.what !== 'blind' && this.what !== 'tap' && !(this.barred && (!footing.known || now - this.told < 4000))) { this.saidStill = true; if (this.barred) this.#help('motion'); else this.#say('still'); }
      else if (this.what === 'here' && vague && now - this.told > 4000) this.#say('vague', false, footing.accuracy);
      else if (this.what === 'vague' && !vague) this.#say('here');
      else if (this.note && !this.note.press && this.what !== 'seek' && this.what !== 'vague' && this.what !== 'wait' && now - this.told > 9000) { const met = this.what === 'here'; this.note = null; if (met && footing.feels && !this.jumped) this.#say('leap'); }
    }
    if (!footing.known) return false;
    // The true place may be inside a trunk or a wall of this world: then one is led round it.
    // In the air one passes over walls, but not through trunks. Who stands still over masonry is led off it, to come down.
    const { leap } = this, walks = leap.aloft && footing.going(now), below = leap.aloft ? this.top(p.x, p.z, p.y) : 0, over = leap.aloft && below > this.ground(p.x, p.z) + 1.5 ? Math.max(0, below + EYE + 0.4 - this.level) : 0;
    if (!leap.aloft || walks) this.leaves = false; else if (over && leap.height < over + 3) this.leaves = true; // until one is down, or it would lead to and fro at the edge
    if (walks && leap.held > 0.6 && !this.flown && !this.note?.press) { this.flown = true; this.#say('aloft'); }
    if (Math.hypot(x - this.asked.x, z - this.asked.z) > 0.4 || (leap.aloft || this.flew) && !(now - this.askedAt < 400)) { this.askedAt = now; this.flew = leap.aloft && !this.leaves; /* led off masonry, one stays where one came down until one walks */ this.asked = { x, z }; const o = this.open(x, z, { x: x + this.aside.x, z: z + this.aside.z }, leap.aloft ? (this.leaves ? Infinity : p.y) : undefined); this.want.x = o.x - x; this.want.z = o.z - z; }
    const cut = footing.cut || !this.placed; footing.cut = false; this.placed = true;
    const ease = cut ? 1 : 1 - Math.exp((leap.aloft ? -0.8 : -1.6) * dt);
    this.aside.x += (this.want.x - this.aside.x) * ease; this.aside.z += (this.want.z - this.aside.z) * ease;
    p.x = clamp(x + this.aside.x, FLY.cx - FLY.x, FLY.cx + FLY.x); p.z = clamp(z + this.aside.z, FLY.cz - FLY.z, FLY.cz + FLY.z);
    const y = this.ground(p.x, p.z) + EYE, foot = this.level ?? y; this.level = cut ? y : Math.max(foot + (y - foot) * (1 - Math.exp((leap.height > 5 ? -1.2 : -5) * dt)), leap.height > 5 ? -Infinity : y - 0.4);
    p.y = this.level + leap.update(dt, leap.aloft ? this.roof(p.x, p.z, p.y) - this.level - 1.5 : Infinity, walks, over);
    return cut;
  }
}
