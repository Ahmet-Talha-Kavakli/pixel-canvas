// Canvas constants and message types shared by the client.
// server.mjs repeats the numeric constants, keep both in sync.

export const CANVAS_WIDTH = 256;
export const CANVAS_HEIGHT = 256;

export const BASE_CHARGES = 30;
export const MAX_CHARGES = 100;

export const PALETTE: string[] = [
  '#FFFFFF', '#E4E4E4', '#888888', '#222222',
  '#FFA7D1', '#E50000', '#E59500', '#A06A42',
  '#E5D900', '#94E044', '#02BE01', '#00D3DD',
  '#0083C7', '#0000EA', '#CF6EE4', '#820080',
  '#FF5C5C', '#FF914D', '#FFD93D', '#C5F26B',
  '#6EE7C7', '#4DD0E1', '#5C9DFF', '#9B7BFF',
  '#FF7BD5', '#B04632', '#6D482F', '#3A3A3A',
  '#5A5A5A', '#7A7A7A', '#0E0F12', '#000000',
];

// Pixels nobody has painted yet. Not part of the palette.
export const EMPTY = 255;
export const EMPTY_RGB: [number, number, number] = [0x14, 0x16, 0x1b];

export type Pixel = [x: number, y: number, color: number];

export interface Status {
  charges: number;
  nextChargeMs: number;
  level: number;
  pixels: number;
}

export type ServerMessage =
  | ({ t: 'init'; w: number; h: number; online: number } & Status)
  | ({ t: 'charges' } & Status)
  | { t: 'delta'; pixels: Pixel[] }
  | { t: 'online'; count: number }
  | { t: 'reject'; reason: 'no-charges' };

export type ClientMessage = { t: 'place'; pixels: Pixel[] };

// Levels raise the charge cap, never the refill speed.
export function capForLevel(level: number): number {
  return Math.min(MAX_CHARGES, BASE_CHARGES + (level - 1) * 2);
}
