import * as THREE from 'three';
import { MOST, REGROW } from '../../server/Room.js';
import { clamp, smoothstep } from '../core/math.js';
import { shared } from '../core/uniforms.js';
import { DAY_SECONDS } from '../atmosphere/DayCycle.js';
import { Motes } from '../seeds/Motes.js';
import { NOSE } from '../seeds/seedPhysics.js';
import { COLOURS, HULLS, LIGHTS } from './colours.js';
import { Link } from './Link.js';
import { Track } from './Track.js';
import { Wakes } from './Wakes.js';
import { FIN_TIP, whaleGeometry } from './whaleGeometry.js';
import { whaleMaterial, whaleShadow } from './whaleMaterial.js';
import { TALL, walkerGeometry } from './walkerGeometry.js';
import { walkerMaterial, walkerShadow } from './walkerMaterial.js';

const SOON = 20;                        // seconds until a seed that is always there (REGIONS) stands again for a visitor who gathers by themselves
const FAR = 5000;                      // metres beyond which a craft is not drawn
const TELL = { near: 100, far: 330, rest: 1000, alone: 12000 }; // milliseconds between two messages: with others close by, far off, while standing still, and with nobody there to see
const STROLL = { near: 300, far: 1000, close: 400 }; // the same on foot, which is slower and goes on for longer; and what is close by then
const HOVER = 0.32;                    // metres between the ground and one on foot
const TURNS = 1.6;                     // seconds in which one form passes into the other as somebody takes off or sets foot on the ground
const AWAY = 500;                      // metres
const GONE = 2;                        // told in place of a gait by one who no longer wishes to be seen
const CLOSE = 1200;                    // metres that count as close by
const LOST = 9000;                     // milliseconds of silence after which a craft fades
const GIFT = 3.2;                      // seconds the light of a seed stays in the craft that took it in

/**
 * Everyone else who is in the valley, each as a whale-shaped craft in a colour of their own, and
 * what they do with the seeds. One visitor's own craft is never drawn: they look out of it.
 *
 * Each computer flies its own craft and its own seeds and tells of them a few times a second; `Track`
 * makes a steady flight of what the others tell. A seed belongs to whoever tore it loose first, which the
 * room settles (server/Room.js); on all other screens it follows what its owner tells. Who is on foot
 * is an upright form that hovers where they really are and looks where they look. Six draw calls.
 */
