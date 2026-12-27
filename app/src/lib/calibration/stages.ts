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

export const STAGES: Record<Stage, number> = {
  read: 2,
  combine: 2,
  fit: 2,
  model: 1,
};

export const versionOf = (stamp: number | undefined): number => stamp ?? 1;

/** Today's stamps of these stages, as fields to store. */
export function stamps<S extends Stage>(
  ...of: S[]
): Partial<Record<S, number>> {
  return Object.fromEntries(
    of.flatMap((s) => (STAGES[s] > 1 ? [[s, STAGES[s]]] : [])),
  ) as Partial<Record<S, number>>;
}
