// Stage 3C, competing predictions H_A and H_B on ONE index ratio (gap G1), recomputed for the owner's PETGs from the
// published inputs of project/test-prints/s3c-job1/filament-provenance.json. Written, NOT a scoring and NOT a
// pre-registration: nothing here is frozen, and no print or photo is read.
//   H_A: the filament starts from `transparentOptics` fed with the published hex (ModelFromSetOptions.transparentInit 'A').
//   H_B: the mix path, `muPrior` plus the albedo inversion ('B', the production default).
// Both predict the part through `predictPart` on the model (one-filament observation), so they share the kernel, the
// geometry and the index ratio: the generic derived ratio of PLA (genericShared().ri). ASSUMPTION to state at
// pre-registration: that ratio is used for PETG too (per-material index is not modelled; docs/transparency-model.md).
// Missing TD (no published TD): the set then uses DEFAULT_TD. For a filament without a TD the script also gives a
// sensitivity band over the absorption scale (A: the attenuation length is divided by the scale; B: TD is multiplied).
// Fixed photons and paired seeds (the same seeds for A and B); the Monte Carlo sd is reported over the seeds.
//
// 2 x 2 design (stage 3C G3 and G7, Dec 18): init A or B, each with and without the refracting surface (Fresnel
// boundaries and the air gap, KernelInput.surface). Every output is T(r_d) of a backlit part behind a reflecting diffuser,
// given as the pair (T_s, R_s) per channel with its Monte Carlo variances, plus the curve T = T_s / (1 - r_eff R_s)
// over r_d, where r_eff = r_d F and F is the point-to-window view factor of the 12 mm window on the 1.2 mm mask
// (Howell B-3, viewFactor.ts) and the specular share is the same factor at twice the gap (image method). The robustness
// subset (2 t tan(theta_c) < half the window) is marked per thickness. Nothing is scored, nothing is frozen; a smoke
// run is for the code only, and no colour value is read from it. The index n of the surface is UNKNOWN for PETG (no citable value,
// project/decisions.md): every surface cell is given over a grid of n in [PLA_INDEX, 1.57] (the upper end a bound, not an
// estimate). The first arrival T_s also carries the arrival-side window factor Phi (see `design`).
// Run: OUT=<dir> [PHOTONS=4000] [SEEDS=11,12,13,14,15] [THICKNESS=1,2,3,4,6] \
//   npx vitest run -c sims/vitest.sims.config.ts sims/s3c_hypotheses.sim.ts
import { it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import {
  DEFAULT_TD,
  modelFromSet,
  type SetFilament,
} from '../src/lib/filaments';
import { PLA_INDEX } from '../src/lib/genericOptics';
import { engineModel } from '../src/lib/lightmodel/engine';
import {
  adExitDistribution,
  adReturnExitDistribution,
} from '../src/lib/lightmodel/v2/ad';
import { PETG_INDEX_BOUND } from '../src/lib/lightmodel/v2/indexEstimator';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import {
  arrivalWindowFactor,
  backlitT,
  returnWindowFactor,
  effectiveDiffuser,
  lateralSubset,
} from '../src/lib/lightmodel/v2/viewFactor';
import {
  DEFAULT_ATTENUATION_MM,
  partObservation,
  predictPart,
  type PartBackground,
} from '../src/lib/lightmodel/v2/transparent';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';

interface Entry {
  owner: string;
  kind: 'clear' | 'tinted';
  material: string;
  published: { hex: string; td: number | null } | null;
  td: { value: number | null };
}
const PROV = '../project/test-prints/s3c-job1/filament-provenance.json';
const PHOTONS = Number(process.env.PHOTONS ?? 4000);
const SEEDS = (process.env.SEEDS ?? '11,12,13,14,15').split(',').map(Number);
const MM = (process.env.THICKNESS ?? '1,2,3,4,6').split(',').map(Number);
const SCALES = [0.25, 0.5, 1, 2, 4];
// The index of PETG is UNKNOWN within the band [PLA_INDEX, PETG_INDEX_BOUND]; the upper end is the highest value found
// in any source (an uncited list row), used here only as a bound. Every surface cell is reported over a grid of n across
// the band (N_GRID points, ends included), as the curve is over r_d. INDEX_BAND="lo,hi" and N_GRID override.
const BAND = (process.env.INDEX_BAND ?? `${PLA_INDEX},${PETG_INDEX_BOUND}`)
  .split(',')
  .map(Number);
const N_GRID = Number(process.env.N_GRID ?? 5);
const INDEX_GRID = Array.from(
  { length: N_GRID },
  (_, i) => BAND[0] + ((BAND[1] - BAND[0]) * i) / Math.max(1, N_GRID - 1),
);
const WINDOW_MM = 12;
const MASK_MM = 1.2;
const R_PROBE = 0.5;
const RD_CURVE = [0, 0.25, 0.5, 0.75, 1];
const BGS: PartBackground[] = ['white', 'black', 'backlit'];

const mean = (v: number[]) => v.reduce((a, x) => a + x, 0) / v.length;
const sd = (v: number[]) => {
  const m = mean(v);
  return Math.sqrt(
    v.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, v.length - 1),
  );
};
const lum = (v: RGB) => (v[0] + v[1] + v[2]) / 3;

