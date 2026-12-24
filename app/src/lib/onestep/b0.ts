// Baseline scorer B0: today's two-step pipeline (weighted k-means reducePalette to N colours, then
// optimizeColor per palette colour), scored against the original colours of a test case.
// Mirrors paintMesh.ts: each colour is classified to the nearest palette entry in CIELAB (Euclidean).
import { deltaE00, type Lab } from '../color';
import {
  optimizeColor,
  predictedLin,
  getMatchLevel,
  recipeKey,
  recipeLab,
} from '../optimizer';
import { ColorHistogram, reducePalette } from '../textured/palette';
import type { Recipe } from '../types';
import {
  chromaWeightedHueError,
  deltaHPrime00,
  maxConsecutiveJump,
  weightedMean,
  weightedQuantile,
  wastedSlots,
} from './metrics';
import { packedToLab, packedToLin, type TestCase } from './testset';
import type { CaseGeometry } from './diagnostics';

export interface B0Metrics {
  caseId: string;
  cls: number;
  N: number;
  penalty: number;
  /** palette colours reducePalette actually returned (<= N) */
  paletteSize: number;
  /** area-weighted mean and P95 ΔE00 of the printed prediction to the original colour */
  meanDe: number;
  p95De: number;
  /** area-weighted mean of the per-colour reach floor (min ΔE00 to any candidate), no N limit */
  reachFloorMean: number;
  /** optimality gap to the N-free floor: meanDe - reachFloorMean */
  gapToFloor: number;
  /** area-weighted mean |ΔH'00| to the original */
  meanDH00: number;
  /** chroma-weighted CAM16 hue error in degrees */
  hueErrDeg: number;
  /** N minus distinct recipes (duplicate or missing palette entries) */
  wasted: number;
  /** distinct mixed (multi-slot) recipes used */
  mixedUsed: number;
  /** ordered cases only: largest ΔE00 jump of the output between consecutive steps, and of the input */
  rampOutJump?: number;
  rampInJump?: number;
}

export function scoreB0(
  c: TestCase,
  g: CaseGeometry,
  N: number,
  penalty: number,
): B0Metrics {
  const hist = new ColorHistogram();
  for (const x of c.colors) hist.add(x.packed, x.w);
  const pal = reducePalette(hist.finish(), N);
  const recipes: Recipe[] = pal.hex.map(
    (hex) => optimizeColor(hex, { simplicityPenalty: penalty }).best.recipe,
  );
  const outLab: Lab[] = recipes.map((r) => recipeLab(r));
  // classify: nearest palette entry in CIELAB (Euclidean), as paintMesh.ts does
  const assign = g.labs.map((l) => {
    let bi = 0,
      bd = Infinity;
    pal.lab.forEach((q, i) => {
      const d = (l[0] - q[0]) ** 2 + (l[1] - q[1]) ** 2 + (l[2] - q[2]) ** 2;
      if (d < bd) {
        bd = d;
        bi = i;
      }
    });
    return bi;
  });
  const out = assign.map((a) => outLab[a]);
  const de = g.labs.map((l, i) => deltaE00(l, out[i]));
  const meanDe = weightedMean(de, g.w);
  const floor = weightedMean(g.reach, g.w);
  const keys = recipes.map(recipeKey);
  const used = new Set(assign);
  const usedKeys = [...used].map((i) => keys[i]);
  const m: B0Metrics = {
    caseId: c.id,
    cls: c.cls,
    N,
    penalty,
    paletteSize: pal.hex.length,
    meanDe,
    p95De: weightedQuantile(de, g.w, 0.95),
    reachFloorMean: floor,
    gapToFloor: meanDe - floor,
    meanDH00: weightedMean(
      g.labs.map((l, i) => Math.abs(deltaHPrime00(l, out[i]))),
      g.w,
    ),
    hueErrDeg: chromaWeightedHueError(
      c.colors.map((x) => packedToLin(x.packed)),
      assign.map((a) => outLinOf(recipes[a])),
      g.w,
    ),
    wasted: wastedSlots(N, usedKeys),
    mixedUsed: new Set(
      [...used].filter((i) => recipes[i].slots.length > 1).map((i) => keys[i]),
    ).size,
  };
  if (c.ordered) {
    m.rampOutJump = maxConsecutiveJump(out);
    m.rampInJump = maxConsecutiveJump(
      c.colors.map((x) => packedToLab(x.packed)),
    );
  }
  return m;
}

const linCache = new Map<string, [number, number, number]>();
function outLinOf(r: Recipe): [number, number, number] {
  const k = recipeKey(r);
  let v = linCache.get(k);
  if (!v) {
    v = predictedLin(r, 90);
    linCache.set(k, v);
  }
  // on the model colours' scale, like recipeLab
  const level = getMatchLevel();
  return [v[0] / level, v[1] / level, v[2] / level];
}
