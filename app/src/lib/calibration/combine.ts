// Any number of photos (1 or more) of the same card combined per cell (no cap on the number of photos): the same unit's K/W-normalised colour
// varied by a median of 3.0 dE00 between six photos (project/test-prints/lighting/lighting_T1.md), as large as the
// model error. Each photo is measured on its own (measureCard); the combination is per channel in natural-log linear
// colour AFTER normalisation (lighting errors are multiplicative), with the error model of guards.ts: each reading
// has the variance se^2 + sigma_b^2 (sigma_b the between-photo scatter: estimated from the cells themselves with 3 or
// more photos, SIGMA_B_PRIOR with 2) and the cell's value is Huber's M-estimator of its readings (95 % efficient at
// the normal, bounded influence of a bad photo). A nub with a warning is never used (decisions only from
// correct data); a cell with no clean reading in any photo is unreadable (`unreadable`), nothing
// stands in for it. The spread is the largest dE00 between two photos of the cell, shown for information only.
//
// Back light and glare. Light from behind a translucent card shines through the cells and makes them read
// lighter by a term of their own colour; glare on a strip or a cell adds the same light to R, G and B. With 2 or more
// photos each reading is tested against the others (guards.ts readingZ); a reading that fires is dropped, that cell of
// that photo only: its other cells and the other photos stay. Guard G6 (do the photos agree beyond se^2 + sigma_b^2)
// is an F test at GUARD_ALPHA over the cells, and never drops a reading. sigma_b being estimated (median of the cells'
// variances, nu degrees of freedom, guards.ts pooledSigmaBDof), the z tests are Student-t(nu) and G6 is F(dof, nu).
import { deltaE00, linToLab, type RGB } from '../color';
import {
  backGlareLimits,
  cellCentre,
  crossPhotoAgreement,
  logReading,
  pooledSigmaB,
  pooledSigmaBDof,
  readingZ,
  SIGMA_B_PRIOR,
  type LogReading,
} from './guards';
import type { MeasuredNub } from './measure';

/** A reading of one cell in one photo that was set aside, and why. */
export interface DroppedReading {
  /** nub index of the cell */
  cell: number;
  /** 1-based position of the photo among those given */
  photo: number;
  /** `back`: light from behind made the cell read lighter; `glare`: a colourless offset (sheen) */
  kind: 'back' | 'glare';
}

export interface Combined {
  nubs: MeasuredNub[];
  /** cell (nub index) -> largest dE00 between two photos that contributed; absent with a single contributor */
  spread: Map<number, number>;
  /** cells with a reading in no photo that had no flaw: unreadable, the photos have to be retaken (plain words in `UNREADABLE_NOTE`) */
  unreadable: number[];
  /** G6: cells whose photos disagree beyond se^2 + sigma_b^2 (chi-square above its Bonferroni limit); the readings stay */
  disagree: Set<number>;
  /** readings set aside by the back-light and glare tests (those cells were read from the other photos) */
  dropped: DroppedReading[];
  /** the between-photo scatter used (natural-log linear colour) */
  sigmaB: number;
  /** plain-language, non-blocking notes about `dropped` and `disagree` */
  notes: string[];
}

/** What to tell the user about cells no photo could read. */
export const UNREADABLE_NOTE =
  'Some patches are unreadable in every photo (glare, clipping, uneven light or imprecise corners) and are left out. Retake: whole card, square on, even soft light; mark corners precisely.';

const cellList = (cells: number[]) => {
  const l = cells.map((c) => String(c + 1));
  return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0];
};

/**
 * Combine the measured nubs of any number (1 or more) of photos of the same card. `read` lists the plan cells the photos were
 * asked for (nub indices); a cell of it that no photo could read is returned in `unreadable`, and only those cells are
 * tested for back light and glare. Without `read`, a cell absent in every photo is simply absent and every cell is
 * tested.
 */
