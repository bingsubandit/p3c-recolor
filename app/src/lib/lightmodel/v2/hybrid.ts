// Routing of predictions between the Monte Carlo kernel and adding-doubling (multi-fidelity fit, steps 2-3).
import type { RGB } from '../../color';
import { adValue, type ADOptions } from './ad';
import { buildKernelInput } from './predict';
import type { ModelV2, ObsGeometry, RecipeRef } from './types';

/** The AD prediction of one observation, per channel (what `predictObs` estimates, without noise). */
export function adPredict(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  opts: ADOptions = {},
): { value: RGB; exact: boolean; notes: string[] } {
  const value: RGB = [0, 0, 0];
  let exact = true;
  const notes = new Set<string>();
  for (let ch = 0; ch < 3; ch++) {
    const r = adValue(buildKernelInput(m, recipe, geom, ch, 1, 0).input, opts);
    value[ch] = r.value;
    exact = exact && r.exact;
    for (const n of r.notes) notes.add(n);
  }
  return { value, exact, notes: [...notes] };
}
