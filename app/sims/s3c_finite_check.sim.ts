// Checks of the finite-tile tracer (s3cFinite.ts). STEP=wide: against the app's exact slab solution. STEP=cases: values
// of finite tiles for the Cycles comparison (project/research/s3c-finite-tile/cycles_check.py). Synthetic optics.
// Run from app/: STEP=wide npx vitest run -c sims/vitest.sims.config.ts sims/s3c_finite_check.sim.ts
import { expect, it } from 'vitest';
import fs from 'node:fs';
import {
  atScreen,
  floorOf,
  GAP_MM,
  READ_MM,
  trace,
  type Scene,
} from '../src/lib/benchmark/s3cFinite';
import {
  defaultRig,
  kernelInput,
  reflected,
  type Materials,
  type Optics,
} from '../src/lib/benchmark/s3cModel';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { BACK_K, BACK_W } from '../src/lib/lightmodel/v2/opacity';

const DIR = '../project/research/s3c-finite-tile/';
const SEEDS = 16;

/** Mean and standard error over independent seeds, at screen reflectance rd. */
function mc(s: Scene, paths: number, rd: number) {
  const v = Array.from({ length: SEEDS }, (_, i) => {
    const sum = new Array<number>(40).fill(0);
    trace(s, paths / SEEDS, 9000 + i, (_l, tau, w, k) => {
      if (k < 40) sum[k] += w * Math.exp(-tau);
    });
    return (atScreen(sum, rd) * SEEDS) / paths;
  });
  const m = v.reduce((a, b) => a + b) / SEEDS;
  return {
    value: m,
    se: Math.sqrt(
      v.reduce((a, b) => a + (b - m) ** 2, 0) / SEEDS / (SEEDS - 1),
    ),
  };
}

it('finite tile checks', () => {
  if (process.env.STEP === 'cases') {
    const out = [];
    for (const [w, t, mua, mus] of [
      [20, 3, 0.02, 0.14],
      [20, 6, 0.02, 0.5],
    ])
      for (const bg of ['W', 'K', 'T'] as const)
        out.push({
          w,
          t,
          mua,
          mus,
          bg,
          rd: 0.8,
          ...mc(
            {
              w,
              h: w,
              layers: { top: [t], mua: [mua], mus: [mus] },
              floor: floorOf(bg, BACK_W, BACK_K),
              gap: GAP_MM,
              read: READ_MM,
            },
            8_000_000,
            0.8,
          ),
        });
    fs.writeFileSync(DIR + 'cases.json', JSON.stringify(out, null, 1) + '\n');
    return;
  }
  const rig = defaultRig('S1', 0.571);
  let worst = 0;
  const lines: string[] = [];
  for (const [mua, mus, t] of [
    [0.01, 0.14, 3],
    [0.1, 0.5, 6],
    [0.3, 2, 2],
    [0, 0.05, 1],
    [1, 0.5, 4],
  ]) {
    const mut = mua + mus;
    const o: Optics = {
      mut: [mut, mut, mut],
      alb: [mus / mut, mus / mut, mus / mut],
      g: 0,
    };
    const m: Materials = { clear: o, blue: o, orange: o, cyan: o, white: o };
    const piece = { mat: 'clear' as const, t };
    for (const bg of ['W', 'K', 'T'] as const) {
      const exact =
        bg === 'T'
          ? adValue(
              kernelInput(
                m,
                piece,
                { kind: 'diffuser', r: 0.8, specular: 1 },
                true,
                rig,
                0,
              ),
            ).value
          : reflected(m, piece, bg, rig)[0];
      const floor =
        bg === 'T'
          ? { kind: 'mask' as const, hole: 1e5, deep: 0.8 }
          : floorOf(bg, BACK_W, BACK_K);
      const v = mc(
        {
          w: 1e5,
          h: 1e5,
          layers: { top: [t / 3, t], mua: [mua, mua], mus: [mus, mus] },
          floor,
          gap: GAP_MM,
          read: READ_MM,
        },
        800_000,
        0.8,
      );
      const d = v.value - exact;
      worst = Math.max(worst, Math.abs(d));
      lines.push(
        `wide ${bg} mua ${mua} mus ${mus} t ${t}: traced ${v.value.toFixed(5)} +- ${v.se.toFixed(5)}, exact ${exact.toFixed(5)}, difference ${d.toFixed(5)}`,
      );
    }
  }
  fs.writeFileSync(DIR + 'wide.txt', lines.join('\n') + '\n');
  expect(worst).toBeLessThan(0.01);
}, 3_000_000);
