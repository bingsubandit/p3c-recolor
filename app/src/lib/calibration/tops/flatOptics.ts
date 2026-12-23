// Optics of the flat top print (project/test-prints/s3b-flat-tops/PREREGISTRATION-2026-12-23.md): the adding-doubling
// top of a stack, and the registered use of the single-filament tiles. Shared by the sim that froze the predictions
// (app/sims/s3b_flat_tops.sim.ts) and the scorer.
import type { RGB } from '../../color';
import { adPredict } from '../../lightmodel/v2/hybrid';
import { cloneModelV2 } from '../../lightmodel/v2/model';
import type { Backing, ModelV2, RecipeRef } from '../../lightmodel/v2/types';

/** Layer height of the print, mm. */
export const FLAT_LAYER = 0.2;

export function topColour(
  m: ModelV2,
  r: RecipeRef,
  depth: number,
  backing: Backing,
): RGB {
  const a = adPredict(m, r, {
    mode: 'top',
    theta: 0,
    psi: 0,
    depth,
    layer: FLAT_LAYER,
    backing,
  });
  if (!a.exact) throw new Error('adding-doubling is not exact');
  return a.value;
}

/**
 * The registered use of the single-filament tiles: per colour filament and channel, the albedo at which the predicted
 * tile equals the measured one (bisection; the tile gets lighter with the albedo). Extinction stays the card fit's.
 */
export function solveTopAlbedo(
  m: ModelV2,
  solos: { filament: number; lin: RGB }[],
  thickness: number,
  under: Backing,
): ModelV2 {
  const out = cloneModelV2(m);
  for (const { filament, lin } of solos) {
    const lo = [0, 0, 0],
      hi = [1 - 1e-6, 1 - 1e-6, 1 - 1e-6];
    const one: RecipeRef = { comps: [filament], ratios: [1] };
    for (let i = 0; i < 40; i++) {
      out.filaments[filament].alb = lo.map((v, c) => (v + hi[c]) / 2) as RGB;
      const p = topColour(out, one, thickness, under);
      for (let c = 0; c < 3; c++)
        if (p[c] < lin[c]) lo[c] = out.filaments[filament].alb[c];
        else hi[c] = out.filaments[filament].alb[c];
    }
  }
  return out;
}
