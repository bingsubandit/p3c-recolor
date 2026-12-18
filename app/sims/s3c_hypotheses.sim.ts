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
// run is for the code only, and no colour value is read from it. The index n of the surface is INDEX_N (default the PLA
// value, which is a SENSITIVITY row for PETG: no citable PETG index has been found, see project/decisions.md).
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
  effectiveDiffuser,
  lateralSubset,
} from '../src/lib/lightmodel/v2/viewFactor';
import {
  DEFAULT_ATTENUATION_MM,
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
const INDEX_N = Number(process.env.INDEX_N ?? PLA_INDEX);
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

/** One cell of the 2 x 2 design: init, surface on or off, the diffuser pair and curve of a backlit part. */
function design(f: SetFilament, mm: number, init: 'A' | 'B', surface: boolean) {
  const model = modelOf(f, init);
  const t = { kind: f.transparency!.kind };
  const ap = effectiveDiffuser(R_PROBE, { window: WINDOW_MM, gap: MASK_MM });
  const pair = predictPart(model, t, {
    photons: PHOTONS,
    seed: SEEDS[0],
    slot: 1,
    thicknessMm: mm,
    background: 'backlit',
    diffuser: { r: ap.r, specular: ap.specular },
    ...(surface ? { surface: { n: INDEX_N } } : {}),
  }).diffuser!;
  const curve = RD_CURVE.map((rd) => {
    const e = effectiveDiffuser(rd, { window: WINDOW_MM, gap: MASK_MM });
    return {
      rd,
      rEff: e.r,
      T: pair.ts.map((ts, c) => ts / (1 - e.r * pair.rs[c])),
    };
  });
  return {
    init,
    surface,
    mm,
    n: surface ? INDEX_N : null,
    riLegacy: model.ri,
    // robustness subset, reported as a row of its own
    lateral: lateralSubset(mm, INDEX_N, WINDOW_MM),
    viewFactor: { f: ap.f, specular: ap.specular },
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
      (['A', 'B'] as const).flatMap((init) =>
        [false, true].map((surface) => design(base, mm, init, surface)),
      ),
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
        index: { n: INDEX_N, isPla: INDEX_N === PLA_INDEX },
        window: { mm: WINDOW_MM, mask: MASK_MM, rProbe: R_PROBE },
        scales: SCALES,
        results,
      },
      null,
      1,
    ),
  );
}, 21_600_000);
