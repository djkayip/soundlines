import { DurableObject } from 'cloudflare:workers';
import { Room, roomName } from './Room.js';

/** The relay on Cloudflare: one Durable Object to a valley, asleep while nobody says anything. */
export class Valley extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.room = new Room({ saved: await ctx.storage.get('valley'), keep: (state) => { ctx.storage.put('valley', state); } });
      for (const ws of ctx.getWebSockets()) { const who = ws.deserializeAttachment(); if (who) this.room.restore(ws, who); } // woken again: they are still here
    });
  }
  async fetch() {
    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours);
    if (!this.room.join(ours)) ours.close(4001, 'full');
    return new Response(null, { status: 101, webSocket: theirs });
  }
  webSocketMessage(ws, text) { const who = this.room.hear(ws, text); if (who?.id) ws.serializeAttachment({ id: who.id, slot: who.slot, print: who.print }); }
  webSocketClose(ws) { this.room.leave(ws); }
  webSocketError(ws) { this.room.leave(ws); }
}

export default {
  async fetch(request, env) {
    const name = roomName(request.url), from = request.headers.get('Origin') ?? '';
    if (!name) return new Response('soundlines relay', { status: name === null && new URL(request.url).pathname === '/' ? 200 : 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426 });
    if (!env.ORIGINS.split(' ').includes(from)) return new Response('not from here', { status: 403 }); // so that other sites cannot use up the free allowance
    return env.VALLEY.get(env.VALLEY.idFromName(name), { locationHint: 'apac' }).fetch(request); // near Seoul
  },
};
