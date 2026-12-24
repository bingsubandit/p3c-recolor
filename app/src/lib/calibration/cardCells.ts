// Which readings of a card count (Dec 15). The ten-cell minimum counts accepted RECIPE cells only: the K and W
// reference strips are measured too and the fit uses them (they are pure observations of black and white), but a
// reading of a reference is not a colour cell and says nothing about the mixtures the minimum is about.
import type { CardPlan } from './card';
import type { MeasuredNub } from './measure';
import type { QualityIssue } from './photoQuality';

/**
 * Fewest accepted colour cells to start a fit, `min(MIN_RECIPE_CELLS, cells on the card)`. NO DERIVATION: the
 * figure 10 was typed into the first calibration dialog (commit aaba89a, "Needs at least 10 measured nubs", for
 * the 13 nub plate) and carried over unchanged to the 16 cell card (af4ae8b). The per-material coverage report
 * (cardCoverage.ts) is the criterion that is derived; this count is only a first gate and is kept as it was.
 */
export const MIN_RECIPE_CELLS = 10;

/** Plan nub indices whose reading is accepted: read, and not named by a blocking photo issue unless the user overrode it. */
export function acceptedSet(
  measured: readonly MeasuredNub[],
  issues: readonly QualityIssue[],
  overridden: boolean,
): Set<number> {
  const rejected = new Set<number>(
    overridden
      ? []
      : issues.filter((i) => i.severity === 'block').flatMap((i) => i.nubs),
  );
  return new Set(
    measured.filter((m) => !rejected.has(m.index)).map((m) => m.index),
  );
}

/** Accepted colour cells (not references). */
export const acceptedRecipeCells = (
  plan: Pick<CardPlan, 'cells'>,
  accepted: ReadonlySet<number>,
): number => [...accepted].filter((i) => i < plan.cells).length;

export const minRecipeCells = (plan: Pick<CardPlan, 'cells'>): number =>
  Math.min(MIN_RECIPE_CELLS, plan.cells);
