import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';
import { Engine } from '../src/lib/calibration/fitv2/engine';
import { buildLayout } from '../src/lib/calibration/fitv2/params';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { runKernel } from './gen/kernelInstr';

// SIMT efficiency of three GPU schedules, from per-photon step counts of the CPU kernel (32-lane warps):
//  naive: one photon per lane; a warp runs as long as its longest photon.
//  loop: K photons per lane in an outer loop; each outer iteration waits for the slowest lane (reconvergence).
//  regen: one flattened step loop; a lane that finishes starts its next photon at once (K per lane).
it('divergence', () => {
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, 5), 4, 4000);
  const sim = simulateObs({ truth, photons: 500, noise: 0.004 });
  const eng = new Engine(
    prior,
    sim.obs,
    buildLayout(prior, sim.obs, { blackModel: 'patch' }),
  );
  const W = 32,
    N = 4096;
  const KS = [16, 64, 128];
  let tot = 0,
    naive = 0;
  const loop = KS.map(() => 0),
    regen = KS.map(() => 0),
    dyn = KS.map(() => 0);
  const all: number[] = [];
  const g = globalThis as any;
  eng.preds.forEach((p, i) => {
    for (let ch = 0; ch < 3; ch++) {
      g.__PS = [];
      runKernel(
        buildKernelInput(prior, p.recipe, p.geometry, ch, N, 77 + i).input,
      );
      const s: number[] = g.__PS;
      all.push(...s);
      for (let w0 = 0; w0 + W <= s.length; w0 += W) {
        const w = s.slice(w0, w0 + W);
        tot += w.reduce((a, b) => a + b, 0);
        naive += W * Math.max(...w);
      }
      KS.forEach((K, ki) => {
        for (let b0 = 0; b0 + W * K <= s.length; b0 += W * K) {
          const lanes = Array.from({ length: W }, (_, l) =>
            Array.from({ length: K }, (_, q) => s[b0 + q * W + l]),
          );
          for (let q = 0; q < K; q++)
            loop[ki] += W * Math.max(...lanes.map((L) => L[q]));
          regen[ki] +=
            W * Math.max(...lanes.map((L) => L.reduce((a, b) => a + b, 0)));
          // dynamic: a finished lane takes the next photon of the warp's queue
          const busy = new Array(W).fill(0);
          for (let q = 0; q < W * K; q++) {
            let m = 0;
            for (let l = 1; l < W; l++) if (busy[l] < busy[m]) m = l;
            busy[m] += s[b0 + q];
          }
          dyn[ki] += W * Math.max(...busy);
        }
      });
    }
  });
  all.sort((a, b) => a - b);
  const qq = (p: number) => all[Math.floor(p * (all.length - 1))];
  const out = `steps per photon over ${eng.preds.length} plate predictions x 3 channels x ${N} photons: mean ${(all.reduce((a, b) => a + b, 0) / all.length).toFixed(1)}, median ${qq(0.5)}, p90 ${qq(0.9)}, p99 ${qq(0.99)}, max ${all[all.length - 1]}
SIMT lane efficiency (useful steps / issued lane-steps), 32 lanes: naive one photon per lane ${(tot / naive).toFixed(3)}; ${KS.map((K, i) => `K=${K}: outer loop ${(tot / loop[i]).toFixed(3)}, flattened fixed queue ${(tot / regen[i]).toFixed(3)}, flattened shared queue ${(tot / dyn[i]).toFixed(3)}`).join('; ')}
`;
  writeFileSync(`${process.env.SIM_OUT ?? '.'}/diverge.txt`, out);
});
