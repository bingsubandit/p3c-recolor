// Print V (project/research/black-physics-plan.md 5.2): predictions of every readout window of a ModelV2, on the
// same footing as plate v3 (q = (sample - K ref) / (W ref - K ref) per channel against the K and W pin or bare-half
// references of the window). Shared by black_v_p0.sim.ts (shipped model, written before any photo) and
// black_v_fit_predict.sim.ts (general model fitted on the V1 windows, predicts V2). Nothing here fits anything.
import { deltaE00, linToHex, type RGB } from '../src/lib/color';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import {
  blackVWindows,
  type BlackVPlan,
  type VWindow,
} from '../src/lib/calibration/blackV/plan';
import {
  kernelKey,
  windowKernel,
  type WindowKernel,
} from '../src/lib/calibration/blackV/predict';
import type { EvalPool } from '../src/lib/calibration/fitv2/pool';
import {
  PHOTON_SEEDS,
  predictUnique,
  predictUniqueAsync,
  safeLab,
  summary,
  type Pred,
} from './plateALib';

export interface WindowRow {
  id: string;
  piece: number;
  pieceId: string;
  unit: number;
  label: string;
  feature: 'skin' | 'tile';
  loops?: number;
  tileIndex?: number;
  depthMm: number;
  backing: 'K' | 'W';
  split: 'fit' | 'heldout';
  refs: { k: string; w: string };
  sample: { lin: number[]; sd: number[]; lab: number[]; hex: string };
  refK: number[];
  refW: number[];
  qPred: number[];
  noiseFloorDE00: number;
  seedSpreadDE00: number;
}

export interface RefRow {
  id: string;
  feature: 'pin' | 'bare';
  backing: 'K' | 'W';
  lin: number[];
  hex: string;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number) =>
  Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

export type PredMap = Map<string, Pred>;

/** The unique (recipe, geometry) kernels of the windows, in window order (windows with equal keys share one). */
export function uniqueKernels(
  plan: BlackVPlan,
  windows: VWindow[] = blackVWindows(plan),
): { key: string; kernel: WindowKernel }[] {
  const out: { key: string; kernel: WindowKernel }[] = [];
  const seen = new Set<string>();
  for (const w of windows) {
    const kernel = windowKernel(plan, w);
    const key = kernelKey(kernel);
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ key, kernel });
    }
  }
  return out;
}

/** Rows and reference rows from the predictions of every unique kernel (keyed by kernelKey) and their seed spreads. */
export function assembleRows(
  plan: BlackVPlan,
  map: PredMap,
  seedSpread: Map<string, number>,
  opts: { draws?: number; windows?: VWindow[] } = {},
): { rows: WindowRow[]; refs: RefRow[] } {
  const DRAWS = opts.draws ?? 400;
  const ws = opts.windows ?? blackVWindows(plan);
  const kern = new Map(ws.map((w) => [w.id, windowKernel(plan, w)]));
  const get = (id: string): { p: Pred; spread: number } => {
    const key = kernelKey(kern.get(id)!);
    const p = map.get(key);
    if (!p) throw new Error(`missing prediction for ${id}`);
    return { p, spread: seedSpread.get(key) ?? NaN };
  };
  const R = rng(12345);
  const rows: WindowRow[] = [];
  for (const w of ws) {
    if (w.feature !== 'skin' && w.feature !== 'tile') continue;
    const x = get(w.id);
    const K = get(w.refs!.k).p,
      W = get(w.refs!.w).p;
    const q = [0, 1, 2].map(
      (c) => (x.p.value[c] - K.value[c]) / (W.value[c] - K.value[c]),
    ) as RGB;
    const draws: number[] = [];
    for (let d = 0; d < DRAWS; d++) {
      const ex = x.p.value.map((v, c) => v + gauss(R) * x.p.sd[c]) as RGB;
      const ek = K.value.map((v, c) => v + gauss(R) * K.sd[c]) as RGB;
      const ew = W.value.map((v, c) => v + gauss(R) * W.sd[c]) as RGB;
      const vm = [0, 1, 2].map((c) => ek[c] + q[c] * (ew[c] - ek[c])) as RGB;
      draws.push(deltaE00(safeLab(ex), safeLab(vm)));
    }
    const u = plan.units[w.unit!];
    rows.push({
      id: w.id,
      piece: w.piece,
      pieceId: plan.pieces[w.piece].id,
      unit: w.unit!,
      label: u.label,
      feature: w.feature,
      ...(w.loops !== undefined ? { loops: w.loops } : {}),
      ...(w.tileIndex !== undefined ? { tileIndex: w.tileIndex } : {}),
      depthMm: w.depthMm!,
      backing: w.backing,
      split: u.split,
      refs: w.refs!,
      sample: {
        lin: x.p.value.map((v) => +v.toFixed(5)),
        sd: x.p.sd.map((v) => +v.toExponential(2)),
        lab: safeLab(x.p.value).map((v) => +v.toFixed(2)),
        hex: linToHex(x.p.value),
      },
      refK: K.value.map((v) => +v.toFixed(5)),
      refW: W.value.map((v) => +v.toFixed(5)),
      qPred: q.map((v) => +v.toFixed(4)),
      noiseFloorDE00: +summary(draws).median.toFixed(3),
      seedSpreadDE00: +(x.spread || 0).toFixed(3),
    });
  }
  const refs: RefRow[] = ws
    .filter((w) => w.feature === 'pin' || w.feature === 'bare')
    .map((w) => {
      const p = get(w.id).p;
      return {
        id: w.id,
        feature: w.feature as 'pin' | 'bare',
        backing: w.backing,
        lin: p.value.map((v) => +v.toFixed(5)),
        hex: linToHex(p.value),
      };
    });
  return { rows, refs };
}

/** Predict every window of the plan with the model (all in one process). */
export function predictWindows(
  m: ModelV2,
  plan: BlackVPlan,
  photons: number,
  opts: { seeds?: number[]; draws?: number; windows?: VWindow[] } = {},
): { rows: WindowRow[]; refs: RefRow[]; uniquePredictions: number } {
  const uniq = uniqueKernels(plan, opts.windows);
  const { map, seedSpread } = predictUnique(
    m,
    uniq.map((u) => u.kernel) as never,
    photons,
    opts.seeds ?? PHOTON_SEEDS,
  );
  return {
    ...assembleRows(plan, map, seedSpread, opts),
    uniquePredictions: uniq.length,
  };
}

/** `predictWindows` on a worker pool (bit-identical, see `predictUniqueAsync`). */
export async function predictWindowsAsync(
  pool: EvalPool,
  m: ModelV2,
  plan: BlackVPlan,
  photons: number,
  opts: { seeds?: number[]; draws?: number; windows?: VWindow[] } = {},
): Promise<{ rows: WindowRow[]; refs: RefRow[]; uniquePredictions: number }> {
  const uniq = uniqueKernels(plan, opts.windows);
  const { map, seedSpread } = await predictUniqueAsync(
    pool,
    m,
    uniq.map((u) => u.kernel) as never,
    photons,
    opts.seeds ?? PHOTON_SEEDS,
  );
  return {
    ...assembleRows(plan, map, seedSpread, opts),
    uniquePredictions: uniq.length,
  };
}
