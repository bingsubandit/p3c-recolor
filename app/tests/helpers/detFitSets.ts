// The five synthetic filament sets of the deterministic card fit (tests and sims/fitdet-gate0.sim.ts), each with
// black and white held for calibration, and parameter draws around the estimate. Nothing here is measured data.
import { set3a } from '../../src/lib/benchmark/evalSet3a';
import { planCard } from '../../src/lib/calibration/card';
import {
  BUILTIN_SET,
  modelFromSet,
  type FilamentSet,
} from '../../src/lib/filaments';
import { engineModel } from '../../src/lib/lightmodel/engine';
import { tieAlbedo } from '../../src/lib/lightmodel/detfit/albedo';
import { cloneModel, type Model } from '../../src/lib/lightmodel/model';
import { setActiveFilamentSet } from '../../src/lib/printers';
import { installMemStorage } from './memStorage';

const [CYAN, MAGENTA, YELLOW, BLACK, WHITE] = BUILTIN_SET.filaments;
/** the filaments the fit may change: the three colours of every set */
export const FREE = [0, 1, 2];
export const DRAW_SIGMA = Math.LN2;

type Colour = { name: string; hex: string; td?: number };

function threeColours(id: string, colours: Colour[]): FilamentSet {
  const held = [BLACK, WHITE].map((f) => ({ ...f, calibrationOnly: true }));
  return {
    id,
    name: id,
    filaments: [...colours, ...held].map((f, i) => ({ ...f, slot: i + 1 })),
  } as FilamentSet;
}

const cmy = [CYAN, MAGENTA, YELLOW];

export const DET_SETS: Record<string, () => FilamentSet> = {
  brown: set3a,
  cmy: () => threeColours('cmy', cmy),
  translucent: () =>
    threeColours(
      'translucent',
      cmy.map((f) => ({ ...f, td: 9 })),
    ),
  dark: () =>
    threeColours('dark', [
      { name: 'Navy', hex: '#1b2a55', td: 0.6 },
      { name: 'Brown', hex: '#4a2f22', td: 0.5 },
      { name: 'Forest', hex: '#1f4a30', td: 0.7 },
    ]),
  matte: () =>
    threeColours('matte', [
      { name: 'Skin', hex: '#e5b99a', td: 2 },
      { name: 'Brick', hex: '#a2452f', td: 1.5 },
      { name: 'Slate', hex: '#52637a', td: 1.5 },
    ]),
};

export interface CardCell {
  slots: number[];
  ratios: number[];
}

/** The estimate of a set and the colour cells of the app's card. Leaves the set active. */
export function syntheticCard(name: string): {
  model: Model;
  cells: CardCell[];
} {
  installMemStorage();
  const set = DET_SETS[name]();
  setActiveFilamentSet(set);
  const plan = planCard();
  const cells = plan.nubs.slice(0, plan.cells).map((n) => ({
    slots: n.recipe.slots.map((s) => s - 1),
    ratios: [...n.recipe.ratios],
  }));
  return { model: modelFromSet(set), cells };
}

/** Seeded standard normal numbers (mulberry32 and Box-Muller). */
export function normals(seed: number): () => number {
  let a = seed >>> 0;
  const uniform = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () =>
    Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
}

/**
 * Draw `seed` of a set's optics: every ln mu_t of the free filaments drawn with sd DRAW_SIGMA around the estimate
 * (times `scale`), the albedo tied to the filament's base colour.
 */
export function drawOptics(model: Model, seed: number, scale = 1): Model {
  const z = normals(seed);
  const out = cloneModel(model);
  const engine = engineModel(out);
  for (const f of FREE)
    for (let c = 0; c < 3; c++) {
      const mut =
        model.filaments[f].mut[c] * scale * Math.exp(DRAW_SIGMA * z());
      engine.filaments[f].mut[c] = mut;
      out.filaments[f].mut[c] = mut;
      const base = model.measuredBase?.[f]?.[c];
      if (base === undefined) throw new Error('drawOptics: no base colour');
      out.filaments[f].alb[c] = tieAlbedo(engine, f, c, base).alb;
    }
  return out;
}
