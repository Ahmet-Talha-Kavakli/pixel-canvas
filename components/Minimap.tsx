'use client';

import { useEffect, useRef } from 'react';
import { PixelRenderer } from '@/lib/renderer';
import { CANVAS_WIDTH, CANVAS_HEIGHT } from '@/lib/protocol';
import styles from './Minimap.module.css';

const MM = 132; // minimap size in px

export function Minimap({ renderer, tick }: { renderer: PixelRenderer; tick: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = MM * dpr; c.height = MM * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, MM, MM);

    renderer.drawPreview(ctx, MM);

    const cam = renderer.cam;
    const cw = renderer.domCanvas.clientWidth;
    const ch = renderer.domCanvas.clientHeight;
    const vx0 = (-cam.x) / cam.scale;
    const vy0 = (-cam.y) / cam.scale;
    const vx1 = (cw - cam.x) / cam.scale;
    const vy1 = (ch - cam.y) / cam.scale;
    const sx = MM / CANVAS_WIDTH;
    const sy = MM / CANVAS_HEIGHT;

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, MM - 1, MM - 1);

    const rx = Math.max(0, vx0 * sx);
    const ry = Math.max(0, vy0 * sy);
    const rw = Math.min(MM, (vx1 - vx0) * sx);
    const rh = Math.min(MM, (vy1 - vy0) * sy);
    ctx.strokeStyle = '#6EE7C7';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.fillStyle = 'rgba(110,231,199,0.10)';
    ctx.fillRect(rx, ry, rw, rh);
  }, [renderer, tick]);

  const jump = (e: React.MouseEvent) => {
    const c = ref.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    const mx = (e.clientX - r.left) / MM * CANVAS_WIDTH;
    const my = (e.clientY - r.top) / MM * CANVAS_HEIGHT;
    const cam = renderer.cam;
    cam.x = renderer.domCanvas.clientWidth / 2 - mx * cam.scale;
    cam.y = renderer.domCanvas.clientHeight / 2 - my * cam.scale;
    renderer.markDirty();
  };

  return (
    <div className={`glass ${styles.pod}`}>
      <canvas ref={ref} className={styles.canvas} style={{ width: MM, height: MM }} onClick={jump} />
      <span className={styles.label}>256 × 256</span>
    </div>
  );
}
