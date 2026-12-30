/**
 * The wanted part of the Model view: an ideal homogeneous material whose sheet `mm` thick (the part's build) shows
 * seeMatch.wantedPair, without surfaces (index 1: no gloss, no refraction, no haze).
 *
 * Two-flux (Kubelka-Munk) layer: R is what it shows over black, T what it lets through. Before a background of
 * reflectance b that does not touch it a part shows R + T b (seeThroughSolid.ts). Over black that must be
 * B = W (1 - p), over white (b = BACK_W) W, the wanted colour on the predictions' scale: R = B, T = (W - B) / BACK_W.
 * R + T <= 1 holds for every W <= BACK_W. With a = (1 + R^2 - T^2) / 2R and b = sqrt(a^2 - 1), the layer's
 * optical depth is y = asinh(b R / T), and one x times as thick has
 *   R(x) = tanh(x y) / (a tanh(x y) + b),  T(x) = b / (cosh(x y) (a tanh(x y) + b));
 * without backscatter (R = 0) it is Beer's law, T(x) = T^x. What passes is drawn straight through (`mut`,
 * T = exp(-mut mm)); at the build that is all of T.
 */
import type { RGB } from './color';
import { genericShared } from './genericOptics';
import { BACK_W } from './lightmodel/v2/opacity';
import { SLAB_NODES, slabThickness } from './lightmodel/v2/slabNodes';
import type { LightRow } from './peelLight';

/** below this nothing passes on any scale a screen shows; it keeps `mut` finite for an opaque channel */
const T_MIN = 1e-6;

function layer(r: number, t: number): (x: number) => [number, number] {
  if (r <= 0) return (x) => [0, t ** x];
  const a = (1 + r * r - t * t) / (2 * r);
  // b = 0 (nothing absorbed) is a limit of the forms below
  const b = Math.sqrt(Math.max(1e-12, a * a - 1));
  const y = Math.asinh((b * r) / t);
  return (x) => {
    const h = Math.tanh(x * y);
    const d = a * h + b;
    return [h / d, b / (Math.cosh(x * y) * d)];
  };
}

/** The row the peeled view draws the wanted part with; `white` is the wanted colour on the predictions' scale. */
export function idealRow(
  white: RGB,
  percent: number,
  mm: number,
  wall: number,
): LightRow {
  const channels = white.map((w) => {
    const r = w * (1 - percent / 100);
    const t = Math.min(1 - r, Math.max(T_MIN, (w - r) / BACK_W));
    return { t, at: layer(r, t) };
  });
  const slab = (d: number): { r: RGB; t: RGB } => {
    const v = channels.map((c) => c.at(d / mm));
    return { r: v.map((x) => x[0]) as RGB, t: v.map((x) => x[1]) as RGB };
  };
  const r = new Float32Array(SLAB_NODES * 3);
  const t = new Float32Array(SLAB_NODES * 3);
  for (let k = 0; k < SLAB_NODES; k++) {
    const v = slab(slabThickness(k));
    r.set(v.r, k * 3);
    t.set(v.t, k * 3);
  }
  const at = slab(wall);
  return {
    table: { r, t },
    slab,
    mut: channels.map((c) => -Math.log(c.t) / mm) as RGB,
    alb: [0, 0, 0],
    n: 1,
    ri: genericShared().ri,
    td: at.t,
    rd: at.r,
  };
}
