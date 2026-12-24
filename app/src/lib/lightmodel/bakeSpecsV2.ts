import { DEFAULT_LAYER_HEIGHT_MM, minFractionAt } from '../optimizer';
import type { RecipeSpec } from './bakeCore';

/**
 * Printable recipes only: singles, pairs and triples on the 5% grid whose every fraction is at least
 * MIN_SUBLAYER_MM / layer height (optimizer.ts), so 935 recipes for 5 filaments and 1791 for 6 at 0.2 mm.
 */
export function printableSpecs(
  n: number,
  layerMm: number = DEFAULT_LAYER_HEIGHT_MM,
  step = 20,
  maxComponents = 3,
): RecipeSpec[] {
  // smallest grid count that is printable (the epsilon keeps 0.12 * 20 = 2.4 -> 3 exact)
  const lo = Math.max(1, Math.ceil(minFractionAt(layerMm) * step - 1e-9));
  const out: RecipeSpec[] = [];
  for (let i = 0; i < n; i++) out.push({ comps: [i], ratios: [1] });
  if (maxComponents >= 2)
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++)
        for (let p = lo; step - p >= lo; p++)
          out.push({ comps: [a, b], ratios: [p / step, (step - p) / step] });
  if (maxComponents >= 3)
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++)
        for (let c = b + 1; c < n; c++)
          for (let p = lo; p <= step - 2 * lo; p++)
            for (let q = lo; step - p - q >= lo; q++)
              out.push({
                comps: [a, b, c],
                ratios: [p / step, q / step, (step - p - q) / step],
              });
  return out;
}
