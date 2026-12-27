'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BASE_CHARGES, CANVAS_HEIGHT, CANVAS_WIDTH, capForLevel,
  type ClientMessage, type Pixel, type ServerMessage, type Status,
} from './protocol';

export interface SocketState extends Status {
  connected: boolean;
  maxCharges: number;
  online: number;
  rejectedAt: number; // timestamp of the last refused placement
}

export function useCanvasSocket(handlers: {
  onBoard: (board: Uint8Array) => void;
  onDelta: (pixels: Pixel[]) => void;
}) {
  const socket = useRef<WebSocket | null>(null);
  const latest = useRef(handlers);
  latest.current = handlers;

  const [state, setState] = useState<SocketState>({
    connected: false,
    charges: BASE_CHARGES,
    maxCharges: BASE_CHARGES,
    nextChargeMs: 0,
    online: 0,
    level: 1,
    pixels: 0,
    rejectedAt: 0,
  });

  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const applyStatus = (s: Status, extra: Partial<SocketState> = {}) =>
      setState((prev) => ({
        ...prev,
        charges: s.charges,
        nextChargeMs: s.nextChargeMs,
        level: s.level,
        pixels: s.pixels,
        maxCharges: capForLevel(s.level),
        ...extra,
      }));

    function connect() {
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${scheme}://${location.host}/ws`);
      ws.binaryType = 'arraybuffer';
      socket.current = ws;

      ws.onopen = () => {
        if (alive) setState((s) => ({ ...s, connected: true }));
      };

      ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          const bytes = new Uint8Array(event.data);
          if (bytes[0] === 0x01) latest.current.onBoard(bytes.slice(1, 1 + CANVAS_WIDTH * CANVAS_HEIGHT));
          return;
        }
        const msg = JSON.parse(event.data) as ServerMessage;
        switch (msg.t) {
          case 'init': applyStatus(msg, { online: msg.online }); break;
          case 'charges': applyStatus(msg); break;
          case 'delta': latest.current.onDelta(msg.pixels); break;
          case 'online': setState((s) => ({ ...s, online: msg.count })); break;
          case 'reject': setState((s) => ({ ...s, rejectedAt: Date.now() })); break;
        }
      };

      ws.onclose = () => {
        if (!alive) return;
        setState((s) => ({ ...s, connected: false }));
        retry = setTimeout(connect, 1000);
      };
      ws.onerror = () => ws.close();
    }

    connect();
    return () => {
      alive = false;
      clearTimeout(retry);
      socket.current?.close();
    };
  }, []);

  // Returns false when the connection is down, so callers can keep their pixels.
  const place = useCallback((pixels: Pixel[]): boolean => {
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || pixels.length === 0) return false;
    const msg: ClientMessage = { t: 'place', pixels };
    ws.send(JSON.stringify(msg));
    return true;
  }, []);

  return { state, place };
}
