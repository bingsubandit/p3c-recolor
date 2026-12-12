// Up to three photos of the same card combined per cell (Maia, Dec 12): the same unit's K/W-normalised colour
// varied by a median of 3.0 dE00 between six photos (project/test-prints/lighting/lighting_T1.md), as large as the
// model error. Each photo is measured on its own (measureCard); the combination is in linear light AFTER
// normalisation: the mean for 2 photos, the per-channel median for 3 (robust to one bad photo). A cell that fell
// back to the card-wide strips (it has a warning) in some photos is read from the others; when it fell back in all,
// from all. The spread is the largest dE00 between two photos of the cell, shown for information only.
import { deltaE00, linToLab, type RGB } from '../color';
import { median } from './stats';
import type { MeasuredNub } from './measure';

export const MAX_PHOTOS = 3;

export interface Combined {
  nubs: MeasuredNub[];
  /** cell (nub index) -> largest dE00 between two photos that contributed; absent with a single contributor */
  spread: Map<number, number>;
}

/** Combine the measured nubs of 1 to 3 photos of the same card. */
export function combineMeasurements(photos: MeasuredNub[][]): Combined {
  const used = photos.filter((p) => p.length).slice(0, MAX_PHOTOS);
  const idx = [...new Set(used.flatMap((p) => p.map((n) => n.index)))].sort(
    (a, b) => a - b,
  );
  const nubs: MeasuredNub[] = [];
  const spread = new Map<number, number>();
  for (const i of idx) {
    const all = used
      .map((p) => p.find((n) => n.index === i))
      .filter((n) => !!n);
    const own = all.filter((n) => !n!.warning);
    const take = (own.length ? own : all) as MeasuredNub[];
    const lins = take.map((n) => n.lin);
    const lin: RGB =
      lins.length === 1
        ? lins[0]
        : lins.length === 2
          ? ([0, 1, 2].map((c) => (lins[0][c] + lins[1][c]) / 2) as RGB)
          : ([0, 1, 2].map((c) => median(lins.map((l) => l[c]))) as RGB);
    nubs.push({ ...take[0], lin });
    if (lins.length > 1) {
      let d = 0;
      for (let a = 0; a < lins.length; a++)
        for (let b = a + 1; b < lins.length; b++)
          d = Math.max(d, deltaE00(linToLab(lins[a]), linToLab(lins[b])));
      spread.set(i, d);
    }
  }
  return { nubs, spread };
}
