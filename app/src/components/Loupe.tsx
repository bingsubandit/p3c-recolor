// A magnifying loupe for placing click points: the photo around `at`, zoomed, with a crosshair on the exact
// point (image pixel coordinates, pixel (i, j) centred at (i + 0.5, j + 0.5)).
import { useEffect, useRef } from 'react';
import type { Pt } from '../lib/calibration/measure';

export const LOUPE_SIZE = 160;
export const LOUPE_ZOOM = 8;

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
}

export function Loupe({
  source,
  at,
  snapped,
  zoom = LOUPE_ZOOM,
  size = LOUPE_SIZE,
  pos,
}: LoupeProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const span = size / zoom;
    const sx = at.x - span / 2,
      sy = at.y - span / 2;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#222';
    ctx.fillRect?.(0, 0, size, size);
    ctx.drawImage(source, sx, sy, span, span, 0, 0, size, size);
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
  }, [source, at, snapped, zoom, size]);
  return (
    <canvas
      ref={ref}
      className="loupe"
      style={
        pos
          ? { left: pos.left, top: pos.top, right: 'auto', bottom: 'auto' }
          : undefined
      }
      width={size}
      height={size}
      role="img"
      aria-label="Magnified view of the click point"
    />
  );
}