export class Company extends THREE.Group {
  constructor(world) {
    super();
    this.name = 'company'; this.world = world;
    /** @type {Map<number, object>} */
    this.others = new Map(); this.held = new Map(); this.gone = new Map(); this.own = new Map(); this.drawn = new Set(); this.slot = -1; this.base = null; this.print = 0;
    const g = whaleGeometry(), each = (size) => new THREE.InstancedBufferAttribute(new Float32Array(MOST * size), size).setUsage(THREE.DynamicDrawUsage);
    for (const [k, n] of [['aHull', 3], ['aLight', 3], ['aGift', 3], ['aLife', 4]]) g.setAttribute(k, each(n));
    this.craft = new THREE.InstancedMesh(g, whaleMaterial(), MOST);
    Object.assign(this.craft, { frustumCulled: false, castShadow: true, receiveShadow: true, customDepthMaterial: whaleShadow(), count: 0, visible: false }); this.craft.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const upright = walkerGeometry(); for (const [k, n] of [['aHull', 3], ['aLight', 3], ['aGift', 3], ['aLife', 4]]) upright.setAttribute(k, each(n));
    this.walkers = new THREE.InstancedMesh(upright, walkerMaterial(), MOST);
    Object.assign(this.walkers, { frustumCulled: false, castShadow: true, receiveShadow: true, customDepthMaterial: walkerShadow(), count: 0, visible: false }); this.walkers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wakes = new Wakes(MOST); this.motes = new Motes(MOST * 7); this.wakes.visible = this.motes.visible = false;
    this.add(this.craft, this.walkers, this.wakes, this.motes);
    this.mine = { at: new THREE.Vector3(), velocity: new THREE.Vector3(), facing: new THREE.Quaternion(), boost: 0, when: 0, told: 0, moved: 0, last: { at: new THREE.Vector3(), facing: new THREE.Quaternion() } };
    this.link = new Link({ hello: () => this.#hello(), hear: (m) => this.#hear(m), lost: () => this.#lost() });
  }

  /** Go in. Resolves once the room has answered, or after `most` milliseconds: nobody waits for company that may not come. */
  join(most = 1500) {
    if (!this.link.url) return Promise.resolve();
    const answer = new Promise((r) => { this.entered = r; }); this.link.connect();
    return Promise.race([answer, new Promise((r) => setTimeout(r, most))]);
  }

  // ---- what all share: the hour, and the seconds by which trees and gliders move ----
  /** The world's seconds, or null when alone. */
  get time() { return this.base && this.base.time + (performance.now() - this.base.now) / 1000; }
  get hour() { return this.base && (this.base.hour + ((performance.now() - this.base.now) / 1000) * (24 / DAY_SECONDS)) % 24; }

  #hello() { const { cycle, time } = this.world; return [+time.toFixed(2), cycle.playing && !cycle.own ? +cycle.hour.toFixed(3) : null, this.slot, this.print]; }

  #hear([word, ...m]) {
    const now = performance.now();
    if (word === 'at') { const o = this.others.get(m[0]); if (o && m.length >= 14 && m.every(Number.isFinite)) this.#place(o, m.slice(1), now); return; }
    if (word === 'yes') {
      const [, slot, [ago, time, hour], others, gone, held] = m, first = !this.base;
      this.slot = slot; this.base = { now, time: time + ago, hour: hour + ago * (24 / DAY_SECONDS) };
      if (first) { this.world.time = this.time; if (this.world.cycle.playing && !this.world.cycle.own) this.world.cycle.seek(this.hour); }
      for (const [id, s, print, last] of others) this.#meet(id, s, print, last, now);
      this.#learn(gone, held); this.mine.told = 0; this.entered?.(); this.onChange?.();
    } else if (word === 'in') { this.#meet(m[0], m[1], m[2], null, now); this.mine.told = 0; this.onChange?.(); } // tell the newcomer at once where one is
    else if (word === 'out') this.#part(m[0]);
    else if (word === 'world') { const o = this.others.get(m[0]); if (o) o.print = m[1]; }
    else if (word === 'seeds') this.#learn(...m);
    else if (word === 'loose') { // another has it: should it be on its way to me as well, it turns round
      const s = this.#seed(m[0]); this.held.set(m[0], m[1]);
      if (s) { s.body.taken = true; if (s.body.loose && !s.body.led) { s.body.loose = false; s.body.wait = 1; } }
    } else if (word === 'home') { const [i] = m, by = this.held.get(i); this.#when(this.others.get(by), () => { this.#free(i, by); const s = this.#seed(i); if (s) s.body.taken = false; }); }
    else if (word === 'take') {
      const [i, id, seconds] = m, o = this.others.get(id); this.gone.set(i, now + seconds * 1000);
      this.#when(o, () => { this.#free(i, id); const s = this.#seed(i); if (!s) return; s.body.taken = false; if (!o || !o.there) { this.seeds.vanish(i); return; } o.gift = 1; o.tone.copy(s.tone); this.seeds.taken(i, o.track); this.onGift?.(o, s.color); });
    }
  }

  #place(o, numbers, now) { o.heard = now; o.hidden = numbers[12] === GONE; if (!o.hidden) o.track.hear(numbers, now); }

  /** What another did is shown when their craft, which is seen a little late, gets there. */
  #when(o, run) { const last = o?.track.told.at(-1); if (last) o.due.push({ stamp: last.stamp, run }); else run(); }

  #free(i, by) { if (this.held.get(i) === by) this.held.delete(i); }
  #seed(i) { return this.seeds?.list[i]; }

  #meet(id, slot, print, last, now) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= MOST) return;
    const o = { id, slot, print, color: COLOURS[slot], track: new Track(), heard: now, there: 0, afoot: false, walks: 0, gift: 0, tone: new THREE.Color(), due: [], tips: [Wakes.memory(), Wakes.memory()], phase: slot * 2.4 };
    if (last) this.#place(o, last, now);
    this.others.set(id, o);
  }

  #part(id) {
    const o = this.others.get(id);
    if (!o) return;
    o.due.forEach((d) => d.run()); o.due.length = 0; o.left = true; // it fades out before it is forgotten
    for (const [i, by] of this.held) if (by === id) { this.held.delete(i); const s = this.#seed(i); if (s) s.body.taken = false; }
    this.onChange?.();
  }

  #lost() { for (const id of [...this.others.keys()]) this.#part(id); this.held.clear(); this.onChange?.(); }

  #learn(gone, held) {
    const now = performance.now();
    this.gone = new Map(gone.map(([i, left]) => [i, now + left * 1000])); this.held = new Map(held);
    for (const [i, until] of this.own) if (until > now) { if (!(this.gone.get(i) > until)) this.gone.set(i, until); } else this.own.delete(i);
    this.seeds?.list.forEach((s, i) => { s.body.taken = this.held.has(i); if (this.gone.has(i)) this.seeds.vanish(i); else if (s.state === 'collected') this.seeds.grow(i); });
  }

  /** A world has been grown anew, this one's seeds with it. `print` is the same for all in whose world the same things stand, whichever regions they have open. */
  adopt(seeds, print) {
    this.seeds = seeds;
    // Whoever keeps their real place to themselves takes seeds by themselves too: to tell of one would tell where they stand.
    seeds.onLoose = (i) => { if (this.secret) return; this.drawn.add(i); this.link.send('loose', i); this.mine.told = 0; };
    seeds.onHome = (i) => { if (this.drawn.delete(i)) this.link.send('home', i); };
    if (print === this.print) return;
    this.print = print; this.own.clear(); this.drawn.clear(); this.gone.clear(); this.held.clear(); this.link.send('world', print);
  }

  /** The seeds of a region have taken their places: which of them others have, and which are gone, is known already. */
  settle() { const now = performance.now(); if (this.base) this.#learn([...this.gone].filter(([, t]) => t > now).map(([i, t]) => [i, (t - now) / 1000]), [...this.held]); }

  /** The visitor has taken in a seed. */
  gathered(i) {
    if (!this.base && !this.#seed(i)?.always) return; // alone it stays gone for the visit
    const until = performance.now() + REGROW * 1000, known = this.drawn.delete(i); this.gone.set(i, until);
    if (this.secret || !known) { this.own.set(i, until); if (known) this.link.send('home', i); return; }
    this.#tell(performance.now(), i); this.link.send('take', i); // its last place first, at the nose
  }

  /** Each frame: whether the visitor is on foot, and wishes to be seen. Whoever does not is silent until they have flown well away from where they stood, or taking off would tell it. */
  go(afoot, share) {
    if (afoot !== this.afoot) { this.afoot = afoot; this.onChange?.(); }
    const { x, z } = this.mine.at;
    if (afoot) { this.secret = !share; if (this.secret) (this.stood ??= {}, this.stood.x = x, this.stood.z = z); else this.stood = null; }
    else if (this.stood && Math.hypot(x - this.stood.x, z - this.stood.z) > AWAY) { this.stood = null; this.secret = false; }
    else this.secret = !!this.stood;
  }

  /** Before the seeds move: where the others are now, and the seeds they are drawing in. */
  lead(dt) {
    const now = performance.now(), list = this.seeds?.list ?? [], led = new Set();
    for (const [i, until] of this.gone) if (now > until - (list[i]?.always && (this.secret || !this.base) ? (REGROW - SOON) * 1000 : 0)) { this.gone.delete(i); this.own.delete(i); this.seeds?.grow(i); }
    for (const o of this.others.values()) {
      o.track.update(now, dt); if (o.track.afoot !== o.afoot) { o.afoot = o.track.afoot; this.onChange?.(); }
      const here = o.track.known && !o.left && !o.hidden && now - o.heard < Math.max(LOST, o.track.told.length < 2 ? 20000 : 0);
      o.there = clamp(o.there + (here ? dt / 0.8 : -dt / 0.8)); o.gift = Math.max(0, o.gift - dt / GIFT);
      if (o.left && !o.there) { this.others.delete(o.id); this.onMove?.(o.slot, o.track.at, 0); continue; }
      const { at, velocity, seeds } = o.track, when = o.track.moment(now);
      while (o.due.length && o.due[0].stamp <= when + 8) o.due.shift().run();
      if (!o.there) o.walks = +o.track.afoot; else o.walks = clamp(o.walks + (o.track.afoot ? dt : -dt) / TURNS);
      if (o.track.afoot) { o.ground = this.world.field.heightAt(at.x, at.z); const up = at.y - o.ground - 1.6; at.y = o.ground + 1.6 + Math.max(0, up) * smoothstep(1, 3, up); /* who jumps is seen to rise */ o.pace = (o.pace ?? 0) + (Math.min(1, Math.hypot(velocity.x, velocity.z) / 1.4) - (o.pace ?? 0)) * Math.min(1, 2 * dt); }
      else at.y = Math.max(at.y, this.world.field.heightAt(at.x, at.z) + 1.4);
      if (o.left || o.print !== this.print) continue;
      for (const [i, s] of seeds) {
        const seed = list[i], b = seed?.body;
        if (!b || seed.state === 'collected' || this.held.get(i) !== o.id) continue;
        led.add(i); goal.copy(at).add(s.at);
        if (b.led !== o.id) { b.led = o.id; b.loose = true; b.since = 0; b.astray = (b.astray ?? new THREE.Vector3()).subVectors(b.at, goal); }
        b.since += dt; b.astray.multiplyScalar(Math.exp(-5 * dt));
        b.at.copy(goal).add(b.astray); b.velocity.copy(s.velocity).add(velocity); b.facing.slerp(s.facing, smoothstep(0, 0.35, b.since)); b.whirl.set(0, 0, 0);
        const off = s.at.length(); b.free = s.free; b.near = 1 / (1 + (Math.max(0, off - 8) / 30) ** 2); b.close = Math.max(0, off - NOSE);
        b.at.y = Math.max(b.at.y, this.world.field.heightAt(b.at.x, b.at.z) + b.girth * clamp((off - NOSE) / 7, 0.1));
      }
    }
    list.forEach((s, i) => { const b = s.body; if (b.led && !led.has(i)) { b.led = 0; b.loose = false; b.wait = 2; b.close = undefined; } }); // let go of: it drifts home by itself
  }

  /** After everything has moved: draw the others, and tell them of oneself. */
  update(dt, camera, boost) {
    const now = performance.now(), { mine, craft, wakes, motes } = this, p = goal.setFromMatrixPosition(camera.matrixWorld), pause = (now - mine.when) / 1000;
    if (pause > 0) { v.subVectors(p, mine.at).divideScalar(pause); if (v.length() > 400 || pause > 0.5) mine.velocity.set(0, 0, 0); else mine.velocity.lerp(v, 1 - Math.exp(-25 * pause)); }
    const facing = this.afoot ? level(camera.quaternion) : camera.quaternion; // others see a craft, and it does not nod with the phone in one's hand
    if (this.afoot ? p.distanceTo(mine.last.at) > 0.15 || facing.angleTo(mine.last.facing) > 0.07 : p.distanceTo(mine.at) > 0.02 || facing.angleTo(mine.facing) > 0.002) mine.moved = now;
    mine.at.copy(p); mine.facing.copy(facing); mine.boost = boost; mine.when = now;

    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const night = shared.uGlow.value, { aHull, aLight, aGift, aLife } = craft.geometry.attributes; let n = 0, m = 0, nearest = Infinity; this.met = Infinity;
    wakes.begin(); motes.begin();
    for (const o of this.others.values()) {
      const { at, velocity, facing } = o.track, away = at.distanceTo(p), speed = velocity.length();
      if (!o.left && !o.hidden) { nearest = Math.min(nearest, away); if (o.track.afoot && o.there > 0.5) this.met = Math.min(this.met, away); }
      this.onMove?.(o.slot, at, o.there * (o.track.afoot ? 0.3 : 0.55 + 0.5 * o.gift + 0.2 * o.track.boost));
      if (!o.there || away > FAR) continue;
      if (!o.track.afoot) o.tips.forEach((memory, k) => wakes.put(memory, tip.copy(FIN_TIP).setX(FIN_TIP.x * (k ? 1 : -1) * (1 - 0.2 * o.track.boost)).applyQuaternion(facing).add(at), dt, LIGHTS[o.slot], o.there * smoothstep(5, 24, speed) * (0.5 + 0.5 * o.track.boost)));
      if (o.gift > 0.01) { // the taking of a seed is seen from afar: its thread of light flares up from the craft and is drawn in, and two hoops in its colour run out round it
        const t = 1 - o.gift, near = smoothstep(6, 25, away);
        motes.put(at, 0.32, o.tone, near * smoothstep(0, 0.05, t) * o.gift ** 0.7, 120 * o.gift ** 1.5);
        for (const late of [0, 0.13]) { const h = (t - late) / 0.62; if (h > 0 && h < 1) motes.put(at, 4 + 24 * (1 - (1 - h) ** 3), o.tone, near * (1 - h) ** 1.2, -1); }
        motes.put(at, 5 + 17 * (1 - Math.exp(-6 * t)), o.tone, near * smoothstep(0, 0.03, t) * (1 - smoothstep(0.1, 0.6, t)));
      }
      ball.center.copy(at); ball.radius = away < 260 ? 45 : 5; // one out of view may still cast its shadow into it
      if (!frustum.intersectsSphere(ball)) continue;
      const flies = o.there * (1 - o.walks);
      if (o.walks) this.#stand(o, m++, away, night, o.there * o.walks);
      if (!flies) continue;
      craft.setMatrixAt(n, matrix.compose(at, facing, ONE));
      HULLS[o.slot].toArray(aHull.array, n * 3); LIGHTS[o.slot].toArray(aLight.array, n * 3); o.tone.toArray(aGift.array, n * 3);
      aLife.array.set([o.phase, o.track.boost, o.gift, flies], n * 4); n++;
      motes.put(at, 3.4 + 2 * o.gift, o.gift > 0.05 ? o.tone : LIGHTS[o.slot], flies * (0.45 * Math.max(0.5 * night, smoothstep(120, 600, away)) + 0.4 * o.gift) * smoothstep(8, 30, away)); // from afar a point of light in its colour
    }
    craft.count = n; craft.visible = n > 0; this.walkers.count = m; this.walkers.visible = m > 0;
    if (m) for (const a of [this.walkers.instanceMatrix, ...['aHull', 'aLight', 'aGift', 'aLife'].map((k) => this.walkers.geometry.attributes[k])]) a.needsUpdate = true;
    if (n) for (const a of [craft.instanceMatrix, aHull, aLight, aGift, aLife]) a.needsUpdate = true;
    wakes.end(); motes.end();

    const busy = this.seeds?.list.some((s) => s.state === 'attracting' && !s.body.led), every = !this.others.size ? TELL.alone : busy ? TELL.near : this.afoot ? (now - mine.moved > 400 ? TELL.rest : nearest < STROLL.close ? STROLL.near : STROLL.far) : (nearest < CLOSE && now - mine.moved < 400) ? TELL.near : now - mine.moved > 400 ? TELL.rest : TELL.far;
    if (this.link.open && (now - mine.told >= every - 4 || (this.secret && this.seen))) this.#tell(now);
  }

  /** One on foot, over the true place: upright, turned as they turn, leaning a little into their way. */
  #stand(o, i, away, night, there) {
    const { at, facing } = o.track, { walkers, motes } = this, { aHull, aLight, aGift, aLife } = walkers.geometry.attributes, time = shared.uTime.value, h = (x, z) => this.world.field.heightAt(x, z);
    flat.setFromQuaternion(facing, 'YXZ'); flat.set(-0.09 * (o.pace ?? 0) + 0.015 * Math.sin(time * 0.8 + o.phase), flat.y, 0.02 * Math.sin(time * 0.6 + o.phase * 2));
    const over = HOVER + 0.05 * Math.sin(time * 1.1 + o.phase); goal.set(at.x, at.y - 1.6 + over, at.z); // taking off, it goes up with the craft it turns into
    o.ground = h(at.x, at.z);
    walkers.setMatrixAt(i, matrix.compose(goal, even.setFromEuler(flat), ONE));
    HULLS[o.slot].toArray(aHull.array, i * 3); LIGHTS[o.slot].toArray(aLight.array, i * 3); o.tone.toArray(aGift.array, i * 3); aLife.array.set([o.phase, o.pace ?? 0, o.gift, there], i * 4);
    v.set(h(at.x - 0.8, at.z) - h(at.x + 0.8, at.z), 1.6, h(at.x, at.z - 0.8) - h(at.x, at.z + 0.8)).normalize();
    if (away < 500) motes.lay(tip.set(at.x, o.ground, at.z), 0.72, v, there * smoothstep(500, 250, away) * (night > 0.5 ? 0.35 : 0.6));
    motes.put(tip.set(at.x, goal.y + 1.7, at.z), 0.9 + o.gift, o.gift > 0.05 ? o.tone : LIGHTS[o.slot], there * (0.4 * Math.max(0.6 * night, smoothstep(40, 200, away)) + 0.4 * o.gift) * smoothstep(2, 7, away));
    motes.put(tip.setY(goal.y + TALL + 0.15), 0.035, LIGHTS[o.slot], there * smoothstep(18, 50, away) * smoothstep(1700, 1200, away), 26); // to be found from afar, as seeds are
  }

  #tell(now, last = -1) {
    if (!this.link.open) return;
    if (this.secret && this.seen) { this.seen = false; this.mine.told = now; this.link.send('at', Math.round(now), 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, GONE); return; } // the room remembers the last place told, for newcomers: it must forget the real one
    if (this.secret) { if (now - this.mine.told >= TELL.alone) { this.mine.told = now; this.link.send('still'); } return; } // a real place is told to nobody unasked, only that one is still here
    const { mine: m } = this, out = [Math.round(now), ...cm(m.at), ...fine(m.facing), ...cm(m.velocity), +m.boost.toFixed(2), this.afoot ? 1 : 0]; this.seen = this.afoot; m.last.at.copy(m.at); m.last.facing.copy(m.facing);
    (this.seeds?.list ?? []).forEach((s, i) => { const b = s.body; if (b.loose && !b.led && (s.state !== 'collected' || i === last) && out.length < 13 + 36) out.push(i, ...cm(v.subVectors(b.at, m.at)), ...cm(v.subVectors(b.velocity, m.velocity)), ...fine(b.facing), +b.free.toFixed(2)); });
    m.told = now; this.link.send('at', ...out);
  }

  /** Everyone begins at the same spot: a newcomer is set down beside those who are still there. */
  makeRoom(camera, surfaceAt) {
    const taken = [...this.others.values()].map((o) => o.track.told.at(-1)?.at).filter(Boolean); if (!taken.length) return;
    const from = camera.position.clone(), high = from.y - surfaceAt(from.x, from.z), right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), back = new THREE.Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
    for (let i = 0; i < 40; i++) {
      const row = Math.floor(i / 5), k = i % 5, side = Math.ceil(k / 2) * (k % 2 ? 1 : -1) * 13; // five abreast, then the next row
      goal.copy(from).addScaledVector(right, side).addScaledVector(back, row * 14); const y = surfaceAt(goal.x, goal.z) + high;
      if (y > from.y + 7 || taken.some((t) => t.distanceTo(goal) < 11)) continue;
      camera.position.set(goal.x, y, goal.z); return;
    }
  }

  /** Light each craft sheds on the ground after dark, for GlowField: one pool for each colour. */
  pools() { return LIGHTS.map((color, i) => ({ x: 0, z: 0, reach: 30, color, phase: i / MOST, period: 7, strength: 0 })); }

  /** For the map. */
  get crowd() { return [...this.others.values()].filter((o) => o.there > 0.3).map((o) => { v.set(0, 0, -1).applyQuaternion(o.track.facing); return { x: o.track.at.x, z: o.track.at.z, heading: Math.atan2(v.x, -v.z), color: o.color, afoot: o.track.afoot }; }); }
  /** All who are here, one's own first: their colour, and whether they are on foot; empty when alone for want of a line. */
  get crew() { return this.link.open && this.slot >= 0 ? [{ color: COLOURS[this.slot], afoot: !!this.afoot }, ...[...this.others.values()].filter((o) => !o.left).map(({ color, afoot }) => ({ color, afoot }))] : []; }
}
const flat = new THREE.Euler(), even = new THREE.Quaternion(), level = (q) => { flat.setFromQuaternion(q, 'YXZ'); flat.x *= 0.15; flat.z = 0; return even.setFromEuler(flat); };
const cm = ({ x, y, z }) => [+x.toFixed(2), +y.toFixed(2), +z.toFixed(2)], fine = ({ x, y, z, w }) => [+x.toFixed(4), +y.toFixed(4), +z.toFixed(4), +w.toFixed(4)];
const goal = new THREE.Vector3(), v = new THREE.Vector3(), tip = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), matrix = new THREE.Matrix4(), view = new THREE.Matrix4(), frustum = new THREE.Frustum(), ball = new THREE.Sphere();
