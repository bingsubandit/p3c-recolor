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
 * The `lmmap` search in the app's fit (fitSearch.ts). Off until the owner approves; `?lmmap` turns it on for one page.
 * Switching it on is stage `fit` version 3: its entry goes into stageLedger.json then.
 */
export const LMMAP_FIT = false;
export const lmmapFit = (): boolean =>
  LMMAP_FIT ||
  (typeof location !== 'undefined' &&
    new URLSearchParams(location.search).has('lmmap'));

/**
 * The next card finder (cardDetectV2.ts) in place of cardDetect.ts. Off; `?finder2` turns it on for one page.
 * A calibration made with it on stores `read` FINDER_READ. That is not `STAGES.read`: only the corners differ, and
 * pictures are read again from their stored corners, so no saved calibration is due for it. The next change of the
 * reading itself takes the version after FINDER_READ. Switching it on adds that version to stageLedger.json.
 */
export const CARD_FINDER_V2 = false;
export const cardFinderV2 = (): boolean =>
  CARD_FINDER_V2 ||
  (typeof location !== 'undefined' &&
    new URLSearchParams(location.search).has('finder2'));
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
  const now = (s: S) =>
    s === 'read' && cardFinderV2() ? FINDER_READ : STAGES[s];
  return Object.fromEntries(
    of.flatMap((s) => (now(s) > 1 ? [[s, now(s)]] : [])),
  ) as Partial<Record<S, number>>;
}
