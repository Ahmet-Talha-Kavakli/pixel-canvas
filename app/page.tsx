'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { PixelRenderer } from '@/lib/renderer';
import { useCanvasSocket } from '@/lib/useCanvasSocket';
import { PALETTE, type Pixel } from '@/lib/protocol';
import { Onboarding } from '@/components/Onboarding';
import { Minimap } from '@/components/Minimap';
import { UserChip } from '@/components/UserChip';
import styles from './page.module.css';

type Tool = 'brush' | 'eyedropper' | 'eraser';

export default function Page() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<PixelRenderer | null>(null);
  const boardRef = useRef<Uint8Array | null>(null);
  const version = useRef(0); // counts board updates

  const [selectedColor, setSelectedColor] = useState(5);
  const [tool, setTool] = useState<Tool>('brush');
  const [coord, setCoord] = useState<{ x: number; y: number } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [ghostCount, setGhostCount] = useState(0);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [view, setView] = useState(''); // changes whenever the minimap has to redraw

  const { state, place } = useCanvasSocket({
    onBoard: (board) => {
      boardRef.current = board;
      rendererRef.current?.setBoard(board);
      version.current++;
    },
    onDelta: (pixels) => {
      const r = rendererRef.current;
      if (!r) return;
      for (const [x, y, c] of pixels) r.setPixel(x, y, c);
      version.current++;
    },
  });

  const flashHint = useCallback((msg: string) => {
    setHint(msg);
    setTimeout(() => setHint((h) => (h === msg ? null : h)), 1700);
  }, []);

  useEffect(() => {
    if (state.rejectedAt) flashHint('Out of charges, wait a moment');
  }, [state.rejectedAt, flashHint]);

  useEffect(() => {
    if (!localStorage.getItem('pixel-canvas.seen')) {
      setShowOnboarding(true);
    }
  }, []);

  // Shared links open at ?x=&y=&zoom=
  const applyDeepLink = useCallback((r: PixelRenderer) => {
    const p = new URLSearchParams(location.search);
    const x = parseInt(p.get('x') || '', 10);
    const y = parseInt(p.get('y') || '', 10);
    const z = parseFloat(p.get('zoom') || '');
    if (!isNaN(x) && !isNaN(y)) {
      r.cam.scale = !isNaN(z) ? Math.min(64, Math.max(0.5, z)) : 16;
      r.cam.x = r.domCanvas.clientWidth / 2 - x * r.cam.scale;
      r.cam.y = r.domCanvas.clientHeight / 2 - y * r.cam.scale;
      r.markDirty();
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: PixelRenderer;
    try { renderer = new PixelRenderer(canvas); }
    catch (e) { flashHint('WebGL could not start'); console.error(e); return; }
    rendererRef.current = renderer;
    // The snapshot can arrive before the renderer is ready
    if (boardRef.current) renderer.setBoard(boardRef.current);
    setReady(true);

    let raf = 0;
    let deepLinked = false;
    let lastView = '';
    const loop = () => {
      renderer.render();
      if (!deepLinked && renderer.scale > 0 && renderer.domCanvas.width > 0) {
        applyDeepLink(renderer);
        deepLinked = true;
      }
      const key = `${Math.round(renderer.cam.x)},${Math.round(renderer.cam.y)},${renderer.cam.scale.toFixed(2)},${version.current}`;
      if (key !== lastView) { lastView = key; setView(key); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onResize = () => renderer.markDirty();
    window.addEventListener('resize', onResize);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); };
  }, [flashHint, applyDeepLink]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !renderer || !ready) return;

    let isDown = false, moved = false;
    let lastX = 0, lastY = 0, downX = 0, downY = 0;
    const rectPos = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    const onDown = (e: PointerEvent) => {
      isDown = true; moved = false;
      const p = rectPos(e);
      lastX = p.x; lastY = p.y; downX = p.x; downY = p.y;
      canvas.setPointerCapture(e.pointerId);
    };

    const onMove = (e: PointerEvent) => {
      const p = rectPos(e);
      const px = renderer.screenToPixel(p.x, p.y);
      setCoord(px.x >= 0 && px.x < 256 && px.y >= 0 && px.y < 256 ? px : null);
      if (!isDown) return;
      const dx = p.x - lastX, dy = p.y - lastY;
      if (Math.abs(p.x - downX) > 3 || Math.abs(p.y - downY) > 3) moved = true;
      renderer.pan(dx, dy);
      lastX = p.x; lastY = p.y;
    };

    const onUp = (e: PointerEvent) => {
      const p = rectPos(e);
      if (isDown && !moved) handleTap(renderer.screenToPixel(p.x, p.y));
      isDown = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      renderer.zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.15 : 1 / 1.15);
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('wheel', onWheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedColor, tool, state.charges]);

  const handleTap = (px: { x: number; y: number }) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const { x, y } = px;
    if (x < 0 || x >= 256 || y < 0 || y >= 256) return;
    if (!renderer.canPlace) { flashHint('Zoom in to paint'); return; }

    if (tool === 'eyedropper') {
      const c = renderer.colorAt(x, y);
      if (c >= 0) { setSelectedColor(c); setTool('brush'); flashHint('Color picked'); }
      else flashHint('Nothing painted here');
      return;
    }
    if (tool === 'eraser') {
      if (renderer.hasGhost(x, y)) { renderer.removeGhost(x, y); setGhostCount(renderer.ghostCount); }
      return;
    }
    if (renderer.hasGhost(x, y)) renderer.removeGhost(x, y);
    else if (renderer.ghostCount >= state.charges) { flashHint('Not enough charges'); return; }
    else renderer.addGhost(x, y, selectedColor);
    setGhostCount(renderer.ghostCount);
  };

  const commitGhosts = () => {
    const renderer = rendererRef.current;
    if (!renderer || renderer.ghostCount === 0) return;
    const list = renderer.ghostList();
    if (!place(list.map((g): Pixel => [g.x, g.y, g.c]))) {
      flashHint('Not connected, try again');
      return;
    }
    renderer.clearGhosts();
    setGhostCount(0);
    flashHint(`${list.length} ${list.length === 1 ? 'pixel' : 'pixels'} placed`);
  };

  const clearGhosts = () => {
    rendererRef.current?.clearGhosts();
    setGhostCount(0);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'b' || e.key === 'B') setTool('brush');
      else if (e.key === 'e' || e.key === 'E') setTool('eraser');
      else if (e.key === 'i' || e.key === 'I') setTool('eyedropper');
      else if (e.key === 'Enter') commitGhosts();
      else if (e.key === 'Escape') clearGhosts();
      else {
        const n = parseInt(e.key, 10);
        if (!isNaN(n) && n >= 1 && n <= 9) { setSelectedColor(n - 1); setTool('brush'); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });

  const share = async () => {
    const r = rendererRef.current;
    if (!r) return;
    const c = r.centerPixel();
    const url = `${location.origin}/?x=${c.x}&y=${c.y}&zoom=${r.scale.toFixed(1)}`;
    try { await navigator.clipboard.writeText(url); flashHint('Link copied'); }
    catch { flashHint(url); }
  };

  const chargeRatio = state.maxCharges ? state.charges / state.maxCharges : 0;
  const secs = Math.ceil(state.nextChargeMs / 1000);

  return (
    <main className={styles.root}>
      <canvas ref={canvasRef} className={styles.canvas} />

      <header className={styles.topbar}>
        <div className={`glass ${styles.topLeft}`}>
          <span className="wordmark" style={{ color: 'var(--text-hi)', fontSize: 15 }}>Pixel Canvas</span>
        </div>
        <div className={styles.topRightGroup}>
          <div className={`glass ${styles.levelPod}`} title="Pixels placed and level">
            <span className={`mono ${styles.levelNum}`}>{state.pixels}</span>
            <span className={styles.levelBadge}>Lv {state.level}</span>
          </div>
          <div className={`glass glass-interactive ${styles.onlinePod}`} onPointerMove={glassSpecular}>
            <span className={styles.pulse} data-on={state.connected} />
            <span className={`mono ${styles.onlineNum}`}>{state.online}</span>
          </div>
          <UserChip pixels={state.pixels} level={state.level} />
        </div>
      </header>

      <div className={`glass ${styles.toolbar}`}>
        <button className={styles.toolBtn} data-active={tool === 'brush'}
                onClick={() => setTool('brush')} title="Brush (B)">
          <BrushIcon />
        </button>
        <button className={styles.toolBtn} data-active={tool === 'eraser'}
                onClick={() => setTool('eraser')} title="Eraser (E)">
          <EraserIcon />
        </button>
        <button className={styles.toolBtn} data-active={tool === 'eyedropper'}
                onClick={() => setTool('eyedropper')} title="Pick a color (I)">
          <PickerIcon />
        </button>
        <div className={styles.toolDivider} />
        <button className={styles.toolBtn} onClick={() => rendererRef.current?.zoomCenter(1.3)} title="Zoom in">
          <span className={styles.zoomGlyph}>+</span>
        </button>
        <button className={styles.toolBtn} onClick={() => rendererRef.current?.zoomCenter(1 / 1.3)} title="Zoom out">
          <span className={styles.zoomGlyph}>−</span>
        </button>
      </div>

      {ready && rendererRef.current?.canPlace && (
        <div className={styles.crosshair}>
          <span className={styles.crossDot} />
        </div>
      )}

      {ready && rendererRef.current && (
        <Minimap renderer={rendererRef.current} tick={view} />
      )}

      <div className={styles.coordWrap}>
        {hint && <div className={`glass ${styles.hint}`}>{hint}</div>}
        <div className={styles.coordRow}>
          {coord && <div className={`glass ${styles.coord} mono`}>{coord.x}, {coord.y}</div>}
          <button className={`glass glass-interactive ${styles.shareBtn}`}
                  onPointerMove={glassSpecular} onClick={share} title="Share this spot">
            <ShareIcon />
          </button>
        </div>
      </div>

      <footer className={styles.hud}>
        <div className={`glass ${styles.chargePod}`}>
          <div className={styles.chargeRing} style={{ ['--ratio' as string]: chargeRatio }}>
            <span className={styles.droplet} data-full={state.charges >= state.maxCharges} />
          </div>
          <div className={styles.chargeText}>
            <span className={`mono ${styles.chargeNum}`} data-empty={state.charges <= 0}>
              {state.charges}<span className={styles.chargeMax}>/{state.maxCharges}</span>
            </span>
            <span className={styles.chargeSub}>
              {state.charges >= state.maxCharges ? 'full' : `next in ${secs}s`}
            </span>
          </div>
        </div>

        <div className={`glass ${styles.palette}`}>
          {PALETTE.map((hex, i) => (
            <button key={hex} className={styles.swatch} data-active={i === selectedColor}
                    style={{ background: hex }} title={hex} aria-label={`Color ${hex}`}
                    onClick={() => { setSelectedColor(i); setTool('brush'); }} />
          ))}
        </div>

        <div className={styles.commitGroup}>
          {ghostCount > 0 && (
            <button className={`btn-glass ${styles.clearBtn}`} onClick={clearGhosts}>Clear</button>
          )}
          <button className={`btn-primary ${styles.placeCta}`}
                  disabled={ghostCount === 0 || state.charges <= 0}
                  onClick={commitGhosts}>
            {ghostCount > 0 ? `Place ${ghostCount}` : 'Place'}
          </button>
        </div>
      </footer>

      {showOnboarding && (
        <Onboarding onClose={() => { setShowOnboarding(false); localStorage.setItem('pixel-canvas.seen', '1'); }} />
      )}
    </main>
  );
}

