// The synthetic card photo (cardPhoto.ts) with marks painted over parts of it, and its reading as the marker
// holds it.
import { PNG } from 'pngjs';
import { linearToSrgb } from '../../src/lib/color';
import { planCard, type CardPlan } from '../../src/lib/calibration/card';
import {
  cardHomography,
  cardQuality,
  measureCard,
  project,
  type Corners,
} from '../../src/lib/calibration/cardMeasure';
import {
  withOwnBlackStrips,
  type ShotInput,
} from '../../src/lib/calibration/photos';
import { renderCardPhoto } from './cardPhoto';

/** A rectangle of the card (mm) painted one grey (sRGB 0-255). */
export interface Spot {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  grey: number;
}

export function paint(
  png: PNG,
  plan: CardPlan,
  corners: Corners,
  spots: readonly Spot[],
): void {
  const H = cardHomography(plan.width, plan.height, corners)!;
  for (const s of spots)
    for (let u = s.u0; u <= s.u1; u += 0.05)
      for (let v = s.v0; v <= s.v1; v += 0.05) {
        const p = project(H, u, v);
        const o = (Math.round(p.y) * png.width + Math.round(p.x)) * 4;
        png.data.fill(s.grey, o, o + 3);
      }
}

/** The lower half of a patch in shadow: its window straddles an edge. */
export function shadowOnPatch(cell: number, plan = planCard()): Spot {
  const n = plan.nubs[cell];
  return { u0: n.u0, u1: n.u1, v0: (n.v0 + n.v1) / 2, v1: n.v1, grey: 40 };
}

/** The same over one row's part of a white strip. */
export function shadowOnWhite(
  strip: number,
  row: number,
  plan = planCard(),
): Spot {
  const s = plan.strips[strip];
  const h = plan.height / plan.rows;
  return {
    u0: s.u0,
    u1: s.u1,
    v0: (row + 0.5) * h,
    v1: (row + 1) * h,
    grey: 60,
  };
}

/** A reference strip lit to `lin(v)` over v0..v1 (card mm): glare on a black strip. */
export function glareOnStrip(
  strip: number,
  lin: (v: number) => number,
  v0 = 0,
  v1 = planCard().height,
  plan = planCard(),
): Spot[] {
  const s = plan.strips[strip];
  const step = 0.1;
  return Array.from({ length: Math.round((v1 - v0) / step) }, (_, k) => ({
    u0: s.u0,
    u1: s.u1,
    v0: v0 + k * step,
    v1: v0 + (k + 1) * step,
    grey: Math.round(255 * linearToSrgb(lin(v0 + (k + 0.5) * step))),
  }));
}

/** Glare fading from the middle of the card, `peak` linear there. */
export const fadingGlare =
  (peak: number, height = planCard().height) =>
  (v: number): number =>
    peak * Math.exp(-(((v - height / 2) / 8) ** 2));

/** Gaussian noise of this many sRGB levels on every pixel, from a seed. */
export interface Noise {
  sd: number;
  seed: number;
}

function addNoise(data: Uint8Array, { sd, seed }: Noise): void {
  let s = seed >>> 0;
  const uniform = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s + 0.5) / 2 ** 32;
  };
  for (let i = 0; i < data.length; i++) {
    if (i % 4 === 3) continue;
    const g =
      Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
    data[i] = Math.max(0, Math.min(255, Math.round(data[i] + sd * g)));
  }
}

export function damagedShot(
  spots: readonly Spot[],
  plan = planCard(),
  noise?: Noise,
): ShotInput {
  const { png, corners } = renderCardPhoto(plan, {
    gradientX: 0,
    gradientY: 0,
  });
  const img = PNG.sync.read(png);
  paint(img, plan, corners, spots);
  if (noise) addNoise(img.data, noise);
  const image = {
    width: img.width,
    height: img.height,
    data: new Uint8ClampedArray(img.data),
  };
  // corners as sure as the detector's (hand clicks would fail the containment guard on this small photo)
  const cornerCov = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => (i === j ? 0.04 : 0)),
  );
  const verdicts: Record<string, string> = {};
  const missing = { black: false, white: false };
  const result = withOwnBlackStrips(
    measureCard({ image, corners, cornerCov }, plan, undefined, verdicts),
    { image, corners, missing, verdicts },
    plan,
  );
  return {
    image,
    corners,
    cornerCov,
    missing,
    front: false,
    result,
    verdicts,
    issues: cardQuality(result, plan),
  };
}
