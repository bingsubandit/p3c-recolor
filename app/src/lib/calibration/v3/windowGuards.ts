// G4 (straddle / homogeneity) and G5 (clipping) of one window of a photo (set N Amendment 5). They read the window's
// pixels but only to decide readable or unreadable, before and independently of any colour statistic being scored.
import type { Pt } from '../measure';
import {
  clippingTest,
  insetPx,
  homogeneity,
  type Clipping,
  type Straddle,
  type WindowSample,
} from '../guards';
import { QUALITY } from '../photoQuality';
import type { QuadPixels } from './sample';

export interface WindowGuards {
  g4: Straddle;
  g5: Clipping;
  /** G4 and G5 both pass */
  readable: boolean;
}

/** Rec. 709 luma of an encoded or linear RGB triple (the ordering the statistics use, sample.ts). */
const luma = (r: number, g: number, b: number): number =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * `px` must come from quadPixels(image, quad, true) (pixel positions kept), `quad` is the window in the photo. The
 * ring is the half of the pixels nearest the window's edge, the core the other half (guards.ts straddleTest). The
 * clipped share is the share of pixels at or above QUALITY.clipLevel in any channel (as statOf counts it), judged
 * against q = 0.5, the highest quantile either window statistic uses (the median, and the mean of the 10th to 50th
 * percentile of p30).
 */
export function windowGuards(
  px: QuadPixels,
  quad: Pt[],
  nWindows: number,
): WindowGuards {
  const e = px.enc ?? px.rgb;
  const cx = quad.reduce((a, p) => a + p.x, 0) / quad.length,
    cy = quad.reduce((a, p) => a + p.y, 0) / quad.length;
  // the window's two axes: its first edge and the edge from the same corner to the last
  const unit = (dx: number, dy: number) => {
    const n = Math.hypot(dx, dy) || 1;
    return { x: dx / n, y: dy / n };
  };
  const ax = unit(quad[1].x - quad[0].x, quad[1].y - quad[0].y),
    ay = unit(quad[3].x - quad[0].x, quad[3].y - quad[0].y);
  const samples: WindowSample[] = [];
  let clip = 0;
  for (let i = 0; i < px.n; i++) {
    const r = e[3 * i],
      g = e[3 * i + 1],
      b = e[3 * i + 2];
    if (Math.max(r, g, b) >= QUALITY.clipLevel) clip++;
    const p = { x: px.pos![2 * i], y: px.pos![2 * i + 1] };
    samples.push({
      d: insetPx(quad, p),
      s: (p.x - cx) * ax.x + (p.y - cy) * ax.y,
      t: (p.x - cx) * ay.x + (p.y - cy) * ay.y,
      l: luma(r, g, b),
    });
  }
  // 8-bit data are quantised to one level; linear float data are not
  const g4 = homogeneity(samples, nWindows, 1, px.linear ? 0 : 1);
  const g5 = clippingTest(px.n ? clip / px.n : 0, px.n, 0.5, nWindows);
  return { g4, g5, readable: g4.pass && g5.pass };
}