const models = new Map<string, ModelV2>();
function modelOf(f: SetFilament, init: 'A' | 'B'): ModelV2 {
  // seed 7 and the default budget: the production estimate of the set
  const k = JSON.stringify([f, init]);
  if (!models.has(k))
    models.set(
      k,
      engineModel(
        modelFromSet(
          { id: 'h', name: 'h', filaments: [f] },
          { transparentInit: init },
        ),
      ),
    );
  return models.get(k)!;
}

function row(f: SetFilament, mm: number, bg: PartBackground) {
  const mA = modelOf(f, 'A');
  const mB = modelOf(f, 'B');
  const t = { kind: f.transparency!.kind };
  const A: RGB[] = [];
  const B: RGB[] = [];
  const sdA: number[] = [];
  const sdB: number[] = [];
  for (const seed of SEEDS) {
    const o = {
      photons: PHOTONS,
      seed,
      slot: 1,
      thicknessMm: mm,
      background: bg,
    };
    const a = predictPart(mA, t, o);
    const b = predictPart(mB, t, o);
    A.push(a.value);
    B.push(b.value);
    sdA.push(Math.sqrt(mean([...a.variance!])));
    sdB.push(Math.sqrt(mean([...b.variance!])));
  }
  const dE = A.map((a, i) => deltaE00(linToLab(a), linToLab(B[i])));
  return {
    mm,
    background: bg,
    ri: mA.ri,
    A: { lum: mean(A.map(lum)), seedSd: sd(A.map(lum)), mcSd: mean(sdA) },
    B: { lum: mean(B.map(lum)), seedSd: sd(B.map(lum)), mcSd: mean(sdB) },
    dLum_AminusB: mean(A.map(lum)) - mean(B.map(lum)),
    dE00_AB: { mean: mean(dE), sd: sd(dE) },
  };
}

/**
 * One cell of the 2 x 2 design at an index n (null: no surface): init, the diffuser pair and curve of a backlit part.
 * Arrival-side window factor (Dec 18): the first arrival T_s is multiplied by Phi, the flux-weighted share of the
 * exit directions that reach the 12 mm window through the 1.2 mm mask (viewFactor.ts `arrivalWindowFactor`, the exit
 * distribution of the adding-doubling oracle for the same kernel input, per channel). `curve[].T` carries Phi;
 * `curve[].TnoReach` is the earlier curve (Phi = 1), kept so the effect of the factor is visible. Return leg (Dec 18):
 * R_s is limited by the same aperture, Phi_R from `adReturnExitDistribution`; `curve[].TnoReturn` has Phi_R = 1.
 */
