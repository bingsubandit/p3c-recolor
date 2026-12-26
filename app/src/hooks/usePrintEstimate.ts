import { useMemo } from 'react';
import {
  estimateFromGeometry,
  type LayerGeometry,
  type PrintEstimate,
  type Process,
} from '../lib/printEstimate';
import { filamentRows, type FilamentRow } from '../lib/printSummary';
import type { LoadedModel, Recipe } from '../lib/types';

export interface PrintEstimateInput {
  /** the slicing of the model as it lies on the bed (lib/orient/job.ts); null until there is one */
  geometry: LayerGeometry | null;
  groupKinds: LoadedModel['groupKinds'];
  process: Process;
  /** the palette's recipes belong to another table: nothing is estimated */
  stale: boolean;
  recipes: Record<number, Recipe>;
  /** `topRecipesOf(...).tops` */
  topRecipes: Record<number, Recipe>;
  /** `topRecipesOf(...).mids` */
  midRecipes: Record<number, Recipe>;
  filaments: Parameters<typeof filamentRows>[1];
}

/**
 * The print estimate of the open model: the slicing of the mesh (slow) does not depend on the mixes and comes with
 * the orientation; the estimate itself follows every recipe change.
 */
export function usePrintEstimate(i: PrintEstimateInput): {
  estimate: PrintEstimate | null;
  rows: FilamentRow[];
} {
  const {
    geometry,
    groupKinds,
    process,
    stale,
    recipes,
    topRecipes,
    midRecipes,
    filaments,
  } = i;
  const estimate = useMemo(
    () =>
      geometry && !stale
        ? estimateFromGeometry(geometry, {
            recipes,
            topRecipes,
            midRecipes,
            groupKinds,
            process,
          })
        : null,
    [geometry, stale, recipes, topRecipes, midRecipes, groupKinds, process],
  );
  const rows = useMemo(
    () => (estimate ? filamentRows(estimate, filaments) : []),
    [estimate, filaments],
  );
  return { estimate, rows };
}
