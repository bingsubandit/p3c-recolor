// Gate of the homogeneous-tail fallback (v2/ad.ts adTail, kernel `tail`) on the W-core rows. Env CLASS (default
// F:skinW:1), PHOTONS (200000), SEEDS (4), DRAWS (4). (1) agreement of the tailed MC with the full MC at the class
// setup truth within 3 sd, (2) anchored ESS/N at +-10 % (and 5 %) of mut, tailed kernel, over the prior draws 81..
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { adTail } from '../src/lib/lightmodel/v2/ad';
import { runKernel } from '../src/lib/lightmodel/v2/kernel';
import { cloneModelV2 } from '../src/lib/lightmodel/v2/model';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { setupClasses } from '../tests/helpers/geometryClasses';
import { anchorWhite, drawTruth, priorModel } from '../tests/helpers/simObsV3';

const CLASS = process.env.CLASS ?? 'F:skinW:1';
const PHOTONS = Number(process.env.PHOTONS ?? 200000);
const SEEDS = Number(process.env.SEEDS ?? 4);
const DRAWS = Number(process.env.DRAWS ?? 4);
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');

it(`ad tail gate ${CLASS}`, { timeout: 21_600_000 }, () => {
  mkdirSync(OUT, { recursive: true });
  const { truth, picks } = setupClasses();
  const row = picks.find((p) => p.id === CLASS)!;
  const { recipe, geometry } = row;
  const out: Record<string, unknown> = { class: CLASS };
  const z: number[][] = [];
  for (let s = 0; s < SEEDS; s++) {
    const zs: number[] = [];
    for (let c = 0; c < 3; c++) {
      const base = buildKernelInput(
        truth,
        recipe,
        geometry,
        c,
        PHOTONS,
        300 + s,
      ).input;
      const full = runKernel(base);
      const tt = performance.now();
      const tail = runKernel({ ...base, tail: adTail(base) });
      const dt = performance.now() - tt;
      const sd = Math.hypot(
        Math.sqrt(full.variance ?? 0),
        Math.sqrt(tail.variance ?? 0),
      );
      zs.push((tail.value - full.value) / sd);
      if (s === 0 && c === 2)
        out.example = {
          full: full.value,
          tail: tail.value,
          sd,
          stepsFull: full.steps,
          stepsTail: tail.steps,
          ms: dt,
        };
    }
    z.push(zs);
  }
  out.z = z;
  const ess: Record<string, number[]> = {};
  const prior = priorModel();
  for (let d = 0; d < DRAWS; d++) {
    const m = anchorWhite(drawTruth(prior, 81 + d), 4, 6000);
    m.deposit = 0.02;
    for (const dlt of [-0.1, -0.05, 0.05, 0.1]) {
      const mm = cloneModelV2(m);
      for (const f of mm.filaments)
        f.mut = f.mut.map((v) => v * (1 + dlt)) as typeof f.mut;
      let e = 1;
      for (let c = 0; c < 3; c++) {
        const inp = buildKernelInput(
          mm,
          recipe,
          geometry,
          c,
          40000,
          21 + d,
          undefined,
          m,
        ).input;
        e = Math.min(e, runKernel({ ...inp, tail: adTail(inp) }).ess ?? 1);
      }
      (ess[`mut${dlt > 0 ? '+' : ''}${Math.round(dlt * 100)}%`] ??= []).push(e);
    }
  }
  out.ess = ess;
  writeFileSync(
    `${OUT}/ad_tail_${CLASS.replace(/:/g, '_')}.json`,
    JSON.stringify(out, null, 1),
  );
  console.log(JSON.stringify(out));
});
