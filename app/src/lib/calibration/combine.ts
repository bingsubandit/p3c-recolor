// Up to three photos of the same card combined per cell (Maia, Dec 12): the same unit's K/W-normalised colour
// varied by a median of 3.0 dE00 between six photos (project/test-prints/lighting/lighting_T1.md), as large as the
// model error. Each photo is measured on its own (measureCard); the combination is in linear light AFTER
// normalisation: the mean for 2 photos, the per-channel median for 3 (robust to one bad photo). A cell that fell
// back to the card-wide strips (it has a warning) in some photos is read from the others; when it fell back in all,
// from all. The spread is the largest dE00 between two photos of the cell, shown for information only.
// Since Dec 13 (Maia, "decisions only from correct data") and set N Amendment 5: a nub with a warning is never used,
// and a cell that has no clean reading in any photo is unreadable (`unreadable`), not read "from all". The cell's
// value is the median of its accepted photos (the mean of two, Huber's estimator from four, guards.ts frameCentre);
// guard G6 flags a cell whose photos disagree beyond their own errors (`disagree`), and never drops a photo.
import { deltaE00, linToLab, type RGB } from '../color';
import { frameAgreement, frameCentre } from './guards';
import type { MeasuredNub } from './measure';

export const MAX_PHOTOS = 3;

export interface Combined {
  nubs: MeasuredNub[];
  /** cell (nub index) -> largest dE00 between two photos that contributed; absent with a single contributor */
  spread: Map<number, number>;
  /** cells with a reading in no photo that had no flaw: unreadable, the photos have to be retaken (plain words in `UNREADABLE_NOTE`) */
  unreadable: number[];
  /** G6: cells whose photos disagree beyond their own standard errors (chi-square above chi2_0.99(n - 1)); only cells whose nubs carry `se` */
  disagree: Set<number>;
}

/** What to tell the user about cells no photo could read. */
export const UNREADABLE_NOTE =
  'Some cells could not be read from any photo. Their black or white strip was glared, clipped or unevenly lit, or the measuring spot could not be placed with certainty. They are left out and nothing else stands in for them: retake the photo (whole card in frame, square on, even diffuse light, no glare) and mark the corners precisely.';

/**
 * Combine the measured nubs of 1 to 3 photos of the same card. `read` lists the plan cells the photos were asked for
 * (nub indices); a cell of it that no photo could read is returned in `unreadable`. Without `read`, a cell absent in
 * every photo is simply absent.
 */
export function combineMeasurements(
  photos: MeasuredNub[][],
  read?: readonly number[],
): Combined {
  const used = photos.filter((p) => p.length).slice(0, MAX_PHOTOS);
  const idx = [...new Set(used.flatMap((p) => p.map((n) => n.index)))].sort(
    (a, b) => a - b,
  );
  const nubs: MeasuredNub[] = [];
  const spread = new Map<number, number>();
  const disagree = new Set<number>();
  const unreadable: number[] = [];
  for (const i of idx) {
    const all = used
      .map((p) => p.find((n) => n.index === i))
      .filter((n) => !!n);
    // a nub with a warning had to fall back to other references: not correct data, never used
    const take = all.filter((n) => !n!.warning) as MeasuredNub[];
    if (!take.length) {
      unreadable.push(i);
      continue;
    }
    const lins = take.map((n) => n.lin);
    const lin = [0, 1, 2].map((c) => frameCentre(lins.map((l) => l[c]))) as RGB;
    nubs.push({ ...take[0], lin });
    if (lins.length > 1) {
      let d = 0;
      for (let a = 0; a < lins.length; a++)
        for (let b = a + 1; b < lins.length; b++)
          d = Math.max(d, deltaE00(linToLab(lins[a]), linToLab(lins[b])));
      spread.set(i, d);
      if (take.every((n) => n.se)) {
        const lum = (v: RGB) => (v[0] + v[1] + v[2]) / 3;
        const se = (v: RGB) => Math.hypot(...v) / 3;
        if (
          frameAgreement(
            lins.map(lum),
            take.map((n) => se(n.se!)),
          ).flag
        )
          disagree.add(i);
      }
    }
  }
  // (nothing is asked of the photos before one is loaded)
  for (const i of used.length ? (read ?? []) : [])
    if (!idx.includes(i) && !unreadable.includes(i)) unreadable.push(i);
  unreadable.sort((a, b) => a - b);
  return { nubs, spread, unreadable, disagree };
}
