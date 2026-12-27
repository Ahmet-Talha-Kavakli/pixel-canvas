# Pixel Canvas

A shared pixel canvas that everyone paints at the same time. Place a pixel and it shows up on every other screen right away.

It is a small codebase you can read in one sitting: a hand-written WebGL renderer, a WebSocket server, and no database.

![A sunset over a lake, painted on the 256 by 256 board](docs/screenshot.png)

## Run it

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000 in two browser windows and paint in one of them.

For production:

```bash
npm run build
npm start
```

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Port for the site and the WebSocket |
| `BOARD_FILE` | `data/board.bin` | Where the board is saved |

## Controls

| Action | How |
|---|---|
| Move | Drag |
| Zoom | Mouse wheel, or the + and - buttons |
| Preview a pixel | Click the board while zoomed in |
| Send your previews | `Enter`, or the Place button |
| Clear your previews | `Esc` |
| Brush, eraser, color picker | `B`, `E`, `I` |
| First nine colors | `1` to `9` |

The share button copies a link that opens the board at the same spot.

## How it works

**Rendering.** The board is a single 256 by 256 texture drawn on one quad. When a pixel changes, only that pixel is uploaded to the GPU. See [`lib/renderer.ts`](lib/renderer.ts).

**Sync.** A new client receives the whole board once, as a 64 KB binary message. After that the server collects changes and sends them to everyone every 100 ms. See [`server.mjs`](server.mjs).

**Charges.** Each pixel costs one charge, and charges refill every 3 seconds. Painting more raises your level, which raises the charge limit but never the refill speed. The server enforces this, so changing the client does not help.

**Saving.** The board is written to disk every 5 seconds when something has changed.

## Before you host it in public

This is a starting point, not a finished service. There are no accounts, charges reset when someone reconnects, and there is no moderation. It runs as one process, so a larger deployment would need shared state between servers. Add sign-in, rate limits by account or IP address, and moderation tools before opening it to strangers.

## License

[MIT](LICENSE). Made by [Ahmet Talha Kavaklı](https://github.com/Ahmet-Talha-Kavakli), founder of [Cantelia](https://cantelia.ai).