export function combineMeasurements(
  photos: MeasuredNub[][],
  read?: readonly number[],
): Combined {
  const used = photos
    .map((nubs, k) => ({ nubs, photo: k + 1 }))
    .filter((p) => p.nubs.length);
  const idx = [
    ...new Set(used.flatMap((p) => p.nubs.map((n) => n.index))),
  ].sort((a, b) => a - b);
  interface Reading {
    photo: number;
    nub: MeasuredNub;
    log: LogReading;
  }
  const byCell = new Map<number, Reading[]>();
  const unreadable: number[] = [];
  for (const i of idx) {
    // a nub with a warning had to fall back to other references: not correct data, never used
    const rs: Reading[] = [];
    for (const p of used) {
      const n = p.nubs.find((x) => x.index === i);
      if (n && !n.warning)
        rs.push({ photo: p.photo, nub: n, log: logReading(n.lin, n.se) });
    }
    if (rs.length) byCell.set(i, rs);
    else unreadable.push(i);
  }
  // sigma_b: from the cells themselves with 3 or more photos (robust, pooled), else the lighting-study prior
  const scope = new Set(read ?? idx);
  const multi = [...byCell].filter(([i, rs]) => scope.has(i) && rs.length >= 2);
  const nReadings = multi.reduce((s, [, rs]) => s + rs.length, 0);
  const kept = new Map<number, Reading[]>();
  let dropped: DroppedReading[] = [];
  const estimate = (cells: Reading[][]) =>
    used.length >= 3
      ? pooledSigmaB(cells.map((rs) => rs.map((r) => r.log)))
      : undefined;
  let sigmaB = estimate(multi.map(([, rs]) => rs)) ?? SIGMA_B_PRIOR;
  // degrees of freedom of that estimate (Infinity for the fixed prior): the tests are Student-t / F, not normal / chi-square
  const dof = (cells: Reading[][]) =>
    used.length >= 3
      ? pooledSigmaBDof(cells.map((rs) => rs.map((r) => r.log)))
      : Infinity;
  let nu = dof(multi.map(([, rs]) => rs));
  // Externally studentised tests: the cell under test is left out of the sigma_b estimate that tests it. A cell with a
  // large scatter would otherwise raise the very median it is compared with (a shift of about one rank of the n pooled
  // variances, 1 / (n f) of sigma_b^2: 12 % for 8 cells), and the t / F quantiles, exact only for an estimate
  // independent of the tested data, would be too wide (measured: scripts/false_alarm_study.ts). With the cell left out
  // the pivot is exactly Student-t / F (Cook and Weisberg 1982, external studentisation).
  let src = new Map<number, Reading[]>(multi);
  const leaveOut = (i: number) => {
    const cells = [...src]
      .filter(([j, rs]) => j !== i && rs.length >= 2)
      .map(([, rs]) => rs);
    return cells.length
      ? { sigma: estimate(cells) ?? sigmaB, nu: dof(cells) }
      : { sigma: sigmaB, nu };
  };
  // The median estimate of sigma_b is inflated by the cells that carry back light or glare (a minority, but they move
  // the median up), which would hide them: so the tests are repeated with sigma_b re-estimated from the readings that
  // were kept, until the set-aside readings no longer change (a fixed point; at most one pass per reading).
  for (let pass = 0; pass <= nReadings; pass++) {
    dropped = [];
    kept.clear();
    for (const [i, all] of byCell) {
      const rs = [...all];
      if (multi.some(([j]) => j === i)) {
        const loo = leaveOut(i);
        const lim = backGlareLimits(nReadings, loo.nu);
        // drop the most significant back-light or glare reading, retest the rest, until none fires
        while (rs.length >= 2) {
          let worst:
            { j: number; kind: 'back' | 'glare'; ratio: number } | undefined;
          rs.forEach((r, j) => {
            const z = readingZ(
              r.log,
              rs.filter((_, q) => q !== j).map((o) => o.log),
              loo.sigma,
            );
            // only added light is back light (one-sided); with 2 readings a colourless difference cannot be
            // attributed to either photo, so glare is judged from 3 readings
            const cand =
              z.back > lim.back
                ? { kind: 'back' as const, ratio: z.back / lim.back }
                : rs.length >= 3 && Math.abs(z.grey) > lim.grey
                  ? {
                      kind: 'glare' as const,
                      ratio: Math.abs(z.grey) / lim.grey,
                    }
                  : undefined;
            if (cand && (!worst || cand.ratio > worst.ratio))
              worst = { j, ...cand };
          });
          if (!worst) break;
          dropped.push({ cell: i, photo: rs[worst.j].photo, kind: worst.kind });
          rs.splice(worst.j, 1);
        }
      }
      kept.set(i, rs);
    }
    const keptCells = multi
      .map(([i]) => kept.get(i)!)
      .filter((rs) => rs.length >= 2);
    src = new Map(multi.map(([i]) => [i, kept.get(i)!]));
    const next = estimate(keptCells);
    if (next === undefined || Math.abs(next - sigmaB) <= 1e-9 * sigmaB) break;
    sigmaB = next;
    nu = dof(keptCells);
  }
  const nubs: MeasuredNub[] = [];
  const spread = new Map<number, number>();
  const disagree = new Set<number>();
  for (const [i, all] of byCell) {
    const rs = kept.get(i)!;
    if (rs.length === 1) {
      nubs.push(rs[0].nub);
      continue;
    }
    const c = cellCentre(
      rs.map((r) => r.log),
      sigmaB,
    );
    const lin = c.y.map((y) => Math.exp(y)) as RGB;
    // the reading error of the combined value, by the weights of the combination, a_i = w_i / sum w with
    // w_i = 1 / (s_i^2 + sigma_b^2): sum a_i se_i, the standard error of sum a_i y_i when the readings' errors are
    // fully correlated between the photos. That is the upper bound: the white line's error is largely the card's and
    // the light's, common to the photos, and only the pixel noise averages down (the reading does not separate them).
    // The between-photo part sigma_b, independent between photos, is not added here: it is the capture noise, which
    // the coverage adds once per cell (cardCoverage.ts, PHOTO_SD_DE00): an upper bound for the mean of photos that scatter
    // no more than that constant says (guard G6 reports cells that do).
    const a = [0, 1, 2].map((ch) => {
      const w = rs.map((r) => 1 / (r.log.s2[ch] + sigmaB ** 2));
      const sw = w.reduce((x, y) => x + y, 0);
      return w.map((x) => x / sw);
    });
    const mean = (of: (n: MeasuredNub) => RGB | undefined): RGB | undefined =>
      rs.every((r) => of(r.nub))
        ? ([0, 1, 2].map((ch) =>
            rs.reduce((x, r, k) => x + a[ch][k] * of(r.nub)![ch], 0),
          ) as RGB)
        : undefined;
    const se = mean((n) => n.se);
    const relSe = mean((n) => n.relSe);
    nubs.push({
      ...rs[0].nub,
      lin,
      ...(se ? { se } : {}),
      ...(relSe ? { relSe } : {}),
    });
    // the spread (information only) is over every clean photo, also a reading that was set aside
    let d = 0;
    for (let a = 0; a < all.length; a++)
      for (let b = a + 1; b < all.length; b++)
        d = Math.max(
          d,
          deltaE00(linToLab(all[a].nub.lin), linToLab(all[b].nub.lin)),
        );
    spread.set(i, d);
    if (multi.some(([j]) => j === i)) {
      const loo = leaveOut(i);
      if (
        crossPhotoAgreement(
          rs.map((r) => r.log),
          loo.sigma,
          multi.length,
          loo.nu,
        ).flag
      )
        disagree.add(i);
    }
  }
  // (nothing is asked of the photos before one is loaded)
  for (const i of used.length ? (read ?? []) : [])
    if (!idx.includes(i) && !unreadable.includes(i)) unreadable.push(i);
  unreadable.sort((a, b) => a - b);
  return {
    nubs,
    spread,
    unreadable,
    disagree,
    dropped,
    sigmaB,
    notes: [...photoNotes(dropped), ...disagreeNote(disagree)],
  };
}

