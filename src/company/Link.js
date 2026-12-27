import { RELAY } from '../config.js';

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

/** Address of the relay, or null to be alone: `?alone=1`, or none set up. `?relay=8787` is one on this computer, for tests. */
function address() {
  if (params.get('alone') === '1') return null;
  if (/^\d{2,5}$/.test(params.get('relay') ?? '')) return `ws://127.0.0.1:${params.get('relay')}/together`;
  if (import.meta.env.DEV && import.meta.hot) return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/together`;
  return RELAY || null;
}

/**
 * The line to the relay (server/): short lists of numbers in both directions. It mends itself,
 * hangs up while the page is out of sight, and moves on to the next valley if one is full.
 * Everything works without it, only alone.
 */
export class Link {
  /** @param {{hello:() => any[], hear:(message:any[]) => void, lost:() => void}} o */
  constructor({ hello, hear, lost }) {
    this.url = address(); this.hello = hello; this.hear = hear; this.lost = lost; this.open = false; this.tries = 0; this.valley = 0;
    this.name = /^[\w-]{1,40}$/.test(params.get('room') ?? '') ? params.get('room') : 'valley'; // ?room=…: a valley for a circle of friends
    if (!this.url) return;
    document.addEventListener('visibilitychange', () => {
      clearTimeout(this.hide);
      if (document.hidden) this.hide = setTimeout(() => this.#close(), 8000); else if (this.wanted && !this.ws) this.connect();
    });
    addEventListener('pagehide', () => this.#close());
    addEventListener('pageshow', (e) => { if (e.persisted && this.wanted) this.connect(); });
  }

  connect() {
    this.wanted = true; clearTimeout(this.again);
    if (!this.url || this.ws) return;
    let ws; try { ws = new WebSocket(`${this.url}?room=${this.name}${this.valley ? `~${this.valley}` : ''}`); } catch { return; }
    this.ws = ws; this.full = false;
    ws.onopen = () => { if (ws === this.ws) ws.send(JSON.stringify(['hi', ...this.hello()])); };
    ws.onmessage = ({ data }) => {
      if (ws !== this.ws) return;
      let say; try { say = JSON.parse(data); } catch { return; }
      if (!Array.isArray(say)) return;
      if (say[0] === 'full') { this.full = true; return; }
      if (say[0] === 'yes') { this.open = true; this.tries = 0; }
      this.hear(say);
    };
    ws.onclose = () => {
      if (ws !== this.ws) return;
      this.ws = null; const was = this.open; this.open = false; if (was) this.lost();
      if (document.hidden) return;
      if (this.full && this.valley < 9) { this.valley++; this.connect(); return; }
      this.again = setTimeout(() => this.connect(), Math.min(60000, 1000 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6)); // not everyone at once
    };
  }

  #close() { const { ws } = this; clearTimeout(this.again); if (!ws) return; this.ws = null; const was = this.open; this.open = false; ws.close(); if (was) this.lost(); }

  send(...message) { if (this.open && this.ws.readyState === 1 && (message[0] !== 'at' || this.ws.bufferedAmount < 20000)) this.ws.send(JSON.stringify(message)); }
}
