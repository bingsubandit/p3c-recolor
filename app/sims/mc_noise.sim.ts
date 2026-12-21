// MC noise on the calibrated route (project/rehearsals/mc-noise-2026-12-21.md, pre-declared before the change).
// Synthetic only: hex/TD sets of s1_fixtures.ts, the model inverted once from the set (a stand-in for a calibrated
// model, fixed across seeds); no measurement is read. Variants: FIXTURE, SEEDS (default 8 seeds), REF_PHOTONS.
// Arms, all on the 90-degree column of the same recipes:
//   before  : the v1 kernel at 3700 photons (buildSetTable's route before the change)
//   engine  : the engine planned to BAKE_TARGET_DE00 (after (a); the fit path's column)
//   refined : engine, then the recipes in contention (inContention, Holm step-down) of each target re-baked at
//             MC_TARGET_DE00 (seed 7 plus the run seed: the app's refine has one fixed seed, so a seed-free sd would read 0) to a fixpoint, then the pick again (after (a) + (b))
// Reference: the engine at REF_PHOTONS, seed 1001. Writes SIM_OUT/mc_noise_<fixture>.json and prints the summary.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { deltaE00, linToLab, type Lab, type RGB } from '../src/lib/color';
import { inContention } from '../src/lib/calibration/nearCandidates';
import { modelFromSet } from '../src/lib/filaments';
import {
  bakeSnapshot,
  bakeSnapshotRecipes,
  type RecipeSpec,
} from '../src/lib/lightmodel/bakeCore';
import { planRecipes } from '../src/lib/lightmodel/model';
import {
  BAKE_TARGET_DE00,
  MC_TARGET_DE00,
} from '../src/lib/lightmodel/photonBudget';
import { fixture, FIXTURE_SEED, type FixtureId } from './s1_fixtures';

const FIX = (process.env.FIXTURE ?? 'cmykw') as FixtureId;
const OUT = process.env.SIM_OUT ?? '/tmp/mc_noise';
const SEEDS = (process.env.SEEDS ?? '11,12,13,14,15,16,17,18')
  .split(',')
  .map(Number);
const REF_PHOTONS = Number(process.env.REF_PHOTONS ?? 100000);
const N_TARGETS = Number(process.env.N_TARGETS ?? 30);
const N_SPECS = Number(process.env.N_SPECS ?? 300);
const V1_PHOTONS = 3700;
const REFINE_SEED = 7;
const PENALTY = 1.0; // optimizer's DEFAULT_PARAMS.simplicityPenalty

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
const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : NaN;
};
const q = (v: number[], p: number) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN;
};
const lab = (l: number[]): Lab => linToLab(l as RGB);

