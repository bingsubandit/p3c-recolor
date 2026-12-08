// Joint photometric fit against the sequential pipeline on synthetic photos with KNOWN optics (sims/jointFitLib.ts).
// PRE-REGISTERED before any run (Dec 7 2026), see "Pre-registration" below. Env: FAMILY=design|validation, S0 (first
// seed), N (scenes), PIPES (default joint,sequential), PHOTONS (4000), FRAMES (3), WORKERS (4), HELD (recipes, 20),
// TRUTH_PHOTONS (20000), SIM_OUT. Output: $SIM_OUT/joint_fit_<FAMILY>_<S0>.json; score with `node sims/joint_fit_accept.mjs DIR`.
//
// Pre-registration.
//  - Design comparison: FAMILY=design, seeds 101..108 (the design family's constants were tuned on seeds 1..16; the
//    joint fit's constants were fixed in advance and tuned on nothing). Joint vs sequential, paired by seed:
//      held-out dE00 (median over recipes, then median over scenes) and recovery (median |ln mut error|, median |alb error|).
//    Stop rule: if the joint fit is worse on the median held-out dE00, report and stop (no fresh family run).
//  - Fresh family: FAMILY=validation (v3/synth.ts FAMILY_VALIDATION, unused until now), seeds 601..624, run once, joint
//    and sequential, reported as printed: recovery bias and sd per parameter class (mut in ln units, alb, ri in natural
//    units) and the coverage of the Laplace intervals (share of |error| / sd within 1 and 1.96; q68 and q95 of |z|).
//    Nothing is tuned on it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  FAMILY_DESIGN,
  FAMILY_VALIDATION,
  type LightFamily,
} from '../src/lib/calibration/v3/synth';
import {
  fitScene,
  heldOut,
  makeScene,
  paramErrors,
  quantile,
  type Pipeline,
} from './jointFitLib';

const FAMILIES: Record<string, LightFamily> = {
  design: FAMILY_DESIGN,
  validation: FAMILY_VALIDATION,
};
const FAMILY = process.env.FAMILY ?? 'design';
const S0 = Number(process.env.S0 ?? 101);
const N = Number(process.env.N ?? 1);
const PIPES = (process.env.PIPES ?? 'joint,sequential').split(
  ',',
) as Pipeline[];
const PHOTONS = Number(process.env.PHOTONS ?? 4000);
const FRAMES = Number(process.env.FRAMES ?? 3);
const WORKERS = Number(process.env.WORKERS ?? 4);
const HELD = Number(process.env.HELD ?? 20);
const TRUTH_PHOTONS = Number(process.env.TRUTH_PHOTONS ?? 20000);
const JOINT = process.env.JOINT ? JSON.parse(process.env.JOINT) : undefined;
const TAG = process.env.TAG ?? '';
const OUT = process.env.SIM_OUT ?? 'sims-out';

it(`joint fit ${FAMILY} ${S0}+${N}`, async () => {
  mkdirSync(OUT, { recursive: true });
  const records: unknown[] = [];
  for (let seed = S0; seed < S0 + N; seed++) {
    const sc = makeScene(seed, FAMILIES[FAMILY], {
      frames: FRAMES,
      truthPhotons: TRUTH_PHOTONS,
    });
    for (const pipeline of PIPES) {
      const res = await fitScene(sc, pipeline, {
        photons: PHOTONS,
        workers: WORKERS,
        ...(JOINT ? { joint: JOINT } : {}),
      });
      const pe = paramErrors(res, sc.truth);
      const alt = (sd?: Record<string, number>) =>
        sd ? paramErrors(res, sc.truth, sd) : undefined;
      const ho = heldOut(res.model, sc.truth, HELD, 20000);
      const rec = {
        family: FAMILY,
        variant: TAG,
        seed,
        pipeline,
        wallS: res.wallS,
        nObs: res.nObs,
        iterations: res.iterations,
        converged: res.converged,
        cost: res.cost,
        params: pe,
        paramsAlt: {
          diagonalMc: alt(res.joint?.sdDiagonalMc),
          ...Object.fromEntries(
            Object.entries(res.joint?.sdVariants ?? {}).map(([k, v]) => [
              k,
              alt(v),
            ]),
          ),
        },
        heldDE: ho,
        heldMedian: quantile(ho, 0.5),
        heldP90: quantile(ho, 0.9),
        tau: res.joint?.tau,
        ridgeSd: res.joint?.ridgeSd,
        eig: res.joint?.eig,
        warnings: res.warnings,
      };
      records.push(rec);
      console.log(
        `${FAMILY} seed ${seed} ${pipeline}: ${res.wallS.toFixed(0)} s, ${res.iterations} it, held-out dE00 median ${rec.heldMedian.toFixed(2)} p90 ${rec.heldP90.toFixed(2)}`,
      );
      writeFileSync(
        join(OUT, `joint_fit_${FAMILY}_${S0}.json`),
        JSON.stringify(records),
      );
    }
  }
}, 21_000_000);
