// Stage 3B flat top print: frozen predictions of every tile, before any photo exists.
// Rules: project/test-prints/s3b-flat-tops/PREREGISTRATION-2026-12-23.md. Plate: project/research/s3b-flat-tops/flat_make.py.
//
// Two sets of optics, each a separate arm:
//   estimate  the production estimate of the built-in set (as s3b_top_methods.sim.ts, the withdrawn print's arm)
//   card      the same start fitted by the app's calibration to the wall card of Dec 13 (committed readings of its four
//             accepted photos; wall readings only, no top reading). The card is fit data; no tile of this print is in it.
// Tops: adding-doubling of the stack as sliced, 2.0 mm of the recipe over 0.6 mm black over white paper. Next to it the
// 10 degree entry of the arm's own table (the app's flat preview) and its wall entry.
//   SIM_OUT=DIR THREEMF=FILE npx vitest run -c sims/vitest.sims.config.ts sims/s3b_flat_tops.sim.ts     (about 6 min)
// Needs a clean tree. Colour values are linear sRGB on the model scale and stay in the JSON.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  calibratedStart,
  resetOptimizerState,
} from '../src/lib/benchmark/arms';
import {
  fitObservations,
  mulberry32,
  readingsOf,
} from '../src/lib/benchmark/calibratedArm';
import { FROZEN_FILES_V2, loadFrozen } from '../src/lib/benchmark/frozen';
import type { TargetTable } from '../src/lib/benchmark/targets';
import { planCard } from '../src/lib/calibration/card';
import {
  cleanEstimate,
  readingSes,
  runCoverage,
} from '../src/lib/calibration/cardCoverageRun';
import { fitAndBake } from '../src/lib/calibration/fit';
import {
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
} from '../src/lib/calibration/measure';
import { median } from '../src/lib/calibration/stats';
import {
  D1_ACCURACY_GATE,
  K_CAPTURES,
  repeatability,
} from '../src/lib/calibration/tops/topsReadout';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { BUILTIN_SET, modelFromSet } from '../src/lib/filaments';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import { CALIBRATED_PHOTONS } from '../src/lib/lightmodel/bakeCore';
import type { Model } from '../src/lib/lightmodel/model';
import { BAKE_TARGET_DE00 } from '../src/lib/lightmodel/photonBudget';
import { BED_REFLECTANCE } from '../src/lib/lightmodel/v2/backing';
import { adPredict } from '../src/lib/lightmodel/v2/hybrid';
import { NO_BLACK } from '../src/lib/lightmodel/v2/materials';
import { cloneModelV2, v1ToV2 } from '../src/lib/lightmodel/v2/model';
import type {
  Backing,
  ModelV2,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import {
  defaultTable,
  predictedLin,
  setTable,
  type Table,
} from '../src/lib/optimizer';

const ROOT = resolve(__dirname, '../..');
const OUT = process.env.SIM_OUT ?? '/tmp/s3b-flat';
const LAYOUT = join(ROOT, 'project/research/s3b-flat-tops/layout.json');
const TARGETS = join(ROOT, 'project/research/s3b-flat-tops/flat_targets.json');
/** The accepted photos of the Dec 13 card (project/handoff-2026-12-21.md:54). */
const CARD_PHOTOS = [56, 57, 59, 60].map((n) => `APC_00${n}.dng`);
const LAYER = 0.2;
const K = 3,
  W = 4; // 0-based filaments
/** Thickness scale of the translucency arm: matches the over-black / over-white contrast of the Dec 3 wedge (design section 4). */
const TRANSLUCENT = 0.6;
const POWER_DRAWS = 20000;

type Pairs = [number, number][]; // 1-based slot, ratio
interface Tile {
  id: string;
  label: string;
  half: 'R' | 'S' | 'solo';
  recipe: Pairs;
}
const ref = (p: Pairs): RecipeRef => ({
  comps: p.map(([s]) => s - 1),
  ratios: p.map(([, r]) => r),
});
const de = (a: RGB, b: RGB) => deltaE00(linToLab(a), linToLab(b));
const sha = (b: Uint8Array | string) =>
  createHash('sha256').update(b).digest('hex');
const sh = (c: string) => execSync(c, { cwd: ROOT, encoding: 'utf8' }).trim();

const bed: Backing = { kind: 'lambert', r: BED_REFLECTANCE };
const engine = (m: Model): ModelV2 => ({
  ...v1ToV2(m),
  blackModel: 'physical',
  black: { ...NO_BLACK },
  deposit: 0,
});
function top(m: ModelV2, r: RecipeRef, depth: number, backing: Backing): RGB {
  const a = adPredict(m, r, {
    mode: 'top',
    theta: 0,
    psi: 0,
    depth,
    layer: LAYER,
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
      const p = top(out, one, thickness, under);
      for (let c = 0; c < 3; c++)
        if (p[c] < lin[c]) lo[c] = out.filaments[filament].alb[c];
        else hi[c] = out.filaments[filament].alb[c];
    }
  }
  return out;
}

it('flat top print: frozen predictions', async () => {
  const threemf = process.env.THREEMF;
  if (!threemf) throw new Error('THREEMF is required');
  const dirty = sh('git status --porcelain');
  if (dirty) throw new Error(`tree not clean:\n${dirty}`);
  mkdirSync(OUT, { recursive: true });
  const layout = JSON.parse(readFileSync(LAYOUT, 'utf8')) as {
    floor: number;
    thickness: number;
    top: number;
    tiles: Tile[];
  };
  const targets = JSON.parse(readFileSync(TARGETS, 'utf8')) as {
    label: string;
    R: Pairs;
    S: Pairs;
  }[];
  const under: Backing = {
    kind: 'solid',
    material: K,
    thickness: layout.floor,
    then: bed,
  };

  // ---- optics ----
  resetOptimizerState();
  const estimate = modelFromSet(BUILTIN_SET, {
    kernel: 'engine',
    mcTarget: BAKE_TARGET_DE00,
    seed: ESTIMATE_SEED,
  });
  const frozen = loadFrozen(ROOT, FROZEN_FILES_V2);
  const start = calibratedStart(BUILTIN_SET);
  const plan = planCard();
  const readings = readingsOf(
    JSON.parse(frozen.targetsJson) as TargetTable,
    CARD_PHOTOS,
  );
  const cov = (
    await runCoverage(
      await cleanEstimate(BUILTIN_SET),
      plan,
      new Set(readings.map((r) => r.index)),
      ['limited', 'accepted'],
      undefined,
      {
        relSe: readingSes(
          readings.map((r) => ({
            index: r.index,
            relSe: r.relSe,
            whiteBase: start.bases.whiteBase,
            blackBase: start.bases.blackBase,
          })),
        ),
      },
    )
  ).accepted!;
  expect(cov.calibrated.length).toBeGreaterThan(0);
  const fit = await fitAndBake(
    start.model,
    fitObservations(readings, plan, start.bases),
    defaultTable,
    {
      fit: start.fitOptions(cov.calibrated),
      photons: CALIBRATED_PHOTONS,
      workers: 0,
    },
  );
  resetOptimizerState();

  // ---- one arm ----
  const arm = (
    name: string,
    m1: Model,
    table: Table | null,
    bases: { white: RGB; black: RGB },
  ) => {
    const m = engine(m1);
    if (table) setTable(table);
    const entry = (p: Pairs, a: number) =>
      predictedLin(
        { slots: p.map(([s]) => s), ratios: p.map(([, r]) => r) },
        a,
      ) as RGB;
    const tiles = layout.tiles.map((t) => {
      const R =
        t.half === 'solo'
          ? t.recipe
          : targets.find((x) => x.label === t.label)!.R;
      // the real top this tile stands for: 1.0 mm over the cavity of a part whose body is R
      const real = (s: number) =>
        top(m, ref(t.recipe), 1.0 * s, {
          kind: 'cavity',
          gap: 6,
          farWall: { recipe: ref(R), depth: 0.6 },
          then: bed,
        });
      const tile = (s: number) =>
        top(m, ref(t.recipe), layout.thickness * s, under);
      return {
        id: t.id,
        label: t.label,
        half: t.half,
        top_ad: tile(1),
        top_app: entry(t.recipe, 0),
        wall_of_R: entry(R, 90),
        dE_tile_vs_real_top: de(tile(1), real(1)),
        dE_tile_vs_real_top_translucent: de(
          tile(TRANSLUCENT),
          real(TRANSLUCENT),
        ),
      };
    });
    resetOptimizerState();
    return {
      name,
      bases,
      optics: {
        mut: m.filaments.map((f) => f.mut),
        alb: m.filaments.map((f) => f.alb),
      },
      model_sha256: sha(JSON.stringify(m)),
      white_strip_ad: top(m, { comps: [W], ratios: [1] }, layout.top, bed),
      black_line_ad: top(m, { comps: [K], ratios: [1] }, layout.top, bed),
      tiles,
    };
  };
  const arms = {
    estimate: arm('estimate', estimate, null, {
      white: DEFAULT_WHITE_BASE,
      black: DEFAULT_BLACK_BASE,
    }),
    card: arm('card', fit.fit.model, fit.table, {
      white: start.bases.whiteBase!,
      black: start.bases.blackBase!,
    }),
  };

  // ---- the albedo solve gives back a known truth ----
  const base = engine(fit.fit.model);
  const truth = cloneModelV2(base);
  for (const f of [0, 1, 2])
    truth.filaments[f].alb = truth.filaments[f].alb.map((a) => a * 0.97) as RGB;
  const back = solveTopAlbedo(
    base,
    [0, 1, 2].map((f) => ({
      filament: f,
      lin: top(truth, { comps: [f], ratios: [1] }, layout.thickness, under),
    })),
    layout.thickness,
    under,
  );
  const recovered = Math.max(
    ...layout.tiles.map((t) =>
      de(
        top(back, ref(t.recipe), layout.thickness, under),
        top(truth, ref(t.recipe), layout.thickness, under),
      ),
    ),
  );
  expect(recovered).toBeLessThan(0.05);

  // ---- can the print decide? frozen numbers only ----
  const n = targets.length;
  const rep = repeatability(K_CAPTURES, n);
  const chi3 = rep.noiseFloor / rep.sigmaK;
  const rnd = mulberry32(20261223);
  const gauss = () =>
    Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const separation = (a: (typeof arms)['estimate']) =>
    a.tiles.filter((t) => t.half === 'R').map((t) => de(t.top_ad, t.top_app));
  const power = Object.fromEntries(
    Object.entries(arms).map(([name, a]) => {
      const R = a.tiles.filter((t) => t.half === 'R');
      const byError = [0, 2, 3, 4, 6].map((median_model_error) => {
        const sd = Math.hypot(median_model_error / chi3, rep.sigmaK);
        let ad = 0,
          wrong = 0;
        for (let i = 0; i < POWER_DRAWS; i++) {
          const run = (truthKey: 'top_ad' | 'top_app') => {
            const eA: number[] = [],
              eT: number[] = [];
            for (const t of R) {
              const L = linToLab(t[truthKey]).map(
                (v) => v + sd * gauss(),
              ) as RGB;
              eA.push(deltaE00(linToLab(t.top_ad), L));
              eT.push(deltaE00(linToLab(t.top_app), L));
            }
            return median(eT) - median(eA) >= rep.pooledMDE;
          };
          if (run('top_ad')) ad++;
          if (run('top_app')) wrong++;
        }
        return {
          median_model_error,
          adopts_AD_when_true: ad / POWER_DRAWS,
          adopts_AD_when_the_10_degree_entry_is_true: wrong / POWER_DRAWS,
        };
      });
      return [name, byError];
    }),
  );
  const stop = Object.fromEntries(
    Object.entries(arms).map(([name, a]) => {
      const s = median(separation(a));
      return [
        name,
        {
          median_separation: s,
          pooled_MDE: rep.pooledMDE,
          D3_scored: s >= rep.pooledMDE,
        },
      ];
    }),
  );
  const out = {
    format: 's3b-flat-tops-predictions-1',
    frozen: '2026-12-23',
    note: 'Frozen before any photo of the flat top print exists. Linear sRGB on the model scale.',
    provenance: { commit: sh('git rev-parse HEAD'), tree_clean: true },
    hashes: {
      sim: sha(readFileSync(new URL(import.meta.url).pathname)),
      layout: sha(readFileSync(LAYOUT)),
      targets: sha(readFileSync(TARGETS)),
      threemf: sha(readFileSync(threemf)),
      card_readings: frozen.targetsSha256,
    },
    stack: `${layout.thickness} mm of the recipe, ${layout.floor} mm black, white paper (Lambert ${BED_REFLECTANCE}); white strips ${layout.top} mm on the paper`,
    card_fit: {
      photos: CARD_PHOTOS,
      free: cov.calibrated,
      bake_photons: CALIBRATED_PHOTONS,
      seed: ESTIMATE_SEED,
    },
    solve_check_max_dE: recovered,
    repeatability: { ...rep, n, captures: K_CAPTURES, gate: D1_ACCURACY_GATE },
    stop_rule: stop,
    power,
    arms,
  };
  writeFileSync(
    join(OUT, 'predictions.json'),
    `${JSON.stringify(out, null, 1)}\n`,
  );
  const q = (x: number[]) =>
    [median(x), Math.max(...x)].map((v) => +v.toFixed(2));
  console.log(
    JSON.stringify(
      {
        rep,
        stop,
        power,
        recovered,
        bases: Object.fromEntries(
          Object.entries(arms).map(([k, a]) => [k, a.bases]),
        ),
        realTop: Object.fromEntries(
          Object.entries(arms).map(([k, a]) => [
            k,
            {
              tile: q(a.tiles.map((t) => t.dE_tile_vs_real_top)),
              translucent: q(
                a.tiles.map((t) => t.dE_tile_vs_real_top_translucent),
              ),
              flagged: a.tiles
                .filter((t) => t.dE_tile_vs_real_top_translucent > rep.sigmaK)
                .map(
                  (t) =>
                    `${t.id} ${t.label} ${t.half} ${t.dE_tile_vs_real_top_translucent.toFixed(2)}`,
                ),
            },
          ]),
        ),
        armsDiffer: q(
          arms.card.tiles.map((t, i) =>
            de(t.top_ad, arms.estimate.tiles[i].top_ad),
          ),
        ),
      },
      null,
      1,
    ),
  );
}, 3_600_000);
