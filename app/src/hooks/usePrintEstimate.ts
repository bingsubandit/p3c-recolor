import { useMemo } from 'react';
import {
  estimateFromGeometry,
  processOf,
  sliceGeometry,
  type PrintEstimate,
  type Process,
} from '../lib/printEstimate';
import { recipeKey } from '../lib/optimizer';
import { asExported, topFaceDecision } from '../lib/topFaceRule';
import { filamentRows, type FilamentRow } from '../lib/printSummary';
import type { Settings } from '../lib/printers';
import type { LoadedModel, Recipe } from '../lib/types';

export interface PrintEstimateInput {
  /** the model as it lies on the bed; null with none open */
  model: LoadedModel | null;
  /** the palette's recipes belong to another table: nothing is estimated */
  stale: boolean;
  /** the printer template's project settings */
  templateSettings: Settings;
  recipes: Record<number, Recipe>;
  /** `topRecipesOf(...).tops` */
  topRecipes: Record<number, Recipe>;
  /** `topRecipesOf(...).mids` */
  midRecipes: Record<number, Recipe>;
  filaments: Parameters<typeof filamentRows>[1];
}

/**
 * The print estimate of the open model: the slicing of the mesh (slow) does not depend on the mixes, so it is
 * kept per model and process; the estimate itself follows every recipe change.
 */
export function usePrintEstimate(i: PrintEstimateInput): {
  proc: Process;
  estimate: PrintEstimate | null;
  rows: FilamentRow[];
  /** the export's decision per triangle (lib/topFaceRule.ts); undefined with no model */
  topMask: Uint8Array | undefined;
} {
  const {
    model,
    stale,
    templateSettings,
    recipes,
    topRecipes,
    midRecipes,
    filaments,
  } = i;
  const objectSettings = (
    model?.raw as { settings?: Record<string, string> } | undefined
  )?.settings;
  const proc = useMemo(
    () => processOf(templateSettings, objectSettings),
    [templateSettings, objectSettings],
  );
  const decision = useMemo(
    () =>
      model && (model.raw as { kind?: string } | undefined)?.kind !== 'textured'
        ? topFaceDecision(model.positions, proc)
        : undefined,
    [model, proc],
  );
  // the mixes matter only where a mesh is placed more than once
  const repeatMixes = model?.repeats
    ?.flatMap((r) => r.exts)
    .map((e) => (recipes[e] ? recipeKey(recipes[e]) : String(e)))
    .join(';');
  const topMask = useMemo(
    () =>
      model && decision
        ? asExported(decision, model.repeats, (e) =>
            recipes[e] ? recipeKey(recipes[e]) : String(e),
          )
        : undefined,
    [model, decision, repeatMixes],
  );
  const geometry = useMemo(
    () =>
      model && !stale
        ? sliceGeometry(
            model.positions,
            model.states,
            model.usedExtruders[0] ?? 1,
            proc,
            topMask,
          )
        : null,
    [model, stale, proc, topMask],
  );
  const groupKinds = model?.groupKinds;
  const estimate = useMemo(
    () =>
      geometry && !stale
        ? estimateFromGeometry(geometry, {
            recipes,
            topRecipes,
            midRecipes,
            groupKinds,
            process: proc,
          })
        : null,
    [geometry, stale, recipes, topRecipes, midRecipes, groupKinds, proc],
  );
  const rows = useMemo(
    () => (estimate ? filamentRows(estimate, filaments) : []),
    [estimate, filaments],
  );
  return { proc, estimate, rows, topMask };
}
