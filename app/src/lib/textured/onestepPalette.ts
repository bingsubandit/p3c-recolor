// Palette of a textured model by the one-step solve: the sampled colours go through the gamut map and a p-median
// over the printable recipes picks the palette (no clustering first). Every palette entry is a recipe; its
// colour is the weighted ΔE00 medoid of the sampled colours it serves, and a colour is classified to the recipe
// nearest to its gamut-mapped colour.
import { deltaE00, labToHex, type Lab } from '../color';
import { rowMedoids } from '../onestep/medoid';
import {
  activeGamut,
  coarsen,
  mapLab,
  oneStepSolve,
  type Client,
  type MappingMode,
} from '../onestep/solve';
import type { Recipe } from '../types';
import type { ColorSamples, Palette } from './palette';

export interface OneStepPalette extends Palette {
  /** recipe of each entry */
  recipes: Recipe[];
  /** index of the palette entry for a colour (Lab) */
  classify: (lab: Lab) => number;
  /** area-weighted mean ΔE00 lost by coarsening the colours into Lab cells (0 when none was needed) */
  coarsenDe: number;
}

/**
 * At most `size` palette entries (every entry counts, pure filaments too). `lambda` is the per-component
 * cost (0 = closest colour). `mode` is the move into the printable range (default: the solver's current mode).
 */
export function onestepPalette(
  samples: ColorSamples,
  size: number,
  lambda = 0,
  mode?: MappingMode,
): OneStepPalette {
  const raw: Client[] = [];
  for (let i = 0; i < samples.n; i++)
    raw.push({
      lab: [samples.lab[i * 3], samples.lab[i * 3 + 1], samples.lab[i * 3 + 2]],
      w: samples.w[i],
    });
  const co = coarsen(raw, activeGamut().cands.length);
  const r = oneStepSolve(co.clients, {
    N: size,
    lambda,
    pureFree: false,
    mode,
  });
  // entries: the facilities that serve at least one colour, heaviest first
  const weight = new Map<number, number>();
  co.clients.forEach((c, i) =>
    weight.set(r.assign[i], (weight.get(r.assign[i]) ?? 0) + c.w),
  );
  const order = [...weight.keys()].sort(
    (a, b) => weight.get(b)! - weight.get(a)! || a - b,
  );
  const labs = co.clients.map((c) => c.lab);
  const med = rowMedoids(
    labs,
    co.clients.map((c) => c.w),
    Array.from(r.assign),
  );
  const total = [...weight.values()].reduce((s, x) => s + x, 0) || 1;
  const lab = order.map((j) => labs[med.get(j)!.index]);
  const recipes = order.map((j) => r.facilities[j].recipe);
  const prints = order.map((j) => r.facilities[j].lab);
  const memo = new Map<string, number>();
  // one gamut per conversion: looking it up rebuilds the candidate list, and this runs for every colour sample
  const gamut = activeGamut();
  const classify = (l: Lab): number => {
    const k = `${l[0].toFixed(3)},${l[1].toFixed(3)},${l[2].toFixed(3)}`;
    let c = memo.get(k);
    if (c !== undefined) return c;
    const t = mapLab(l, mode, gamut);
    let bd = Infinity;
    c = 0;
    for (let i = 0; i < prints.length; i++) {
      const d = deltaE00(t, prints[i]);
      if (d < bd) {
        bd = d;
        c = i;
      }
    }
    memo.set(k, c);
    return c;
  };
  return {
    hex: lab.map((l) => labToHex(l)),
    lab,
    frac: order.map((j) => weight.get(j)! / total),
    recipes,
    classify,
    coarsenDe: co.meanDe,
  };
}
