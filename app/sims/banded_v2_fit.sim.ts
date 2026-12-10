// Banded-plate fit under the v2 model (src/lib/calibration/bandedV2.ts): synthetic recovery and timing on the worker
// pool. Synthetic data only (a known truth predicts the plate with the same deterministic solvers); no locked set is
// read. Env: FILAMENTS (5 = CMYKW, 6 = CMYKW + Orange), SEEDS (comma list of truth seeds, default 1), SPREAD (log mu_t sd of
// the truth around the prior, default 0.3; the logit albedo sd is 5/3 of it), WORKERS (4), NOISE (default STAT_REL 0.01, the sd the windows are given), STARTS (default
// v1,prior,lhs). Acceptance (lead decision, Dec 10): calibration, not a per-value bar: rms z about 1 and no systematic sign
// (mean z about 0) for mut and for alb over all seeds, black included (a |z| < 2 bar over ~180 values is mis-specified).
// Writes banded_v2_<FILAMENTS>_<SPREAD>.json and .txt under SIM_OUT.
import { mkdirSync, writeFileSync } from 'node:fs';
import { afterEach, it } from 'vitest';
import {
  builtinModel,
  BUILTIN_SET,
  type FilamentSet,
} from '../src/lib/filaments';
import { fitBandedV2, priorModelV2 } from '../src/lib/calibration/bandedV2';
import { planCalibration } from '../src/lib/calibration/print';
import * as Sets from '../src/lib/sets';
import {
  anchorWhiteDet,
  drawTruthAround,
  recovery,
  synthBanded,
  zScores,
} from '../tests/helpers/simBandedV2';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
afterEach(async () => {
  await Sets.resetSetupForTests();
});

const nF = Number(process.env.FILAMENTS ?? 5);
const seeds = (process.env.SEEDS ?? '1,2,3,4,5').split(',').map(Number);
const spread = Number(process.env.SPREAD ?? 0.3);
const workers = Number(process.env.WORKERS ?? 4);
const noise = process.env.NOISE ? Number(process.env.NOISE) : undefined;
const starts = (process.env.STARTS ?? 'v1,prior,lhs').split(',') as (
  'v1' | 'prior' | 'lhs'
)[];
const out = process.env.SIM_OUT ?? 'sim_out';

it(`banded v2 fit, ${nF} filaments`, async () => {
  mkdirSync(out, { recursive: true });
  const six: FilamentSet = {
    id: 'six',
    name: 'CMYKW + Orange',
    filaments: [
      ...BUILTIN_SET.filaments.map((f) => ({ ...f })),
      { slot: 6, name: 'Orange', hex: '#F2811D' },
    ],
  };
  if (nF === 6) await Sets.saveSet(six);
  const set = nF === 6 ? six : BUILTIN_SET;
  const filaments = set.filaments.map((f) => ({ hex: f.hex, td: f.td }));
  const b = builtinModel();
  const shared = { ri: b.ri, layer: b.layer, depth: b.depth };
  const plan = planCalibration();
  const prior = priorModelV2(filaments, shared);
  const rows: unknown[] = [];
  const lines: string[] = [];
  for (const seed of seeds) {
    const truth = anchorWhiteDet(
      drawTruthAround(prior, seed, spread, (spread * 5) / 3),
      4,
    );
    const measured = synthBanded(plan, truth, { seed, noise });
    const t0 = Date.now();
    const fit = await fitBandedV2({
      plan,
      measured,
      filaments,
      shared,
      workers,
      starts,
    });
    const ms = Date.now() - t0;
    const rec = recovery(fit.result.model, truth, fit.free);
    const z = zScores(
      fit.result.model,
      fit.result.posteriorSd,
      truth,
      fit.free,
    );
    const dE = fit.result.residuals.map((r) => r.dE00).sort((x, y) => x - y);
    const row = {
      filaments: nF,
      seed,
      spread,
      nubs: plan.nubs.length,
      windows: fit.windows.length,
      routes: fit.routes,
      workers,
      fitMs: ms,
      starts: fit.starts,
      best: fit.best,
      stages: fit.result.stages,
      iterations: fit.result.iterations,
      medianDE00: dE[dE.length >> 1],
      maxDE00: dE[dE.length - 1],
      worstZMut: z.worstMut,
      worstZAlb: z.worstAlb,
      zMut: z.mut,
      zAlb: z.alb,
      tau: fit.result.joint?.tau,
      recovery: {
        rmsLogMut: rec.rmsLogMut,
        sdLogMut: rec.sdLogMut,
        medianAbsLogMut: rec.medianAbsLogMut,
        maxAbsLogMut: rec.maxAbsLogMut,
        rmsAlb: rec.rmsAlb,
        medianAbsAlb: rec.medianAbsAlb,
        maxAbsAlb: rec.maxAbsAlb,
      },
    };
    rows.push(row);
    lines.push(
      `${nF} filaments seed ${seed} spread ${spread}: ${(ms / 1000).toFixed(0)} s on ${workers} workers, best start ${fit.starts[fit.best].name}; ` +
        `sd(log mut err) ${rec.sdLogMut.toFixed(3)} rms ${rec.rmsLogMut.toFixed(3)} max ${rec.maxAbsLogMut.toFixed(3)}; ` +
        `alb err rms ${rec.rmsAlb.toFixed(3)} median ${rec.medianAbsAlb.toFixed(3)} max ${rec.maxAbsAlb.toFixed(3)}; median dE00 ${row.medianDE00.toFixed(2)} max ${row.maxDE00.toFixed(2)}; worst |z| mut ${Math.abs(z.worstMut[2]).toFixed(2)} (f${z.worstMut[0]} c${z.worstMut[1]}) alb ${Math.abs(z.worstAlb[2]).toFixed(2)} (f${z.worstAlb[0]} c${z.worstAlb[1]})`,
    );
    console.log(lines[lines.length - 1]);
  }
  const stat = (k: 'zMut' | 'zAlb') => {
    const v = (rows as { zMut: number[]; zAlb: number[] }[]).flatMap(
      (r) => r[k],
    );
    return `${k} n ${v.length} rms ${Math.sqrt(v.reduce((a, x) => a + x * x, 0) / v.length).toFixed(2)} mean ${(v.reduce((a, x) => a + x, 0) / v.length).toFixed(2)}`;
  };
  lines.push(stat('zMut'), stat('zAlb'));
  console.log(lines.slice(-2).join('\n'));
  const tag = `banded_v2_${nF}_${spread}`;
  writeFileSync(`${out}/${tag}.json`, JSON.stringify(rows, null, 1));
  writeFileSync(`${out}/${tag}.txt`, lines.join('\n') + '\n');
}, 21_600_000);
