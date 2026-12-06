// Recovery of the general-model terms (deposit d, rLayer, rLoop) from a synthetic truth, black-physics plan step 6.
// Env: SEED (truth draw, default 5), D / RL / RP (truth values, default 0.02 / 0.25 / 0.2), UNITS (comma list of
// plate units), SIM_PHOTONS (truth photons per channel), FIT_PHOTONS, MAXITER, WORKERS. Synthetic only; nothing real
// is scored. Output $SIM_OUT/general_recovery_<label>.json and .txt.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { runFitV2 } from '../src/lib/calibration/fitv2/run';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

const env = (k: string, d: string) => process.env[k] ?? d;
const SEED = Number(env('SEED', '5'));
const D = Number(env('D', '0.02'));
const RL = Number(env('RL', '0.25'));
const RP = Number(env('RP', '0.2'));
const UNITS = env('UNITS', '1,7,0,10,3,12,2,13,14').split(',').map(Number);
const SIM_PHOTONS = Number(env('SIM_PHOTONS', '20000'));
const FIT_PHOTONS = Number(env('FIT_PHOTONS', '12000'));
const MAXITER = process.env.MAXITER ? Number(process.env.MAXITER) : undefined; // default: the fit's own (30, two starts)
const WORKERS = Number(env('WORKERS', '4'));
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');

it('recovers d, rLayer and rLoop of a synthetic truth', async () => {
  const prior = priorModel();
  const truth: ModelV2 = {
    ...anchorWhite(drawTruth(prior, SEED), 4, 6000),
    deposit: D,
    rLayer: RL,
    rLoop: RP,
  };
  const sim = simulateObs({
    truth,
    units: UNITS,
    groups: [0, 3],
    photons: SIM_PHOTONS,
    noise: 0.003,
  });
  const start: ModelV2 = { ...truth };
  delete start.deposit;
  delete start.rLayer;
  delete start.rLoop;
  const res = await runFitV2(start, sim.obs, {
    free: [],
    blackModel: 'patch',
    raw: { F: true, T: true },
    photons: FIT_PHOTONS,
    ...(MAXITER !== undefined ? { maxIter: MAXITER } : {}),
    workers: WORKERS,
    general: { deposit: 'shared', rLayer: true, rLoop: true },
  });
  const p = res.params!;
  const row = {
    truth: { deposit: D, rLayer: RL, rLoop: RP },
    fit: { deposit: p.deposit, rLayer: p.rLayer, rLoop: p.rLoop },
    sd: {
      deposit: res.posteriorSd.deposit,
      rLayer: res.posteriorSd.rLayer,
      rLoop: res.posteriorSd.rLoop,
    },
    boundLimits: res.boundLimits,
    nObs: sim.obs.length,
    iterations: res.iterations,
    converged: res.converged,
    cost: res.cost,
    warnings: res.warnings.filter((w) => w.startsWith('General terms')),
    medianDE00: [...res.residuals.map((r) => r.dE00)].sort((a, b) => a - b)[
      res.residuals.length >> 1
    ],
    work: res.work,
  };
  mkdirSync(OUT, { recursive: true });
  const label = `s${SEED}_d${D}_l${RL}_p${RP}`;
  writeFileSync(
    resolve(OUT, `general_recovery_${label}.json`),
    JSON.stringify(row, null, 2),
  );
  writeFileSync(
    resolve(OUT, `general_recovery_${label}.txt`),
    JSON.stringify(row) + '\n',
  );
  console.log(JSON.stringify(row));
});
