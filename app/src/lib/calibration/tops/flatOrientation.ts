// Orientation check of the flat top print (READOUT-FREEZE.md, AMENDMENT3). It replaces the check of AMENDMENT1, which
// compared the three black cells with the places opposite to them: those are mixes with black, nearly as dark, and a
// little sheen decided it. From the design alone (flatLayout.json), no predicted and no measured colour of this print:
//  (a) the corners run clockwise in the photo (not mirrored);
//  (b) the sides from corner 1 to 2 and from 3 to 4 are together longer than the other two: corners 1 to 2 lie 82 mm
//      apart and 2 to 3 70 mm, so a start a quarter turn off is excluded by geometry (a camera would have to be tilted
//      by more than acos(70/82) = 31 degrees to reverse this; the photos are from above);
//  (c) each pure filament tile is lighter than the tile it swaps places with under a half turn, in the channel that
//      tile's main colour filament absorbs (subtractive mixing: cyan takes red, magenta green, yellow blue) and the pure
//      filament lets through. In the other channels both let light through and the design promises no order.
// The margin of (c) is the noise alone: z = Phi^-1(1 - 0.05) standard errors of the difference of the two window means.
// All three must hold (an intersection-union test, so each at the full level). A half turn swaps the two windows of
// every pair and so the sign of every difference: at most one of two opposite starts can pass.
import type { RGB } from '../../color';
import { GUARD_ALPHA, containmentZ, normalUpper } from '../guards';
import type { ImageLike, Pt } from '../measure';
import { quadPixels } from '../v3/sample';
import {
  FLAT_LAYOUT,
  flatPatches,
  patchFit,
  plateFit,
  roundsOf,
  type FlatLayout,
  type FlatTile,
  type Orientation,
} from './flatReadout';
import {
  amendWindow,
  meanLin,
  windowCornerU,
  windowQuad,
  type FaceClicks,
} from './topsReadout';

/** 1-based slot of a colour filament -> the channel it absorbs */
const ABSORBS: Record<number, number> = { 1: 0, 2: 1, 3: 2 };

export interface OrientationPair {
  pure: string;
  opposite: string;
  channel: number;
}

/** The three comparisons of (c), derived from the layout. */
export function orientationPairs(
  l: FlatLayout = FLAT_LAYOUT,
): OrientationPair[] {
  const [w, h] = l.size;
  const at = (t: FlatTile) =>
    l.tiles.find(
      (o) =>
        Math.abs(o.x0 - (w - t.x1)) < 1e-6 &&
        Math.abs(o.y0 - (h - t.y1)) < 1e-6,
    )!;
  return l.tiles
    .filter((t) => t.half === 'solo')
    .map((t) => {
      const o = at(t);
      const [slot] = o.recipe
        .filter(([s]) => s in ABSORBS)
        .sort((a, b) => b[1] - a[1])[0];
      return { pure: t.id, opposite: o.id, channel: ABSORBS[slot] };
    });
}

export interface FlatOrientation extends Orientation {
  /** (b) */
  longSide: boolean;
}

/**
 * The check on one marking. In the shape of the readout's `Orientation`: `cells` holds the three comparisons of (c)
 * by the pure tile's id and `darker` that all hold (the opposite places are the darker ones). No value leaves it.
 */
export function checkFlatOrientation(
  image: ImageLike,
  clicks: FaceClicks,
  l: FlatLayout = FLAT_LAYOUT,
): FlatOrientation {
  const patches = flatPatches(l);
  const zc = containmentZ(patches.length);
  const plate = plateFit(l, clicks);
  const level = (id: string): { mean: RGB; se: RGB } | null => {
    const p = patches.find((q) => q.id === id)!;
    if (!plate) return null;
    const f = patchFit(plate, p);
    const { u0, v0 } = p.face;
    const w = amendWindow(
      f,
      p.window,
      (q) =>
        windowCornerU(
          plate,
          { ...q, u0: q.u0 + u0, u1: q.u1 + u0, v0: q.v0 + v0, v1: q.v1 + v0 },
          clicks,
        ),
      zc,
    );
    if (!w) return null;
    const px = quadPixels(image, windowQuad(f, w));
    return px.n ? meanLin(px) : null;
  };
  const c = plate?.mean;
  // shoelace sum, positive for clockwise on screen (y down)
  const clockwise =
    !!c &&
    c.reduce((s, a, i) => {
      const b = c[(i + 1) % 4];
      return s + a.x * b.y - b.x * a.y;
    }, 0) > 0;
  const side = (i: number) =>
    Math.hypot(c![(i + 1) % 4].x - c![i].x, c![(i + 1) % 4].y - c![i].y);
  const longSide = !!c && side(0) + side(2) > side(1) + side(3);
  const z = normalUpper(GUARD_ALPHA);
  const cells = orientationPairs(l).map(({ pure, opposite, channel }) => {
    const a = level(pure),
      b = level(opposite);
    return {
      id: pure,
      ok:
        !!a &&
        !!b &&
        a.mean[channel] - b.mean[channel] >
          z * Math.hypot(a.se[channel], b.se[channel]),
    };
  });
  const darker = cells.length > 0 && cells.every((x) => x.ok);
  return {
    pass: clockwise && longSide && darker,
    clockwise,
    longSide,
    cells,
    darker,
  };
}

/** The shift that makes a clockwise round of four corners pass, or null when none or several do. */
export function flatStart(image: ImageLike, four: Pt[]): number | null {
  const passing = [0, 1, 2, 3].filter((k) => {
    const p = [0, 1, 2, 3].map((i) => four[(i + k) % 4]);
    return checkFlatOrientation(image, roundsOf([...p, ...p])).pass;
  });
  return passing.length === 1 ? passing[0] : null;
}
