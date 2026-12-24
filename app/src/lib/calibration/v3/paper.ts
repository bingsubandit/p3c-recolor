// Paper-reference normalisation of a v3 piece (Maia's decision: a set without a usable pure black or white falls
// back to white paper beside each piece in the photo). Coupon-A method: a strip of white paper beside the piece is
// read in cells along the piece; every reading is divided by the paper reading at the same position along the piece
// (interpolated in x), which removes the left-to-right light falloff; the result is then scaled so the reference
// features read their predicted value. Used only when the set has no usable white/black pair
// (`referenceMode`, from referenceContrast.ts); the pair path is unchanged otherwise.
import { hexToLin, type RGB } from '../../color';
import type { ImageLike, Pt } from '../measure';
import {
  MIN_ABSOLUTE_CONTRAST,
  minAbsoluteContrast,
} from '../referenceContrast';
import { unprojectToZ } from './camera';
import { quadPixels, statOf } from './sample';
import type {
  CameraModel,
  FeatureBox,
  MeasuredV3,
  PlateV3Plan,
  RawReading,
} from './types';

/** A paper cell clipped more than this is not used (it carries no light information). */
export const PAPER_CLIP_MAX = 0.05;
/** Cells a strip is read in when `cells` is not given. */
export const PAPER_CELLS = 8;

/**
 * White paper marked beside a piece: an image quad [TL, TR, BR, BL] whose edges TL-TR and BL-BR run along the
 * piece. It is read in `cells` cells along that direction; the plate x of each cell is found by back-projecting its
 * centre onto the plane z = `z` (default 0, the bed the paper lies on) with the camera fitted from the clicks.
 */
export interface PaperStrip {
  quad: [Pt, Pt, Pt, Pt];
  cells?: number;
  z?: number;
}

export interface PaperCell {
  /** plate x, mm */
  x: number;
  reading: RawReading;
}

/** The references that fix the absolute scale: readings (ids) that must read `predicted` after the correction. */
export interface PaperAnchor {
  ids: string[];
  /** predicted linear value of the reference, in the units the result should have (e.g. fraction of paper white) */
  predicted: RGB;
}

export interface PaperNormalisation {
  mode: 'paper';
  cells: number;
  /** brightest over dimmest paper cell (mean of the channels) along the piece: the falloff that was removed */
  falloff: number;
  /** per-channel factor applied after the division by the paper (1 without an anchor) */
  scale: RGB;
}

const lerp = (a: Pt, b: Pt, t: number): Pt => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const mean3 = (v: RGB): number => (v[0] + v[1] + v[2]) / 3;

/** Read the paper strip in cells, sorted by plate x. Cells with no pixels or clipped are left out. */
export function readPaperStrip(
  image: ImageLike,
  strip: PaperStrip,
  camera: CameraModel,
): PaperCell[] {
  const n = Math.max(1, strip.cells ?? PAPER_CELLS);
  const [tl, tr, br, bl] = strip.quad;
  const cells: PaperCell[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = i / n,
      t1 = (i + 1) / n;
    const q = [
      lerp(tl, tr, t0),
      lerp(tl, tr, t1),
      lerp(bl, br, t1),
      lerp(bl, br, t0),
    ];
    const px = quadPixels(image, q);
    if (!px.n) continue;
    const s = statOf(px, 'median');
    if (s.clipFrac > PAPER_CLIP_MAX) continue;
    const c = q.reduce((a, p) => ({ x: a.x + p.x / 4, y: a.y + p.y / 4 }), {
      x: 0,
      y: 0,
    });
    cells.push({
      x: unprojectToZ(camera, c, strip.z ?? 0)[0],
      reading: {
        id: `paper:${i}`,
        lin: s.lin,
        n: s.n,
        clipFrac: s.clipFrac,
        crushFrac: s.crushFrac,
        spread: s.spread,
      },
    });
  }
  return cells.sort((a, b) => a.x - b.x);
}

/**
 * The paper reading at plate x: linear in x between the cells; past the end cells (a feature near the end of the
 * piece lies outside the centre of the end cell) extended along the slope of the two end cells, never below 0
 * (held at the end cell then).
 */
export function paperAt(cells: PaperCell[], x: number): RGB {
  if (!cells.length) throw new Error('No usable paper cell.');
  if (cells.length === 1) return cells[0].reading.lin;
  const n = cells.length;
  const j =
    x <= cells[0].x
      ? 1
      : x >= cells[n - 1].x
        ? n - 1
        : cells.findIndex((c) => c.x >= x);
  const a = cells[j - 1],
    b = cells[j];
  const t = (x - a.x) / (b.x - a.x);
  const lin = [0, 1, 2].map(
    (c) => a.reading.lin[c] + (b.reading.lin[c] - a.reading.lin[c]) * t,
  ) as RGB;
  if (lin.some((v) => !(v > 0))) return x < a.x ? a.reading.lin : b.reading.lin;
  return lin;
}

const boxX = (f: FeatureBox): number =>
  f.corners3d.reduce((s, p) => s + p[0], 0) / f.corners3d.length;

/**
 * Divide every reading of a measured piece by the paper reading at the same position along the piece, then (with an
 * anchor) scale each channel so the mean of the anchor readings, itself paper-corrected, equals `predicted`.
 * Pure: returns a new MeasuredV3 marked `normalisation`; readings of unknown position are left uncorrected.
 */
export function paperNormalise(
  m: MeasuredV3,
  cells: PaperCell[],
  anchor?: PaperAnchor,
): MeasuredV3 {
  if (!cells.length) throw new Error('No usable paper cell.');
  const xOf = new Map(
    m.features.map((f) => [(f as FeatureBox & { id: string }).id, boxX(f)]),
  );
  const div = (r: RawReading): RawReading => {
    const x = xOf.get(r.id);
    if (x === undefined) return r;
    const p = paperAt(cells, x);
    return { ...r, lin: r.lin.map((v, c) => v / p[c]) as RGB };
  };
  let readings = m.readings.map(div);
  let scale: RGB = [1, 1, 1];
  if (anchor) {
    const rs = anchor.ids
      .map((id) => readings.find((r) => r.id === id))
      .filter((r): r is RawReading => !!r && r.n > 0);
    if (!rs.length) throw new Error('No usable anchor reading.');
    scale = [0, 1, 2].map(
      (c) =>
        anchor.predicted[c] /
        (rs.reduce((s, r) => s + r.lin[c], 0) / rs.length),
    ) as RGB;
    readings = readings.map((r) => ({
      ...r,
      lin: r.lin.map((v, c) => v * scale[c]) as RGB,
    }));
  }
  const ys = cells.map((c) => mean3(c.reading.lin));
  return {
    ...m,
    readings,
    normalisation: {
      mode: 'paper',
      cells: cells.length,
      falloff: Math.max(...ys) / Math.min(...ys),
      scale,
    },
  };
}

/**
 * Which reference path a plan needs: 'pair' when its K and W references (plan.refK / plan.refW) have enough absolute
 * contrast, otherwise 'paper'. `hexOf` gives the filament colour of a 1-based slot. Same gate as
 * referenceContrast.chooseReferencePair.
 */
export function referenceMode(
  plan: PlateV3Plan,
  hexOf: (slot: number) => string,
): 'pair' | 'paper' {
  if (plan.refK === plan.refW) return 'paper';
  const c = minAbsoluteContrast(
    hexToLin(hexOf(plan.refW)),
    hexToLin(hexOf(plan.refK)),
  );
  return c >= MIN_ABSOLUTE_CONTRAST ? 'pair' : 'paper';
}
