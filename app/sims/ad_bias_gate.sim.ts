// AD (v2/ad.ts) against the WASM kernel on the rows routed to 'ad' (exact 1D), with enough seeds for a trustworthy sd.
// Question from the E3 probe (runs 48036251404, 48048075830): worst |AD/MC - 1| 0.50 %, |z| 3.1 on T:top with a 4-seed
// sd. Here: SEEDS independent kernel runs of PHOTONS each per row-channel; sd from the spread between seeds AND from
// the kernel's delta-method variance; z, relative difference and the per-row dE00 between AD and the MC mean.
// Synthetic prior draws only (TRUTH 91..95 or > 900; never 71..78 or 701..724). Env: TRUTH (91), PHOTONS (400000),
// SEEDS (16), VARIANT (base | mumax4x: the kernel's Woodcock majorant x4, AD unchanged), SHARD / NSHARD (0 / 1: every
// NSHARD-th row from SHARD). Output $SIM_OUT/ad_bias_<VARIANT>_<TRUTH>_<SHARD>.json and .txt.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { routeOf } from '../src/lib/lightmodel/v2/hybrid';
import { runKernel } from '../src/lib/lightmodel/v2/kernel';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

const TRUTH = Number(process.env.TRUTH ?? 91);
const PHOTONS = Number(process.env.PHOTONS ?? 400000);
const SEEDS = Number(process.env.SEEDS ?? 16);
const VARIANT = process.env.VARIANT ?? 'base';
const SHARD = Number(process.env.SHARD ?? 0);
const NSHARD = Number(process.env.NSHARD ?? 1);
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');
if ((TRUTH >= 71 && TRUTH <= 78) || (TRUTH >= 701 && TRUTH <= 724))
  throw new Error('truth draw reserved');

it(`ad bias gate ${VARIANT} ${TRUTH} ${SHARD}/${NSHARD}`, () => {
  mkdirSync(OUT, { recursive: true });
  const truth = anchorWhite(drawTruth(priorModel(), TRUTH));
  const sim = simulateObs({ truth, photons: 200, noise: 0.004 });
  const seen = new Set<string>();
  const rows = sim.obs.filter((o) => {
    const k = JSON.stringify([o.recipe, o.geometry]);
    if (seen.has(k)) return false;
    seen.add(k);
    return routeOf(truth, o.recipe, o.geometry, {}, { cell: true }) === 'ad';
  });
  const out: Record<string, unknown>[] = [];
  const lines: string[] = [];
  rows.forEach((o, ri) => {
    if (ri % NSHARD !== SHARD) return;
    const id = (o as { id?: string }).id ?? `row${ri}`;
    const ad: RGB = [0, 0, 0];
    const mc: RGB = [0, 0, 0];
    const chans: Record<string, unknown>[] = [];
    for (let ch = 0; ch < 3; ch++) {
      const inp = buildKernelInput(truth, o.recipe, o.geometry, ch, 1, 0).input;
      ad[ch] = adValue(inp).value;
      const vs: number[] = [];
      const vv: number[] = [];
      const mumax = VARIANT === 'mumax4x' ? 4 * inp.mumax! : inp.mumax;
      for (let s = 0; s < SEEDS; s++) {
        const r = runKernel({
          ...inp,
          mumax,
          photons: PHOTONS,
          seed: 100003 * (s + 1) + 17 * ch + TRUTH,
        });
        vs.push(r.value);
        vv.push(r.variance);
      }
      const m = vs.reduce((a, b) => a + b, 0) / SEEDS;
      mc[ch] = m;
      const sdSeed = Math.sqrt(
        vs.reduce((a, v) => a + (v - m) ** 2, 0) / (SEEDS - 1) / SEEDS,
      );
      const sdDelta = Math.sqrt(vv.reduce((a, b) => a + b, 0)) / SEEDS;
      chans.push({
        ch,
        ad: ad[ch],
        mc: m,
        sdSeed,
        sdDelta,
        zSeed: (ad[ch] - m) / sdSeed,
        zDelta: (ad[ch] - m) / sdDelta,
        rel: ad[ch] / m - 1,
        vs,
      });
      lines.push(
        `${id} ch${ch}: AD ${ad[ch].toFixed(6)} MC ${m.toFixed(6)} rel ${((ad[ch] / m - 1) * 100).toFixed(3)} % sdSeed ${sdSeed.toExponential(2)} sdDelta ${sdDelta.toExponential(2)} zSeed ${((ad[ch] - m) / sdSeed).toFixed(2)} zDelta ${((ad[ch] - m) / sdDelta).toFixed(2)}`,
      );
    }
    const de = deltaE00(linToLab(ad), linToLab(mc));
    lines.push(`${id}: dE00(AD, MC mean) ${de.toFixed(4)}`);
    process.stderr.write(`${lines.slice(-4).join('\n')}\n`);
    out.push({ id, recipe: o.recipe, geometry: o.geometry, de, chans });
  });
  const tag = `${VARIANT}_${TRUTH}_${SHARD}`;
  writeFileSync(
    `${OUT}/ad_bias_${tag}.json`,
    JSON.stringify(
      { TRUTH, PHOTONS, SEEDS, VARIANT, SHARD, NSHARD, rows: out },
      null,
      1,
    ),
  );
  writeFileSync(`${OUT}/ad_bias_${tag}.txt`, `${lines.join('\n')}\n`);
}, 21_600_000);
