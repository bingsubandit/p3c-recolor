import { it } from 'vitest';
import { FAMILY_DESIGN } from '../src/lib/calibration/v3/synth';
import {
  fitScene,
  makeScene,
  paramErrors,
  heldOut,
  quantile,
} from './jointFitLib';
it('smoke', async () => {
  const t0 = performance.now();
  const sc = makeScene(Number(process.env.SEED ?? 101), FAMILY_DESIGN, {
    frames: Number(process.env.FRAMES ?? 1),
    size: { width: 1600, height: 1200 },
    truthPhotons: 20000,
  });
  console.log('scene s', (performance.now() - t0) / 1000);
  for (const pl of (process.env.PIPE ?? 'joint').split(',') as (
    'joint' | 'sequential'
  )[]) {
    const r = await fitScene(sc, pl, {
      photons: Number(process.env.PHOTONS ?? 1000),
      workers: 4,
      maxIter: Number(process.env.ITER ?? 4),
    });
    const pe = paramErrors(r, sc.truth);
    const ho = heldOut(r.model, sc.truth, 6, 8000);
    console.log(
      pl,
      'wall',
      r.wallS.toFixed(0),
      'obs',
      r.nObs,
      'iter',
      r.iterations,
      'cost',
      r.cost?.toFixed(1),
      'conv',
      r.converged,
    );
    console.log(
      ' mut err sd',
      quantile(
        pe.filter((p) => p.cls === 'mut').map((p) => Math.abs(p.err)),
        0.5,
      ),
      'alb',
      quantile(
        pe.filter((p) => p.cls === 'alb').map((p) => Math.abs(p.err)),
        0.5,
      ),
      'held med',
      quantile(ho, 0.5),
      'p90',
      quantile(ho, 0.9),
    );
    console.log(
      ' z q68',
      quantile(
        pe.map((p) => Math.abs(p.z)),
        0.68,
      ),
      'tau',
      JSON.stringify(r.joint?.tau),
    );
    console.log(r.warnings.join(' | '));
  }
}, 3_000_000);