it(`mc noise ${FIX}`, () => {
  const fx = fixture(FIX);
  const set = fx.set;
  const model = modelFromSet(set, { kernel: 'engine', seed: 1 });
  const snap = bakeSnapshot(model);
  // 30 held-out targets + candidates: every solo and N_SPECS drawn non-solo recipes (own sampler, seeded)
  const plan = planRecipes(set.filaments.length, 3).specs;
  const solos = plan.filter((s) => s.comps.length === 1);
  const pool = plan.filter((s) => s.comps.length > 1);
  const r = rng(FIXTURE_SEED + 77);
  const drawn: RecipeSpec[] = [];
  for (let k = 0; k < N_TARGETS + N_SPECS && pool.length; k++)
    drawn.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  const targetSpecs = drawn.slice(0, N_TARGETS);
  const specs = [...solos, ...drawn.slice(N_TARGETS)];
  const all = [...targetSpecs, ...specs];
  const bake = (
    sp: RecipeSpec[],
    o: { v1?: boolean; mcTarget?: number; photons?: number; seed: number },
  ) => {
    const t0 = performance.now();
    const out = bakeSnapshotRecipes(snap, sp, {
      photons: o.v1 ? V1_PHOTONS : 4000,
      angles: [90],
      seed: o.seed,
      ...(o.v1
        ? {}
        : {
            engine90:
              o.photons !== undefined
                ? { photons: o.photons }
                : { mcTarget: o.mcTarget },
          }),
    }).map((x) => x.lin![0] as number[]);
    return { lin: out, ms: performance.now() - t0 };
  };

  const ref = bake(all, { photons: REF_PHOTONS, seed: 1001 }).lin;
  const refOf = new Map(all.map((s, i) => [key(s), ref[i]]));
  const targets = targetSpecs.map((s) => lab(refOf.get(key(s))!));
  const n = (s: RecipeSpec) => s.comps.length;

  const perSeed = SEEDS.map((seed) => {
    const before = bake(specs, { v1: true, seed });
    const engine = bake(specs, { mcTarget: BAKE_TARGET_DE00, seed });
    return { seed, before, engine };
  });
  const pick = (vals: number[][], t: Lab): number => {
    let b = 0;
    let bc = Infinity;
    vals.forEach((v, i) => {
      const c = deltaE00(t, lab(v)) + PENALTY * (n(specs[i]) - 1);
      if (c < bc) {
        bc = c;
        b = i;
      }
    });
    return b;
  };

  // refined arm: per seed and target, to a fixpoint
  const counts: number[] = [];
  let refineMs = 0;
  let refinedEntries = 0;
  const refinedVals = perSeed.map(({ engine }, s) => {
    const vals = engine.lin.map((v) => [...v]);
    const done = new Set<number>();
    for (;;) {
      const todo = new Set<number>();
      targets.forEach((t) => {
        const ranked = vals
          .map((v, i) => ({
            i,
            key: String(i),
            cost: deltaE00(t, lab(v)) + PENALTY * (n(specs[i]) - 1),
          }))
          .sort((a, b) => a.cost - b.cost);
        const keep = inContention(ranked, (k) =>
          done.has(+k) ? MC_TARGET_DE00 : BAKE_TARGET_DE00,
        );
        if (!done.size) counts.push(keep.length);
        keep.forEach((k) => !done.has(+k) && todo.add(+k));
      });
      if (!todo.size) break;
      const idx = [...todo];
      const b = bake(
        idx.map((i) => specs[i]),
        { mcTarget: MC_TARGET_DE00, seed: REFINE_SEED + SEEDS[s] },
      );
      refineMs += b.ms;
      idx.forEach((i, k) => {
        vals[i] = b.lin[k];
        done.add(i);
      });
    }
    refinedEntries += done.size;
    return { vals, done };
  });

  const sdOf = (arm: (s: number) => number[][]) => {
    const per = specs.map((_, i) => {
      const labs = perSeed.map((_p, s) => lab(arm(s)[i]));
      const mean = [0, 1, 2].map(
        (c) => labs.reduce((a, l) => a + l[c], 0) / labs.length,
      ) as Lab;
      const ss = labs.reduce((a, l) => a + deltaE00(mean, l) ** 2, 0);
      return Math.sqrt(ss / (labs.length - 1));
    });
    return per;
  };
  const sd = {
    before: sdOf((s) => perSeed[s].before.lin),
    engine: sdOf((s) => perSeed[s].engine.lin),
    refined: sdOf((s) => refinedVals[s].vals),
  };
  // sd over entries that the refine actually re-baked (in any seed)
  const everRefined = specs
    .map((_, i) => i)
    .filter((i) => refinedVals.some((r) => r.done.has(i)));

  const arms = {
    before: (s: number) => perSeed[s].before.lin,
    engine: (s: number) => perSeed[s].engine.lin,
    refined: (s: number) => refinedVals[s].vals,
  } as const;
  const result: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(arms)) {
    const picks = perSeed.map((_p, s) => targets.map((t) => pick(f(s), t)));
    let agree = 0;
    let pairs = 0;
    const curse: number[] = [];
    targets.forEach((_t, ti) => {
      for (let a = 0; a < SEEDS.length; a++) {
        for (let b = a + 1; b < SEEDS.length; b++) {
          pairs++;
          if (picks[a][ti] === picks[b][ti]) agree++;
        }
        const p = picks[a][ti];
        curse.push(deltaE00(lab(f(a)[p]), lab(refOf.get(key(specs[p]))!)));
      }
    });
    result[name] = {
      sdMedian: median(sd[name as keyof typeof sd]),
      sdP90: q(sd[name as keyof typeof sd], 0.9),
      pickAgreement: agree / pairs,
      curseMedian: median(curse),
      curseP90: q(curse, 0.9),
    };
  }
  const summary = {
    fixture: FIX,
    seeds: SEEDS,
    nSpecs: specs.length,
    nTargets: targets.length,
    refPhotons: REF_PHOTONS,
    arms: result,
    refinedSdMedianOnRefinedEntries: median(
      everRefined.map((i) => sd.refined[i]),
    ),
    nearCandidatesPerTarget: {
      median: median(counts),
      p90: q(counts, 0.9),
      max: Math.max(...counts),
    },
    refinedEntriesPerSeedMean: refinedEntries / SEEDS.length,
    cpuMsPerRecipe: {
      before: median(perSeed.map((p) => p.before.ms / specs.length)),
      engine: median(perSeed.map((p) => p.engine.ms / specs.length)),
      refinePerRefinedRecipe: refineMs / Math.max(1, refinedEntries),
    },
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, `mc_noise_${FIX}.json`),
    JSON.stringify(summary, null, 1),
  );
  console.log(JSON.stringify(summary, null, 1));
}, 21_000_000);

function key(s: RecipeSpec): string {
  return `${s.comps.join(',')}|${s.ratios.join(',')}`;
}
