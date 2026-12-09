// Equivalence of the GPU kernel with the CPU (WebAssembly) kernel: representative kernel inputs from the v3 plate and
// the z-test of every tally (difference over combined Monte Carlo sd).
import { layoutBoxes } from '../../src/lib/calibration/v3/layout';
import { cmykwPlan } from '../../src/lib/calibration/v3/synth';
import { adTail } from '../../src/lib/lightmodel/v2/ad';
import {
  prepareKernel,
  runPrepared,
  tallyLength,
} from '../../src/lib/lightmodel/v2/kernel';
import { cloneModelV2 } from '../../src/lib/lightmodel/v2/model';
import { buildKernelInput } from '../../src/lib/lightmodel/v2/predict';
import type {
  KernelInput,
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../../src/lib/lightmodel/v2/types';
import type { GpuKernel } from '../../src/lib/lightmodel/v2/gpu/kernelGpu';
import { priorModel, sceneCentres } from './simObsV3';
import { surfaceId, truthSurface } from './synthV3Truth';

export interface EquivConfig {
  name: string;
  input: KernelInput;
}

const ALL_GRAD = {
  mut: true,
  alb: true,
  g: true,
  ri: true,
  rback: true,
  lambert: true,
  rLayer: true,
  rLoop: true,
};

/** The first surface of each kind of the plate (wall, roof, top, skin over K, skin over W, pin, wedge ...). */
export function plateSurfaces(): {
  id: string;
  recipe: RecipeRef;
  geometry: ObsGeometry;
}[] {
  const plan = cmykwPlan();
  const seen = new Set<string>();
  const out: { id: string; recipe: RecipeRef; geometry: ObsGeometry }[] = [];
  for (const photo of ['F', 'T'] as const) {
    plan.pieces.forEach((pc, piece) => {
      if (!pc.photos.includes(photo)) return;
      const cameras = sceneCentres(plan, piece);
      for (const b of layoutBoxes(plan, photo, undefined, piece)) {
        const id = surfaceId(b.id);
        const s = truthSurface(plan, id, { cameras });
        if (!s) continue;
        const kind = id.split(':').slice(0, 2).join(':');
        const mixed = s.recipe.comps.length > 1 ? 'mix' : 'solo';
        const key = `${kind}:${mixed}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ id: `${kind} ${mixed}`, ...s });
      }
    });
  }
  return out;
}

/** A model whose filament `f` is clear: very low extinction, no absorption. */
export function withClear(m: ModelV2, f: number): ModelV2 {
  const c = cloneModelV2(m);
  c.filaments[f] = { mut: [0.4, 0.4, 0.4], alb: [0.9995, 0.9995, 0.9995] };
  return c;
}

export function equivConfigs(
  photons: number,
  seed0: number,
  only?: RegExp,
): EquivConfig[] {
  const prior = priorModel();
  const withIf = cloneModelV2(prior);
  withIf.rLayer = 0.08;
  withIf.rLoop = 0.05;
  const surfaces = plateSurfaces();
  const out: EquivConfig[] = [];
  let seed = seed0;
  const add = (
    name: string,
    m: ModelV2,
    s: { recipe: RecipeRef; geometry: ObsGeometry },
    o: { anchor?: ModelV2; tail?: boolean } = {},
  ) => {
    if (only && !only.test(name)) return;
    const b = buildKernelInput(
      m,
      s.recipe,
      s.geometry,
      1,
      photons,
      (seed += 1000),
      ALL_GRAD,
      o.anchor,
    );
    if (o.tail) b.input.tail = adTail(b.input);
    out.push({ name, input: b.input });
  };
  for (const s of surfaces) add(s.id, prior, s);
  // opt-in features on a wall, a roof and a top
  const pick = (re: RegExp) => surfaces.find((s) => re.test(s.id))!;
  for (const re of [/^F:wall mix/, /^F:roofF/, /^T:top/]) {
    const s = pick(re);
    add(`${s.id} +planes`, withIf, s);
    const anchor = cloneModelV2(withIf);
    anchor.ri = prior.ri * 1.1;
    add(`${s.id} +planes +anchor`, withIf, s, { anchor });
  }
  for (const re of [/^F:skinK/, /^F:skinW/, /^T:top/]) {
    const s = pick(re);
    add(`${s.id} +tail`, prior, s, { tail: true });
  }
  // a clear filament (index 2) in the mix and in a wall
  const clear = withClear(prior, 2);
  const mixed = pick(/^F:wall mix/);
  add(`${mixed.id} clear`, clear, {
    recipe: { comps: [2, 3], ratios: [0.5, 0.5] },
    geometry: mixed.geometry,
  });
  add(`F:wall solo clear`, clear, {
    recipe: { comps: [2], ratios: [1] },
    geometry: mixed.geometry,
  });
  return out;
}

export interface TallyZ {
  /** index into the tally array */
  index: number;
  z: number;
}

export interface EquivResult {
  name: string;
  /** number of tallies compared (those with a nonzero sd) */
  n: number;
  maxAbsZ: number;
  chi2: number;
  worst: { index: number; cpu: number; gpu: number; sd: number };
}

/**
 * z of every tally: (cpu - gpu) / sqrt(sd_cpu^2 + sd_gpu^2). The GPU's sd comes from its per-thread partial sums; the
 * CPU run has the same photon count and the same physics, so the same sd (checked separately against replicas).
 */
export async function compareConfig(
  gpu: GpuKernel,
  c: EquivConfig,
  seedCpu: number,
  seedGpu: number,
  threads: number,
): Promise<EquivResult & { zs: TallyZ[] }> {
  const nm = c.input.materials.mut.length;
  const len = tallyLength(nm);
  let cpu: Float64Array;
  cpu = cpuTallies(c.input, seedCpu);
  const g = await gpu.stats(
    prepareKernel({ ...c.input, seed: seedGpu }).input,
    threads,
  );
  const zs: TallyZ[] = [];
  let worst = { index: -1, cpu: 0, gpu: 0, sd: 0 };
  let maxAbsZ = 0;
  let chi2 = 0;
  for (let i = 0; i < len; i++) {
    const sd = g.sd[i] * Math.SQRT2;
    if (!(sd > 0)) {
      if (cpu[i] !== g.sum[i] && i !== 5) {
        // a tally the GPU run has constant (typically zero) must be so on the CPU
        zs.push({ index: i, z: Infinity });
        maxAbsZ = Infinity;
      }
      continue;
    }
    const z = (cpu[i] - g.sum[i]) / sd;
    zs.push({ index: i, z });
    chi2 += z * z;
    if (Math.abs(z) > maxAbsZ) {
      maxAbsZ = Math.abs(z);
      worst = { index: i, cpu: cpu[i], gpu: g.sum[i], sd };
    }
  }
  return { name: c.name, n: zs.length, maxAbsZ, chi2, worst, zs };
}

/** Tallies of the CPU kernel (what `run()` returns), by recording the `finish` argument. */
export function cpuTallies(input: KernelInput, seed: number): Float64Array {
  let t: Float64Array | undefined;
  const orig = prepareKernel({ ...input, seed });
  runPrepared({
    ...orig,
    finish: (x: Float64Array) => {
      t = x.slice();
      return orig.finish(x);
    },
  });
  return t!;
}

const SCALARS = [
  'tot',
  'norm',
  'sWW',
  'sWG',
  'sGG',
  'steps',
  'lrS',
  'lrS2',
  'nEnt',
  'tRi',
  'tRb',
  'tLam',
  'tRl',
  'tRp',
  '-',
  '-',
];

/** Name of tally `i` of a run with `nm` materials. */
export function tallyName(i: number, nm: number): string {
  if (i < 16) return SCALARS[i];
  const nb = 2 * nm + 1;
  const j = i - 16;
  const part = ['tMut', 'tAlb', 'tG'];
  if (j < 3 * nm) return `${part[Math.floor(j / nm)]}[${j % nm}]`;
  const k = j - 3 * nm;
  return `${['cvU', 'cvA', 'cvB'][Math.floor(k / nb)]}[${k % nb}]`;
}
