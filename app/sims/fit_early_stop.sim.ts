// Fit early-stop study (project/research/fit-early-stop.md). env VARIANT = old (noiseZ 0) | new (rule 1) | new2 (rule 2),
// SEEDS = comma list (default 11..16). Synthetic mini plate only. One `RESULT {json}` line per seed, also in $SIM_OUT.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { deltaE00, linToLab } from '../src/lib/color';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import type { ObservationV2 } from '../src/lib/calibration/v3/types';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';
import { DEFAULT_PHOTONS } from '../src/lib/calibration/fitv2/engine';
import { runFitV2 } from '../src/lib/calibration/fitv2/run';

const VARIANT = process.env.VARIANT ?? 'old';
const SEEDS = (process.env.SEEDS ?? '31,32,33,34,35,36').split(',').map(Number);
const FIT_UNITS = [1, 7, 0, 10, 3, 12];
const HELD_UNITS = [2, 13, 14];
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

function heldOut(model: ModelV2, truth: ModelV2, held: ObservationV2[]) {
  const at = (m: ModelV2, o: ObservationV2) =>
    linToLab(
      predictObs(m, o.recipe, o.geometry, { photons: 40000, seed: 99 }).value,
    );
  return held.map((o) => deltaE00(at(model, o), at(truth, o)));
}

it(`fit early stop ${VARIANT}`, { timeout: 21_600_000 }, async () => {
  for (const seed of SEEDS) {
    const prior = priorModel();
    const truth = anchorWhite(drawTruth(prior, seed));
    const sim = simulateObs({
      truth,
      units: [...FIT_UNITS, ...HELD_UNITS],
      groups: [0, 3],
      photons: 8000,
      noise: 0.004,
      nuisance: {
        gain: { F: [1.05, 1, 0.95], T: [1, 1.02, 0.98] },
        offset: { F: [0.004, 0.003, 0.002] },
      },
    });
    const fitObs = sim.obs.filter(
      (o) => o.unit === undefined || FIT_UNITS.includes(o.unit),
    );
    const held = sim.obs.filter(
      (o) => o.feature === 'wall' && HELD_UNITS.includes(o.unit!),
    );
    const t0 = Date.now();
    const res = await runFitV2(prior, fitObs, {
      free: [0, 2, 3, 4],
      blackModel: 'patch',
      raw: { F: true, T: true },
      photons: DEFAULT_PHOTONS,
      workers: 4,
      noiseZ: VARIANT === 'old' ? 0 : 2,
      noiseRule: VARIANT === 'new2' ? 'accepted' : 'pred',
    });
    const out = {
      variant: VARIANT,
      seed,
      wallS: (Date.now() - t0) / 1000,
      cost: res.cost,
      costSd: res.costSd,
      iterations: res.iterations,
      noiseStopped: res.noiseStopped,
      fitPasses: res.fitWork?.passes,
      fitSteps: res.fitWork?.photonSteps,
      mcFloor: res.mcFloor,
      heldMedian: median(heldOut(res.model, truth, held)),
    };
    const line = JSON.stringify(out);
    console.log('RESULT ' + line);
    if (process.env.SIM_OUT)
      appendFileSync(
        `${process.env.SIM_OUT}/fit_early_stop.jsonl`,
        line + '\n',
      );
  }
});
