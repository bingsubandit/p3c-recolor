// Helpers of the plate v3 unit and recipe design study (plate_design.sim.ts): plans for each design, observation
// filters that model removed features, truths with black-model terms, and the held-out recipe set.
// Nothing here touches the plate generator or the app: plans are assembled from the generator's own CMYKW plan.
import type { Recipe } from '../src/lib/types';
import type {
  ObservationV2,
  PieceSpec,
  PlateV3Plan,
  UnitSpec,
} from '../src/lib/calibration/v3/types';
import { PIECE_PITCH_Y } from '../src/lib/calibration/v3/mesh';
import { GEOM, recipeLabel } from '../src/lib/calibration/v3/plate';
import { pinsPerGap } from '../src/lib/calibration/v3/pins';
import { backingFor } from '../src/lib/lightmodel/v2/backing';
import { cloneModelV2 } from '../src/lib/lightmodel/v2/model';
import type {
  ModelV2,
  ObsGeometry,
  PrintGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import {
  anchorWhite,
  cmykwPlan,
  drawTruth,
  gauss,
  rng,
} from '../tests/helpers/simObsV3';

export type Design = 'a' | 'b' | "b'" | 'c' | 'd' | "e'" | 'f' | 'f16';
export const DESIGNS: Design[] = ['a', 'b', "b'", 'c', 'd', "e'", 'f', 'f16'];

const C = 1,
  M = 2,
  Y = 3,
  K = 4,
  W = 5;
type Parts = [number, number][];
const R = (...p: Parts): Recipe => {
  const s = [...p].sort((a, b) => a[0] - b[0]);
  return { slots: s.map((x) => x[0]), ratios: s.map((x) => x[1] / 100) };
};

/** Recipes of design e' (researcher's list), in plate order: 3 solos, 9 K mixes, 6 tints, 9 CMY mixes = 27. */
export const E_RECIPES: Recipe[] = [
  R([C, 100]),
  R([M, 100]),
  R([Y, 100]),
  R([C, 95], [K, 5]),
  R([M, 95], [K, 5]),
  R([Y, 95], [K, 5]),
  R([M, 80], [K, 20]),
  R([Y, 80], [K, 20]),
  R([K, 10], [W, 90]),
  R([K, 40], [W, 60]),
  R([C, 40], [K, 10], [W, 50]),
  R([M, 45], [Y, 45], [K, 10]),
  R([Y, 50], [W, 50]),
  R([Y, 15], [W, 85]),
  R([C, 20], [W, 80]),
  R([M, 5], [W, 95]),
  R([M, 40], [Y, 10], [W, 50]),
  R([C, 25], [Y, 25], [W, 50]),
  R([C, 25], [M, 75]),
  R([C, 75], [M, 25]),
  R([C, 50], [Y, 50]),
  R([C, 25], [Y, 75]),
  R([M, 50], [Y, 50]),
  R([M, 25], [Y, 75]),
  R([C, 25], [M, 25], [Y, 50]),
  R([C, 20], [M, 60], [Y, 20]),
  R([C, 35], [M, 35], [Y, 30]),
];

/** The plate's recipe units (from the generator's CMYKW plan). */
const currentUnits = (): Recipe[] => cmykwPlan().units.map((u) => u.recipe);

/** Recipes of a design, in plate order. */
export function designRecipes(d: Design): Recipe[] {
  if (d === "e'") return E_RECIPES;
  const cur = currentUnits();
  if (d === 'f16')
    // f minus M95K5 and Y95K5 (geometry A': 8 units per piece)
    return designRecipes('f').filter(
      (r) => !['M95K5', 'Y95K5'].includes(recipeLabel(r)),
    );
  if (d === 'f')
    return cur.map((r) =>
      recipeLabel(r) === 'C80K20' ? R([Y, 30], [W, 70]) : r,
    );
  return cur;
}

/** Plan of a design: the generator's plan for the current units; a new row layout for e' and f. */
export function designPlan(d: Design): PlateV3Plan {
  const base = cmykwPlan();
  const recipes = designRecipes(d);
  const eNew = d === "e'";
  // f16 is geometry A' (8 units per piece). The 1D observation model does not depend on pin width, so the 6 mm W / 3 mm K
  // pins of A' are not represented here: pin observations are as the study defined them (one per pin, same kernel).
  const perPiece = d === 'f16' ? 8 : 9;
  const nPieces = Math.ceil(recipes.length / perPiece);
  const g0 = base.geometry;
  // e': units 10 mm tall, no roof; wall z 5..10 (box z 6..8 as before), flat top at z 10
  const geometry = eNew ? { ...g0, zRF: 9, zTop: 10 } : g0;
  const ppg = pinsPerGap(g0.pinLayout);
  const gapW = ppg * g0.pinw;
  const units: UnitSpec[] = [];
  const pieces: PieceSpec[] = [];
  let pinFirst = 0;
  for (let p = 0; p < nPieces; p++) {
    const rs = recipes.slice(p * perPiece, (p + 1) * perPiece);
    const rowL = rs.length * g0.pitch + gapW;
    const rx0 = (GEOM.BED_FRAME - rowL) / 2;
    const by0 = GEOM.BASE_Y0 + p * PIECE_PITCH_Y;
    const idx: number[] = [];
    rs.forEach((r, j) => {
      const i = units.length;
      idx.push(i);
      units.push({
        index: i,
        label: recipeLabel(r),
        recipe: r,
        slot: i + 1,
        x0: rx0 + gapW + j * g0.pitch,
        y0: by0 + 6,
        piece: p,
      });
    });
    pieces.push({
      id: String.fromCharCode(65 + p),
      kind: 'row',
      units: idx,
      pinFirst,
      pinCount: (rs.length + 1) * ppg,
      photos: ['F', 'T'],
      base: {
        x0: rx0 - GEOM.BASE_MARGIN,
        x1: rx0 + rowL + GEOM.BASE_MARGIN,
        y0: by0,
        y1: by0 + GEOM.BASE_D,
      },
    });
    pinFirst += (rs.length + 1) * ppg;
  }
  pieces.push({
    id: String.fromCharCode(65 + nPieces),
    kind: 'wedge',
    units: [],
    pinFirst,
    pinCount: 0,
    photos: ['T'],
    base: g0.stripBase,
  });
  return { ...base, units, pieces, geometry };
}

/** Which observations a design keeps (removed features are modelled by dropping their observations). */
export function keepObs(d: Design, o: ObservationV2): boolean {
  const mix = o.unit !== undefined && o.recipe.comps.length > 1;
  const hasK = o.recipe.comps.includes(K - 1);
  const roof = o.feature === 'roofF' || o.feature === 'roofT';
  const top = o.feature === 'top';
  const skin = o.feature === 'skinK' || o.feature === 'skinW';
  switch (d) {
    case 'a':
    case 'f':
    case 'f16':
      return true;
    case 'b':
      return !(mix && (roof || top));
    case "b'":
    case "e'":
      return !roof;
    case 'c':
      return !(mix && !hasK && skin);
    case 'd':
      return !(mix && (roof || top)) && !(mix && !hasK && skin);
  }
}

export interface BlackTruth {
  dK: number;
  dC: number;
  hW: number;
  hC: number;
}

/**
 * Truth seed 10 + t (t = 1..6): drawTruth plus black-model terms drawn from the fit's priors (truncated to the
 * valid range). t = 7 is misspecified: the seed-11 draw with Henyey-Greenstein g = 0.3 in every filament, which the
 * fit (g fixed at 0) cannot represent.
 */
export function makeTruth(
  prior: ModelV2,
  t: number,
  rescore = false,
): ModelV2 {
  // rescore (confirmatory): truths 1-6 are seeds 17-22, truth 7 is misspecified on the new seed 23
  const seed = rescore ? 16 + t : t === 7 ? 11 : 10 + t;
  const base = drawTruth(prior, seed);
  const r = rng(9000 + seed);
  const trunc = (mean: number, sd: number, lo: number, hi: number) => {
    for (let k = 0; k < 100; k++) {
      const v = mean + sd * gauss(r);
      if (v >= lo && v <= hi) return v;
    }
    return mean;
  };
  const black: BlackTruth = {
    dK: trunc(0.002, 0.004, 0.0002, 0.02),
    dC: trunc(0.002, 0.004, 0.0002, 0.02),
    hW: trunc(0.1, 0.3, 0.01, 0.9),
    hC: trunc(0.3, 0.3, 0.02, 0.95),
  };
  const m = cloneModelV2(base);
  m.blackModel = 'physical';
  m.black = black;
  if (t === 7) m.filaments.forEach((f) => (f.g = 0.3));
  return anchorWhite(m);
}

const key = (r: RecipeRef): string => {
  const o = r.comps
    .map((c, i) => [c, Math.round(r.ratios[i] * 100)] as const)
    .sort((a, b) => a[0] - b[0]);
  return o.map(([c, p]) => `${c}:${p}`).join(',');
};

/** Held-out recipes: 200 on a 5 % grid, at most 3 components, none in any design: 120 random, 40 pastels, 40 darks. */
export function heldOutRecipes(rescore = false): {
  recipe: RecipeRef;
  cls: 'random' | 'pastel' | 'dark';
}[] {
  const excl = new Set<string>();
  // confirmatory set: also disjoint from the old held-out set; drawn from a new seed (888)
  if (rescore)
    for (const h of heldOutRecipes(false)) excl.add(key(h.recipe));
  for (const d of DESIGNS)
    for (const r of designRecipes(d))
      excl.add(key({ comps: r.slots.map((s) => s - 1), ratios: r.ratios }));
  const grid: RecipeRef[] = [];
  const idx = [0, 1, 2, 3, 4];
  for (let a = 0; a < 5; a++)
    for (let b = a + 1; b < 5; b++) {
      for (let p = 1; p < 20; p++)
        grid.push({ comps: [a, b], ratios: [p / 20, 1 - p / 20] });
      for (let c = b + 1; c < 5; c++)
        for (let p = 1; p < 19; p++)
          for (let q = 1; q < 20 - p; q++)
            grid.push({
              comps: [a, b, c],
              ratios: [p / 20, q / 20, (20 - p - q) / 20],
            });
    }
  void idx;
  const frac = (r: RecipeRef, c: number) => r.ratios[r.comps.indexOf(c)] ?? 0;
  const pool = grid.filter((r) => !excl.has(key(r)));
  const pastel = pool.filter(
    (r) =>
      frac(r, 4) >= 0.6 - 1e-9 &&
      frac(r, 3) <= 0.1 + 1e-9 &&
      r.comps.some((c) => c < 3),
  );
  const dark = pool.filter((r) => frac(r, 3) >= 0.25 - 1e-9);
  const rand = rng(rescore ? 888 : 777);
  const used = new Set<string>();
  const out: { recipe: RecipeRef; cls: 'random' | 'pastel' | 'dark' }[] = [];
  const draw = (
    from: RecipeRef[],
    n: number,
    cls: 'random' | 'pastel' | 'dark',
  ) => {
    let got = 0;
    while (got < n) {
      const r = from[Math.floor(rand() * from.length)];
      const k = key(r);
      if (used.has(k)) continue;
      used.add(k);
      out.push({ recipe: r, cls });
      got++;
    }
  };
  draw(pastel, 40, 'pastel');
  draw(dark, 40, 'dark');
  draw(pool, 120, 'random');
  return out;
}

/** Print geometry of the scored surfaces: 3 wall loops over 15 % infill, 5 top layers, 3 bottom layers. */
export const SCORE_PRINT: PrintGeometry = {
  wallLoops: 3,
  lineWidth: 0.42,
  infillDensity: 0.15,
  topShellLayers: 5,
  bottomShellLayers: 3,
  layer: 0.2,
};

/** Wall (3 loops over infill) and top (5 layers over infill) geometries of a recipe. */
export function scoreGeometries(
  m: ModelV2,
  recipe: RecipeRef,
): { kind: 'wall' | 'top'; geometry: ObsGeometry }[] {
  return [
    {
      kind: 'wall',
      geometry: {
        mode: 'face',
        theta: 90,
        psi: 0,
        depth: 3 * 0.42,
        layer: 0.2,
        backing: backingFor(SCORE_PRINT, 'wall', recipe, m.interior),
      },
    },
    {
      kind: 'top',
      geometry: {
        mode: 'top',
        theta: 0,
        psi: 0,
        depth: 5 * 0.2,
        layer: 0.2,
        backing: backingFor(SCORE_PRINT, 'top', recipe, m.interior),
      },
    },
  ];
}