function design(
  f: SetFilament,
  mm: number,
  init: 'A' | 'B',
  surfaceN: number | null,
) {
  const model = modelOf(f, init);
  const t = { kind: f.transparency!.kind };
  const ap = effectiveDiffuser(R_PROBE, { window: WINDOW_MM, gap: MASK_MM });
  const surface = surfaceN === null ? undefined : { n: surfaceN };
  const pair = predictPart(model, t, {
    photons: PHOTONS,
    seed: SEEDS[0],
    slot: 1,
    thicknessMm: mm,
    background: 'backlit',
    diffuser: { r: ap.r, specular: ap.specular },
    ...(surface ? { surface } : {}),
  }).diffuser!;
  // the exit distribution of the same input, per channel (deterministic, no photons)
  const ob = partObservation(
    model,
    1,
    mm,
    'backlit',
    undefined,
    undefined,
    surface,
    { r: 0 },
  );
  const builts = [0, 1, 2].map((c) => {
    const built = buildKernelInput(ob.model, ob.recipe, ob.geom, c, 1, 1).input;
    return surface ? { ...built, surface } : built;
  });
  const win = { window: WINDOW_MM, gap: MASK_MM };
  const reach = builts.map((b) =>
    arrivalWindowFactor(adExitDistribution(b), win),
  );
  // return leg (Dec 18): the same aperture limits R_s; the specular share of the return is already windowed
  const reachReturn = builts.map((b) =>
    returnWindowFactor(
      adReturnExitDistribution({
        ...b,
        geometry: {
          ...b.geometry,
          backing: { kind: 'diffuser', r: 0, specular: ap.specular },
        },
      }),
      win,
    ),
  );
  const curve = RD_CURVE.map((rd) => {
    const e = effectiveDiffuser(rd, { window: WINDOW_MM, gap: MASK_MM });
    return {
      rd,
      rEff: e.r,
      T: pair.ts.map((ts, c) =>
        backlitT(ts, pair.rs[c], rd, e.f, reach[c], reachReturn[c]),
      ),
      TnoReach: pair.ts.map((ts, c) => backlitT(ts, pair.rs[c], rd, e.f)),
      TnoReturn: pair.ts.map((ts, c) =>
        backlitT(ts, pair.rs[c], rd, e.f, reach[c]),
      ),
    };
  });
  return {
    init,
    surface: surfaceN !== null,
    mm,
    n: surfaceN,
    riLegacy: model.ri,
    // robustness subset, reported as a row of its own
    lateral: lateralSubset(mm, surfaceN ?? PLA_INDEX, WINDOW_MM),
    viewFactor: { f: ap.f, specular: ap.specular },
    arrivalWindowFactor: reach,
    returnWindowFactor: reachReturn,
    pair,
    curve,
  };
}

it('s3c hypotheses H_A and H_B on one index ratio', () => {
  const out = process.env.OUT ?? '/tmp/s3c_hypotheses';
  mkdirSync(out, { recursive: true });
  const prov = JSON.parse(readFileSync(PROV, 'utf8')) as { filaments: Entry[] };
  const results: unknown[] = [];
  for (const e of prov.filaments) {
    if (!e.published?.hex) {
      results.push({ owner: e.owner, skipped: 'no published hex' });
      continue;
    }
    const attenuationMm =
      e.kind === 'tinted' ? DEFAULT_ATTENUATION_MM : undefined;
    const base: SetFilament = {
      slot: 1,
      name: e.owner,
      hex: e.published.hex,
      ...(e.td.value != null ? { td: e.td.value } : {}),
      material: e.material,
      transparency: { kind: e.kind, attenuationMm },
    };
    const main = MM.flatMap((mm) => BGS.map((bg) => row(base, mm, bg)));
    const twoByTwo = MM.flatMap((mm) =>
      (['A', 'B'] as const).flatMap((init) => [
        design(base, mm, init, null),
        ...INDEX_GRID.map((n) => design(base, mm, init, n)),
      ]),
    );
    // sensitivity band over the absorption scale, only when the TD is missing (the stand-in is then a guess)
    const band =
      e.td.value == null
        ? SCALES.map((scale) => {
            const f: SetFilament = {
              ...base,
              td: (base.td ?? DEFAULT_TD) * scale,
              transparency: {
                kind: e.kind,
                attenuationMm:
                  attenuationMm === undefined
                    ? undefined
                    : attenuationMm / scale,
              },
            };
            return {
              scale,
              rows: MM.flatMap((mm) => BGS.map((bg) => row(f, mm, bg))),
            };
          })
        : [];
    results.push({
      owner: e.owner,
      kind: e.kind,
      tdMissing: e.td.value == null,
      main,
      twoByTwo,
      absorptionScaleBand: band,
    });
  }
  writeFileSync(
    join(out, 's3c_hypotheses.json'),
    JSON.stringify(
      {
        photons: PHOTONS,
        seeds: SEEDS,
        thicknessMm: MM,
        index: {
          band: BAND,
          grid: INDEX_GRID,
          upperIsBoundNotEstimate: true,
        },
        window: { mm: WINDOW_MM, mask: MASK_MM, rProbe: R_PROBE },
        scales: SCALES,
        results,
      },
      null,
      1,
    ),
  );
}, 21_600_000);
