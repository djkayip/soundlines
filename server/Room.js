/**
 * One shared valley: who is in it, and which seeds are being drawn in or already gone. It passes
 * on what visitors say about themselves and settles who gets a seed. It knows nothing of how the
 * messages travel, so the same file serves the local relay (`local.js`) and Cloudflare (`worker.js`).
 *
 * Visitors are nameless: a number for the visit, a colour, where they fly. Nothing of it is kept.
 *
 * Messages are JSON lists that begin with a word.
 *   from a visitor   hi time hour wish print · world print · at stamp numbers… · loose seed · home seed · take seed
 *   from the room    yes id colour clock others gone held · in id colour print · world id print · seeds gone held
 *                    · out id · at id stamp numbers… · loose seed id · home seed · take seed id seconds · full
 *
 * Everyone sees everyone, for land and tracks are the same for all. `print` tells which forest a visitor
 * has grown (its seeds and where they hang): seeds are shared among those who have the same.
 */
export const MOST = 24;                 // visitors in one valley, each with a colour of their own (COLOURS in src/company/colours.js)
export const REGROW = 180;              // seconds until a new seed hangs where one was gathered: one day of this world
export const SEEDS = 64; // seeds a world may have, numbered from 0
const LONGEST = 700, NUMBERS = 13 + 3 * 12; // numbers in one `at`: a craft, and up to three seeds on their way to it
const PER_SECOND = 30, SILENT = 45000;  // messages a visitor may send, on average; and milliseconds without one after which they are gone

export class Room {
  /**
   * @param {object} [o]
   * @param {{since:number, time:number, hour:number, gone:[string, number][]}} [o.saved]  what `keep` was given last
   * @param {(state:object) => void} [o.keep]  told whenever the clock or the gathered seeds change
   */
  constructor({ saved, keep = () => {}, now = Date.now } = {}) {
    this.now = now; this.keep = keep;
    this.members = new Map(); // connection -> { id, slot, print, last, heard, purse }
    this.held = new Map();    // print:seed -> id of the visitor drawing it in
    this.gone = new Map(saved?.gone ?? []); // print:seed -> moment it grows back
    this.clock = saved ? { since: saved.since, time: saved.time, hour: saved.hour } : null;
  }

  #say(to, ...message) { try { to.send(JSON.stringify(message)); } catch { /* it is closing; leave() follows */ } }
  #tell(message, except, print) { const text = JSON.stringify(message); for (const [c, m] of this.members) if (c !== except && m.id && (print === undefined || m.print === print)) try { c.send(text); } catch { /* closing */ } }
  #save() { this.keep({ ...this.clock, gone: [...this.gone] }); }

  get crowd() { return this.members.size; }

