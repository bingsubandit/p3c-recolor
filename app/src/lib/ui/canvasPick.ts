import type { Pt } from '../calibration/measure';

/** The point under the pointer in canvas pixels, through the canvas's on-screen rectangle (exact at every zoom and scroll). */
export function toImagePoint(
  c: HTMLCanvasElement,
  e: { clientX: number; clientY: number },
): Pt {
  const r = c.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) / r.width) * c.width,
    y: ((e.clientY - r.top) / r.height) * c.height,
  };
}

/** A distance of `screenPx` on screen in canvas pixels. */
export const reachInImage = (c: HTMLCanvasElement, screenPx: number) =>
  screenPx * (c.width / c.getBoundingClientRect().width);

/** The key of the item nearest to `p` within `reach` (the first of equals), or null. */
export function nearestWithin<K>(
  items: Iterable<{ key: K; at: Pt }>,
  p: Pt,
  reach: number,
): K | null {
  let best: K | null = null;
  let bd = Infinity;
  for (const { key, at } of items) {
    const d = Math.hypot(at.x - p.x, at.y - p.y);
    if (d < bd) {
      bd = d;
      best = key;
    }
  }
  return bd <= reach ? best : null;
}
