// Realtime server: Next.js and a WebSocket endpoint on the same port.
//
// The server owns the board. Every placement is validated here, applied to a
// single in-memory array, and broadcast to all clients in small batches.

import { createServer } from 'node:http';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import next from 'next';
import { WebSocketServer } from 'ws';

const dev = !process.argv.includes('--prod');
const port = Number.parseInt(process.env.PORT || '3000', 10);
const boardFile = process.env.BOARD_FILE || 'data/board.bin';

// Keep these in sync with lib/protocol.ts
const W = 256;
const H = 256;
const COLORS = 32;
const EMPTY = 255;
const BASE_CHARGES = 30;
const MAX_CHARGES = 100;
const CHARGE_REGEN_MS = 3000;

const BROADCAST_MS = 100;
const SAVE_MS = 5000;

const levelFromPixels = (pixels) =>
  Math.max(1, Math.floor(Math.pow(pixels, 0.65) / Math.pow(30, 0.65)));

// Levels raise the charge cap, never the refill speed.
const capForLevel = (level) => Math.min(MAX_CHARGES, BASE_CHARGES + (level - 1) * 2);

async function loadBoard() {
  try {
    const saved = await readFile(boardFile);
    if (saved.length === W * H) return new Uint8Array(saved);
    console.warn(`Ignoring ${boardFile}: unexpected size`);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return new Uint8Array(W * H).fill(EMPTY);
}

const board = await loadBoard();
let unsaved = false;

async function saveBoard() {
  if (!unsaved) return;
  unsaved = false;
  try {
    await mkdir(dirname(boardFile), { recursive: true });
    // Write to a temporary file first so a crash cannot leave half a board.
    await writeFile(`${boardFile}.tmp`, board);
    await rename(`${boardFile}.tmp`, boardFile);
  } catch (err) {
    unsaved = true;
    console.error('Could not save the board:', err.message);
  }
}

const app = next({ dev });
const handle = app.getRequestHandler();
await app.prepare();

const server = createServer((req, res) => handle(req, res));
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
const clients = new Set();
let pending = []; // [x, y, color] changes waiting for the next broadcast

const send = (ws, msg) => {
  if (ws.readyState === ws.OPEN) ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
};
const broadcast = (msg) => {
  const text = JSON.stringify(msg);
  for (const ws of clients) send(ws, text);
};

setInterval(() => {
  if (pending.length === 0) return;
  const pixels = pending;
  pending = [];
  broadcast({ t: 'delta', pixels });
}, BROADCAST_MS);

setInterval(saveBoard, SAVE_MS);

wss.on('connection', (ws) => {
  // Charges live per connection. Tie them to accounts before running this in public.
  const me = { charges: BASE_CHARGES, lastRefill: Date.now(), pixels: 0, level: 1 };
  clients.add(ws);

  const refill = () => {
    const cap = capForLevel(me.level);
    const now = Date.now();
    if (me.charges >= cap) {
      me.lastRefill = now;
      return;
    }
    const gained = Math.floor((now - me.lastRefill) / CHARGE_REGEN_MS);
    if (gained > 0) {
      me.charges = Math.min(cap, me.charges + gained);
      me.lastRefill += gained * CHARGE_REGEN_MS;
    }
  };

  const status = () => ({
    charges: me.charges,
    nextChargeMs:
      me.charges >= capForLevel(me.level)
        ? 0
        : Math.max(0, CHARGE_REGEN_MS - (Date.now() - me.lastRefill)),
    level: me.level,
    pixels: me.pixels,
  });

  // Returns false once the player is out of charges.
  const place = (x, y, c) => {
    if (![x, y, c].every(Number.isInteger)) return true;
    if (x < 0 || x >= W || y < 0 || y >= H || c < 0 || c >= COLORS) return true;
    const i = y * W + x;
    if (board[i] === c) return true; // same color, costs nothing
    refill();
    if (me.charges <= 0) {
      send(ws, { t: 'reject', reason: 'no-charges' });
      return false;
    }
    board[i] = c;
    unsaved = true;
    me.charges -= 1;
    me.pixels += 1;
    me.level = levelFromPixels(me.pixels);
    pending.push([x, y, c]);
    return true;
  };

  send(ws, { t: 'init', w: W, h: H, online: clients.size, ...status() });

  // The full board goes out once as a binary frame, prefixed with a type byte.
  const snapshot = new Uint8Array(1 + board.length);
  snapshot[0] = 0x01;
  snapshot.set(board, 1);
  ws.send(snapshot);
  broadcast({ t: 'online', count: clients.size });

  const timer = setInterval(() => {
    refill();
    send(ws, { t: 'charges', ...status() });
  }, 1000);

  ws.on('message', (raw, isBinary) => {
    if (isBinary) return;
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (msg?.t !== 'place' || !Array.isArray(msg.pixels)) return;
    for (const p of msg.pixels.slice(0, MAX_CHARGES)) {
      if (Array.isArray(p) && !place(p[0], p[1], p[2])) break;
    }
    send(ws, { t: 'charges', ...status() });
  });

  ws.on('error', () => ws.terminate());
  ws.on('close', () => {
    clearInterval(timer);
    clients.delete(ws);
    broadcast({ t: 'online', count: clients.size });
  });
});

server.on('upgrade', (req, socket, head) => {
  // Other upgrades belong to Next.js (hot reload), so leave them alone.
  if ((req.url || '').split('?')[0] !== '/ws') return;
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await saveBoard();
    process.exit(0);
  });
}

server.listen(port, () => console.log(`Pixel Canvas is running at http://localhost:${port}`));