function photoNotes(dropped: DroppedReading[]): string[] {
  const notes: string[] = [];
  const photos = [...new Set(dropped.map((d) => d.photo))].sort(
    (a, b) => a - b,
  );
  for (const photo of photos)
    for (const kind of ['back', 'glare'] as const) {
      const cells = dropped
        .filter((d) => d.photo === photo && d.kind === kind)
        .map((d) => d.cell)
        .sort((a, b) => a - b);
      if (!cells.length) continue;
      const many = cells.length > 1;
      const tail = `${many ? 'those patches were' : 'that patch was'} read from your other photos.`;
      notes.push(
        kind === 'back'
          ? `Light from behind shone through patch${many ? 'es' : ''} ${cellList(cells)} in photo ${photo} and made ${many ? 'them' : 'it'} read lighter; ${tail}`
          : `Glare near patch${many ? 'es' : ''} ${cellList(cells)} in photo ${photo} changed how ${many ? 'they' : 'it'} read; ${tail}`,
      );
    }
  return notes;
}

function disagreeNote(disagree: Set<number>): string[] {
  if (!disagree.size) return [];
  const cells = [...disagree].sort((a, b) => a - b);
  return [
    `Your photos disagree on patch${cells.length > 1 ? 'es' : ''} ${cellList(cells)} by more than lighting usually explains; ${cells.length > 1 ? 'each is' : 'it is'} read as a robust average of the photos, so take another photo if ${cells.length > 1 ? 'those patches matter' : 'that patch matters'}.`,
  ];
}
