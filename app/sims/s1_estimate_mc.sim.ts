// S1 measurement: Monte Carlo sd and inversion bias of the estimate route on v1 and on the engine, and the kernel
// discrepancy at converged photons. Pre-declaration: project/research/s1-estimate-mc-prereg-2026-12-16.md.
// Variant: FIXTURE (see s1_fixtures.ts) and KERNEL (v1 | engine). Writes SIM_OUT/s1_<fixture>_<kernel>.json (raw
// entries, albedos and times per configuration and seed); sims/s1_analyze.mjs merges the variants into the tables.
// Synthetic only: no measurement is read.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { modelFromSet } from '../src/lib/filaments';
import {
  bakeSnapshot,
  bakeSnapshotRecipes,
} from '../src/lib/lightmodel/bakeCore';
import type { Model } from '../src/lib/lightmodel/model';
import { BAKE_TARGET_DE00 } from '../src/lib/lightmodel/photonBudget';
import { fixture, FIXTURES, type FixtureId } from './s1_fixtures';

const FIX = (process.env.FIXTURE ?? 'cmykw') as FixtureId;
const KERNEL = (process.env.KERNEL ?? 'engine') as 'v1' | 'engine';
const OUT = process.env.SIM_OUT ?? '/tmp/s1';
const GRID = (process.env.GRID ?? '2000,3000,4000,6000').split(',').map(Number);
const TEST_SEEDS = (process.env.SEEDS ?? '1,2,3,4,5,6,7,8')
  .split(',')
  .map(Number);
const REF_SEEDS = [1001, 1002, 1003];
const REF_PHOTONS = Number(process.env.REF_PHOTONS ?? 200000);

interface Run {
  seed: number;
  /** linear RGB of the entries, in the order of `specs` */
  entries: number[][];
  alb: number[][];
  ms: number;
}

/** one pipeline run: inversion on the kernel, then the 90-degree entries on the same kernel */
function pipeline(
  fix: ReturnType<typeof fixture>,
  kernel: 'v1' | 'engine',
  photons: number | 'planned',
  seed: number,
): { run: Run; model: Model } {
  const t0 = performance.now();
  const fixedN = photons === 'planned' ? undefined : photons;
  const model = modelFromSet(fix.set, {
    kernel,
    seed,
    ...(fixedN !== undefined ? { photons: fixedN } : {}),
  });
  const recipes = bakeSnapshotRecipes(bakeSnapshot(model), fix.specs, {
    photons: fixedN ?? 4000,
    angles: [90],
    seed,
    ...(kernel === 'engine'
      ? {
          engine90:
            fixedN !== undefined
              ? { photons: fixedN }
              : { mcTarget: BAKE_TARGET_DE00 },
        }
      : {}),
  });
  return {
    run: {
      seed,
      entries: recipes.map((r) => r.lin![0]),
      alb: model.filaments.map((f) => [...f.alb]),
      ms: performance.now() - t0,
    },
    model,
  };
}

/** the solo walls at fixed albedos, converged (REF_PHOTONS, seed 1001), on the kernel */
function soloAt(model: Model, kernel: 'v1' | 'engine', alb: number[][]) {
  const m: Model = {
    ...model,
    filaments: model.filaments.map((f, i) => ({
      mut: f.mut,
      alb: alb[i] as [number, number, number],
    })),
  };
  const specs = model.filaments.map((_, i) => ({ comps: [i], ratios: [1] }));
  return bakeSnapshotRecipes(bakeSnapshot(m), specs, {
    photons: REF_PHOTONS,
    angles: [90],
    seed: REF_SEEDS[0],
    ...(kernel === 'engine' ? { engine90: { photons: REF_PHOTONS } } : {}),
  }).map((r) => r.lin![0]);
}

const mean = (xs: number[][]) =>
  xs[0].map((_, j) => xs.reduce((s, x) => s + x[j], 0) / xs.length);

it(`s1 ${FIX} ${KERNEL}`, () => {
  if (!FIXTURES.includes(FIX)) throw new Error(`unknown fixture ${FIX}`);
  const fix = fixture(FIX);
  const out: Record<string, unknown> = {
    fixture: FIX,
    kernel: KERNEL,
    filaments: fix.set.filaments.map((f) => ({
      name: f.name,
      hex: f.hex,
      td: f.td ?? null,
    })),
    specs: fix.specs,
    refPhotons: REF_PHOTONS,
    configs: {} as Record<string, Run[]>,
    solo: {} as Record<string, unknown>,
  };
  const configs = out.configs as Record<string, Run[]>;
  const solo = out.solo as Record<string, unknown>;
  let refModel: Model | null = null;
  const refRuns: Run[] = [];
  for (const s of REF_SEEDS) {
    const r = pipeline(fix, KERNEL, REF_PHOTONS, s);
    refModel ??= r.model;
    refRuns.push(r.run);
    console.log(`ref seed ${s}: ${Math.round(r.run.ms / 1000)} s`);
  }
  configs.ref = refRuns;
  const refAlb = mean(refRuns.map((r) => r.alb.flat())).reduce<number[][]>(
    (acc, v, k) => {
      const i = Math.floor(k / 3);
      (acc[i] ??= []).push(v);
      return acc;
    },
    [],
  );
  solo.refAlbedo = refAlb;
  solo.refSolo = soloAt(refModel!, KERNEL, refAlb);
  const cfgs: (number | 'planned')[] =
    KERNEL === 'engine' ? [...GRID, 'planned'] : GRID;
  for (const n of cfgs) {
    const runs: Run[] = [];
    let model: Model | null = null;
    for (const s of TEST_SEEDS) {
      const r = pipeline(fix, KERNEL, n, s);
      model ??= r.model;
      runs.push(r.run);
    }
    configs[`N${n}`] = runs;
    const alb = mean(runs.map((r) => r.alb.flat())).reduce<number[][]>(
      (acc, v, k) => {
        const i = Math.floor(k / 3);
        (acc[i] ??= []).push(v);
        return acc;
      },
      [],
    );
    solo[`N${n}`] = { albedo: alb, solo: soloAt(refModel!, KERNEL, alb) };
    console.log(
      `${FIX} ${KERNEL} N=${n}: ${Math.round(runs.reduce((s, r) => s + r.ms, 0) / 1000)} s`,
    );
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `s1_${FIX}_${KERNEL}.json`), JSON.stringify(out));
}, 21_600_000);
