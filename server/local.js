import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { Room, roomName } from './Room.js';

/**
 * The relay on this computer, for `npm run dev` (vite.config.js puts it into the dev server) and
 * for tests: `node server/local.js 8787`. Just enough of the WebSocket protocol for short text messages.
 * @param {import('node:http').Server} server
 */
export function relay(server) {
  const rooms = new Map();
  server.on('upgrade', (req, socket) => {
    const name = roomName(req.url), key = req.headers['sec-websocket-key'];
    if (!name || !key) return; // not ours: Vite's own connection, perhaps
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`);
    socket.setNoDelay(true);
    const send = (code, body) => { if (!socket.writable) return; const n = body.length, head = n < 126 ? Buffer.from([0x80 | code, n]) : n < 65536 ? Buffer.from([0x80 | code, 126, n >> 8, n & 255]) : null; if (head) socket.write(Buffer.concat([head, body])); };
    const conn = { send: (text) => send(1, Buffer.from(text)), close: (why = 1000) => { send(8, Buffer.from([why >> 8, why & 255])); socket.end(); } };
    if (!rooms.has(name)) rooms.set(name, new Room());
    const room = rooms.get(name);
    if (!room.join(conn)) return conn.close(4001);
    let rest = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      rest = Buffer.concat([rest, chunk]);
      while (rest.length >= 2) {
        const code = rest[0] & 15, short = rest[1] & 127, at = short === 126 ? 4 : 2;
        if (short === 127 || !(rest[1] & 128)) return socket.destroy(); // far too long, or not from a browser
        if (rest.length < at + 4) return;
        const n = short === 126 ? rest.readUInt16BE(2) : short;
        if (rest.length < at + 4 + n) return;
        const mask = rest.subarray(at, at + 4), body = Buffer.from(rest.subarray(at + 4, at + 4 + n)); rest = rest.subarray(at + 4 + n);
        for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
        if (code === 1) room.hear(conn, body.toString()); else if (code === 8) conn.close(); else if (code === 9) send(10, body);
      }
    });
    const gone = () => { room.leave(conn); if (!room.crowd && rooms.get(name) === room && !room.gone.size) rooms.delete(name); };
    socket.on('close', gone); socket.on('error', gone);
  });
  return rooms;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createServer((_, res) => res.writeHead(404).end()), port = Number(process.argv[2]) || 8787;
  relay(server); server.listen(port, '127.0.0.1', () => console.log(`relay on ws://127.0.0.1:${port}/together`));
}