  /** A connection opens. Returns false if there is no room left. */
  join(conn) {
    this.sweep();
    if (this.members.size >= MOST) { this.#say(conn, 'full'); return false; }
    this.members.set(conn, { id: 0, slot: -1, print: 0, last: null, heard: this.now(), purse: PER_SECOND });
    return true;
  }

  /** Someone who was here before the server slept. */
  restore(conn, { id, slot, print }) { this.members.set(conn, { id, slot, print, last: null, heard: this.now(), purse: PER_SECOND }); }

  leave(conn) {
    const m = this.members.get(conn);
    if (!m) return;
    this.members.delete(conn);
    this.#release(m); // each screen lets go of them on `out`
    if (m.id) this.#tell(['out', m.id]);
  }

  #release(m) { for (const [seed, id] of this.held) if (id === m.id) this.held.delete(seed); }

  /** Those who fell silent without a goodbye. */
  sweep() {
    const now = this.now(); this.swept = now;
    for (const [c, m] of this.members) if (now - m.heard > SILENT) { this.leave(c); try { c.close(1001); } catch { /* gone already */ } }
  }

  /** @returns {{id:number, slot:number, print:number}|undefined}  who it is, once they have said hello */
  hear(conn, text) {
    const m = this.members.get(conn), now = this.now();
    if (!m) return;
    m.purse = Math.min(PER_SECOND * 2, m.purse + ((now - m.heard) / 1000) * PER_SECOND); m.heard = now;
    if (typeof text !== 'string' || text.length > LONGEST || (m.purse -= 1) < 0) return;
    let say; try { say = JSON.parse(text); } catch { return; }
    if (!Array.isArray(say)) return;
    const [word, ...rest] = say;
    if (word === 'hi') { if (!m.id) this.#welcome(conn, m, rest); return m; }
    if (!m.id) return;
    if (now - (this.swept ?? 0) > 10000) this.sweep();
    if (word === 'at') {
      if (rest.length < 13 || rest.length > NUMBERS || (rest.length - 13) % 12 || !rest.every((n) => Number.isFinite(n) && Math.abs(n) < 1e10)) return;
      m.last = rest; this.#tell(['at', m.id, ...rest], conn);
      return;
    }
    if (word === 'world') {
      if (!Number.isInteger(rest[0])) return;
      this.#release(m); m.print = rest[0]; this.#say(conn, 'seeds', ...this.#seeds(m.print)); this.#tell(['world', m.id, m.print], conn);
      return m;
    }
    const [seed] = rest, key = `${m.print}:${seed}`;
    if (!Number.isInteger(seed) || seed < 0 || seed >= SEEDS) return;
    const holder = this.held.get(key), left = ((this.gone.get(key) ?? 0) - now) / 1000;
    if (word === 'loose') {
      if (left > 0) this.#say(conn, 'take', seed, 0, left);
      else if (holder && holder !== m.id) this.#say(conn, 'loose', seed, holder); // someone else was first
      else { this.held.set(key, m.id); this.#tell(['loose', seed, m.id], conn, m.print); }
    } else if (holder !== m.id) return;
    else if (word === 'home') { this.held.delete(key); this.#tell(['home', seed], conn, m.print); }
    else if (word === 'take') { this.held.delete(key); this.gone.set(key, now + REGROW * 1000); this.#save(); this.#tell(['take', seed, m.id, REGROW], conn, m.print); }
  }

  /** Seeds of one forest that are gone, with the seconds until they grow back, and those being drawn in, with who does. */
  #seeds(print) {
    const now = this.now(), mine = (map) => [...map].filter(([k]) => k.startsWith(`${print}:`)).map(([k, v]) => [Number(k.split(':')[1]), v]);
    for (const [k, until] of this.gone) if (until <= now) this.gone.delete(k);
    return [mine(this.gone).map(([s, until]) => [s, (until - now) / 1000]), mine(this.held)];
  }

  #welcome(conn, m, [time, hour, wish, print]) {
    const now = this.now(), others = [...this.members].filter(([c, o]) => c !== conn && o.id), taken = new Set(others.map(([, o]) => o.slot));
    m.print = Number.isInteger(print) ? print : 0;
    // The first to arrive brings the hour of day; whoever follows steps into it.
    if (!others.length || !this.clock) { this.clock = { since: now, time: Number.isFinite(time) ? Math.max(0, Math.min(time, 1e6)) : 0, hour: Number.isFinite(hour) ? Math.max(0, Math.min(hour, 24)) : 11 }; this.#save(); }
    m.slot = Number.isInteger(wish) && wish >= 0 && wish < MOST && !taken.has(wish) ? wish : Array.from({ length: MOST }, (_, i) => i).find((i) => !taken.has(i));
    const ids = new Set(others.map(([, o]) => o.id)); do m.id = 1 + Math.floor(Math.random() * 2 ** 31); while (ids.has(m.id));
    this.#say(conn, 'yes', m.id, m.slot, [(now - this.clock.since) / 1000, this.clock.time, this.clock.hour],
      others.map(([, o]) => [o.id, o.slot, o.print, o.last]), ...this.#seeds(m.print));
    this.#tell(['in', m.id, m.slot, m.print], conn);
  }
}

/** Room names a visitor may ask for; null for anything else. */
export const roomName = (url) => { const { pathname, searchParams } = new URL(url, 'http://x'), room = searchParams.get('room') ?? ''; return pathname === '/together' && /^[\w.~-]{1,64}$/.test(room) ? room : null; };
