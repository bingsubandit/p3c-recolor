// A see-through recipe's colour over the checker's dark tone, also where the table holds none: a table baked from a
// calibration has only the over-white columns. The value is the one `bakeCore` writes into `dark` (the hollow part
// over the dark backing, same kernel, photons and seed), on the calibration's own optics. It is derived when first
// shown and kept in memory: the stored calibration and its table are never written.
import { CHECKER_DARK_R } from './checker';
import type { RGB } from './color';
import { currentCalibration, type Calibration } from './calibration/store';
import { bake90, bakeSnapshot, ENGINE_PILOT } from './lightmodel/bakeCore';
import { engineModel } from './lightmodel/engine';
import { modelFromSnapshot } from './lightmodel/material';
import { darkHex as tableDarkHex, displayHex, toDisplayHex } from './optimizer';
import type { FilamentRow } from './printSummary';
import type { SetFilament } from './filaments';
import { getActiveFilamentSet } from './printers';
import { recipeKey } from './recipeKey';
import type { Recipe } from './types';

/** per light model; a key with no value is waiting in `jobs` */
const known = new WeakMap<object, Map<string, RGB | undefined>>();
const jobs: (() => void)[] = [];
const listeners = new Set<() => void>();
let version = 0;

/** Changes when derived colours have arrived (for useSyncExternalStore). */
export const getDarkVersion = (): number => version;
export function subscribeDark(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** One recipe per macrotask, so the page stays responsive. */
function run(): void {
  jobs.shift()?.();
  if (jobs.length) {
    setTimeout(run);
    return;
  }
  version++;
  for (const l of listeners) l();
}

function derive(cal: Calibration, recipe: Recipe): RGB {
  const model =
    cal.modelV2 ?? engineModel(modelFromSnapshot(bakeSnapshot(cal.model)));
  return bake90(
    model,
    recipe.slots.map((s) => s - 1),
    recipe.ratios,
    { photons: ENGINE_PILOT },
    7,
    undefined,
    CHECKER_DARK_R,
  );
}

/**
 * Of a see-through print, its colour over the checker's dark tone as shown; undefined for any other, and until a
 * derived colour has been computed (`subscribeDark` then tells).
 */
export function darkHex(recipe: Recipe): string | undefined {
  const stored = tableDarkHex(recipe);
  if (stored) return stored;
  const cal = currentCalibration();
  const filaments = getActiveFilamentSet()?.filaments;
  if (!cal || !recipe.slots.some((s) => filaments?.[s - 1]?.transparency))
    return undefined;
  const source = cal.modelV2 ?? cal.model;
  let values = known.get(source);
  if (!values) known.set(source, (values = new Map()));
  const key = recipeKey(recipe);
  if (!values.has(key)) {
    values.set(key, undefined);
    jobs.push(() => {
      // another calibration took over meanwhile: asked again if it comes back
      if (currentCalibration()?.model !== cal.model) values.delete(key);
      else values.set(key, derive(cal, recipe));
    });
    if (jobs.length === 1) setTimeout(run);
  }
  const v = values.get(key);
  return v && toDisplayHex(v);
}

/** The print summary's rows, a see-through filament as its own wall prints (as on its spool tile). */
export const seeThroughRows = (
  rows: readonly FilamentRow[],
  filaments: readonly Pick<SetFilament, 'transparency'>[],
): FilamentRow[] =>
  rows.map((r) => {
    const solo = { slots: [r.head], ratios: [1] };
    const dark = filaments[r.head - 1]?.transparency
      ? darkHex(solo)
      : undefined;
    return dark ? { ...r, hex: displayHex(solo), dark } : r;
  });