function glassSpecular(e: React.PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - r.left}px`);
  el.style.setProperty('--my', `${e.clientY - r.top}px`);
}

function BrushIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 9 9" shapeRendering="crispEdges">
      <rect x="5" y="1" width="3" height="3" fill="currentColor" />
      <rect x="3" y="3" width="3" height="3" fill="currentColor" opacity="0.7" />
      <rect x="1" y="5" width="2" height="2" fill="currentColor" />
      <rect x="1" y="7" width="1" height="1" fill="currentColor" opacity="0.5" />
    </svg>
  );
}
function EraserIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 9 9" shapeRendering="crispEdges">
      <rect x="2" y="3" width="5" height="4" fill="currentColor" opacity="0.85" />
      <rect x="2" y="6" width="5" height="1" fill="currentColor" />
    </svg>
  );
}
function PickerIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 9 9" shapeRendering="crispEdges">
      <rect x="6" y="1" width="2" height="2" fill="currentColor" />
      <rect x="4" y="2" width="1" height="1" fill="currentColor" />
      <rect x="5" y="3" width="1" height="1" fill="currentColor" />
      <rect x="6" y="4" width="1" height="1" fill="currentColor" />
      <rect x="3" y="4" width="2" height="1" fill="currentColor" opacity="0.7" />
      <rect x="2" y="5" width="2" height="1" fill="currentColor" opacity="0.7" />
      <rect x="1" y="6" width="2" height="2" fill="currentColor" opacity="0.7" />
    </svg>
  );
}
function ShareIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
      <path d="M11 5.5 8 2.5 5 5.5M8 2.5V10.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 9.5v3a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
