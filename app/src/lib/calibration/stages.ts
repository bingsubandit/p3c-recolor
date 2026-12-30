// The version of each stage between a photo and a colour. A number goes up only when the stage's output changes:
// stages.test.ts compares today's output on frozen inputs with stageLedger.json, which is only ever added to.
//
//   read     photo -> cell values          (stamped on the readings)
//   combine  photos -> one value per cell  (stamped on the readings)
//   fit      values -> filament optics     (stamped on the calibration record and its table)
//   model    optics -> colours             (stamped on the calibration record and every table)
//
// A missing stamp means 1, and version 1 is not written, so what is stored today is neither rewritten nor
// computed again.
export type Stage = 'read' | 'combine' | 'fit' | 'model';

/**
 * The `lmmap` search in the app's fit (fitSearch.ts), stage `fit` version 3. Off again: set false (`?lmmap` then
 * turns it on for one page).
 */
export const LMMAP_FIT = true;
export const lmmapFit = (): boolean =>
  LMMAP_FIT ||
  (typeof location !== 'undefined' &&
    new URLSearchParams(location.search).has('lmmap'));

/**
 * The `read` stamp of new readings: the card finder is cardDetectV2.ts. It is above `STAGES.read`, against which a
 * saved calibration is due: only the found corners differ, and pictures are read again from their stored corners, so
 * no saved calibration is due for it. The next change of the reading itself takes the version after this one.
 */
export const FINDER_READ = 4;

export const STAGES: Record<Stage, number> = {
  read: 3,
  combine: 2,
  fit: lmmapFit() ? 3 : 2,
  model: 1,
};

export const versionOf = (stamp: number | undefined): number => stamp ?? 1;

/** Today's stamps of these stages, as fields to store. */
export function stamps<S extends Stage>(
  ...of: S[]
): Partial<Record<S, number>> {
  const now = (s: S) => (s === 'read' ? FINDER_READ : STAGES[s]);
  return Object.fromEntries(
    of.flatMap((s) => (now(s) > 1 ? [[s, now(s)]] : [])),
  ) as Partial<Record<S, number>>;
}
