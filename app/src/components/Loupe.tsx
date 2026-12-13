// A magnifying loupe for placing click points: the photo around `at`, zoomed, with a crosshair on the exact
// point (image pixel coordinates, pixel (i, j) centred at (i + 0.5, j + 0.5)). It can also draw the corners already
// placed and the expected outlines of the patches around that point.
import { useEffect, useRef } from 'react';
import type { Pt } from '../lib/calibration/measure';

export const LOUPE_SIZE = 160;
/** Magnification in pixels of the source canvas (the display JPEG, about half the DNG grid: 8 = about 4 DNG pixels). */
export const LOUPE_ZOOM = 8;

export interface LoupeMark {
  p: Pt;
  colour: string;
}
export interface LoupeOutline {
  pts: Pt[];
  colour: string;
}
export interface LoupeProps {
  /** the photo canvas to magnify */
  source: HTMLCanvasElement;
  at: Pt;
  /** the snapped corner, when corner assist moved the point; drawn as a second cross */
  snapped?: Pt;
  zoom?: number;
  size?: number;
  /** screen position (fixed) instead of the corner of the screen: a touch loupe sits above the finger */
  pos?: { left: number; top: number };
  /** corners already placed (image pixels) */
  marks?: LoupeMark[];
  /** expected patch outlines (image pixels) */
  outlines?: LoupeOutline[];
}

/** Screen position of a loupe of `size` px for a pointer at (x, y): beside the pointer, flipped near the edges. */
export function loupePos(
  x: number,
  y: number,
  touch: boolean,
  size: number,
  vw: number,
  vh: number,
): { left: number; top: number } {
  const gap = 28,
    m = 4;
  const clamp = (v: number, hi: number) => Math.max(m, Math.min(v, hi));
  if (touch) {
    // above the finger, centred; with no room above, beside the finger
    if (y - size - gap >= m)
      return { left: clamp(x - size / 2, vw - size - m), top: y - size - gap };
    const right = x + 40 + size + m <= vw;
    return {
      left: right ? x + 40 : Math.max(m, x - 40 - size),
      top: clamp(y - size / 2, vh - size - m),
    };
  }
  // mouse: down-right of the pointer; flipped to the left / above when it would leave the window
  const left = x + gap + size + m <= vw ? x + gap : x - gap - size;
  const top = y + gap + size + m <= vh ? y + gap : y - gap - size;
  return { left: Math.max(m, left), top: Math.max(m, top) };
}

export function Loupe({
  source,
  at,
  snapped,
  zoom = LOUPE_ZOOM,
  size = LOUPE_SIZE,
  pos,
  marks,
  outlines,
}: LoupeProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const span = size / zoom;
    const sx = at.x - span / 2,
      sy = at.y - span / 2;
    const toL = (p: Pt): Pt => ({ x: (p.x - sx) * zoom, y: (p.y - sy) * zoom });
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#222';
    ctx.fillRect?.(0, 0, size, size);
    ctx.drawImage(source, sx, sy, span, span, 0, 0, size, size);
    for (const o of outlines ?? []) {
      ctx.strokeStyle = o.colour;
      ctx.lineWidth = 1;
      ctx.beginPath?.();
      o.pts.forEach((p, i) => {
        const q = toL(p);
        if (i) ctx.lineTo?.(q.x, q.y);
        else ctx.moveTo?.(q.x, q.y);
      });
      ctx.closePath?.();
      ctx.stroke?.();
    }
    for (const m of marks ?? []) {
      const q = toL(m.p);
      if (q.x < -8 || q.y < -8 || q.x > size + 8 || q.y > size + 8) continue;
      ctx.strokeStyle = m.colour;
      ctx.lineWidth = 2;
      ctx.beginPath?.();
      ctx.arc?.(q.x, q.y, 6, 0, 2 * Math.PI);
      ctx.stroke?.();
    }
    const cross = (p: Pt, colour: string) => {
      const x = (p.x - sx) * zoom,
        y = (p.y - sy) * zoom;
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1;
      ctx.beginPath?.();
      ctx.moveTo?.(x - 10, y);
      ctx.lineTo?.(x + 10, y);
      ctx.moveTo?.(x, y - 10);
      ctx.lineTo?.(x, y + 10);
      ctx.stroke?.();
    };
    cross(at, '#ff2d55');
    if (snapped) cross(snapped, '#30d158');
  }, [source, at, snapped, zoom, size, marks, outlines]);
  return (
    <canvas
      ref={ref}
      className="loupe"
      style={
        pos
          ? {
              position: 'fixed',
              zIndex: 50,
              pointerEvents: 'none',
              left: pos.left,
              top: pos.top,
              right: 'auto',
              bottom: 'auto',
              width: size,
              height: size,
              maxWidth: 'none',
              border: '2px solid #fff',
              borderRadius: 8,
              boxShadow: '0 2px 10px rgba(0,0,0,0.5)',
              background: 'var(--text)',
            }
          : undefined
      }
      width={size}
      height={size}
      role="img"
      aria-label="Magnified view of the click point"
    />
  );
}
