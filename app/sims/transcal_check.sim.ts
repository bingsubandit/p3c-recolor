// Values of the app's own see-through model (adding-doubling, `s3cModel.ts`, form S1) on a grid of slabs, to check the
// Python model of project/research/transparent-calibration/. Synthetic optics only.
// Run from app/: npx vitest run -c sims/vitest.sims.config.ts sims/transcal_check.sim.ts
import { expect, it } from 'vitest';
import fs from 'node:fs';
import {
  defaultRig,
  reflected,
  kernelInput,
  type Materials,
  type Optics,
} from '../src/lib/benchmark/s3cModel';
import { adValue } from '../src/lib/lightmodel/v2/ad';

const OUT = '../project/research/transparent-calibration/app-values.json';

it('app model values', () => {
  const rig = defaultRig('S1', 0.571);
  const rows = [];
  for (const mua of [0.005, 0.1, 1])
    for (const mus of [0.03, 0.5, 2])
      for (const t of [0.4, 2, 6]) {
        const mut = mua + mus;
        const o: Optics = {
          mut: [mut, mut, mut],
          alb: [mus / mut, mus / mut, mus / mut],
          g: 0,
        };
        const m: Materials = {
          clear: o,
          blue: o,
          orange: o,
          cyan: o,
          white: o,
        };
        const piece = { mat: 'clear' as const, t };
        const back = (r: number) =>
          adValue(
            kernelInput(
              m,
              piece,
              { kind: 'diffuser', r, specular: 1 },
              true,
              rig,
              0,
            ),
          ).value;
        rows.push({
          mua,
          mus,
          t,
          W: reflected(m, piece, 'W', rig)[0],
          K: reflected(m, piece, 'K', rig)[0],
          Ts: back(0),
          T80: back(0.8),
        });
      }
  fs.writeFileSync(OUT, JSON.stringify(rows, null, 1) + '\n');
  expect(rows.length).toBe(27);
}, 600_000);
