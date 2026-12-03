// Light-model half of the accuracy benchmark. Run by tools/bench.py:
//   npx tsx scripts/bench_ours.ts job.json out.json [threads]
// job.json = { cfg, ledger: { rows }, prusa: [{ name, rows, folds }] }; out.json holds predicted Lab per
// row for "ours, calibrated" and "ours, uncalibrated". Deterministic: every Monte Carlo call has a fixed
// seed and the cross-validation folds come from the caller.
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from 'node:worker_threads';
import {
  calibratedLin,
  invertHexChannel,
  labOfLin,
  deltaE00,
  shippedModel,
  skeletonModel,
  uncalibratedModel,
  BUILTIN_HEXES,
  BUILTIN_TDS,
  type RecipeQuery,
} from './benchLib.ts';
import { predict, type Model } from '../src/lib/lightmodel/model.ts';
import type { Lab, RGB } from '../src/lib/color.ts';

interface Cfg {
  /** photons for the final predictions */
  evalPhotons: number;
  /** photons of the albedo inversion */
  invPhotons: number;
  /** photons inside the calibration fit */
  fitPhotons: number;
  sweeps: number;
  factors: number[];
  /** camera angle for Prusa's flat swatches */
  prusaAngle: number;
  /**
   * photons for the uncalibrated Prusa rows (predictions / albedo inversion). Every call reuses seed 7 + c,
   * so Monte Carlo error is shared by all rows and does not average out of the median. At 1000 photons the
   * inversion leaves solo walls ~11% too bright (solo dE00 3.3 on the fitting-set filaments); it reaches
   * its floor (0.8) at 30000. Chosen on Prusa's fitting set only (research/prior-holdout-reconciliation.md).
   */
  uncalPhotons: number;
  uncalInvPhotons: number;
}
interface PrusaRow {
  hex: string[];
  ratios: number[];
  lab: Lab;
}
interface PrusaSet {
  name: string;
  /** published TD (mm) by filament hex; absent = none published. Used by the prior rule only. */
  td: Record<string, number>;
  rows: PrusaRow[];
  /** test-row indices of each CV fold */
  folds: number[][];
}
interface Job {
  cfg: Cfg;
  ledger: { rows: RecipeQuery[] };
  prusa: PrusaSet[];
}
type Task =
  | { kind: 'ledger' }
  | {
      kind: 'invert';
      ds: number;
      fil: number;
      ch: number;
      rule: 'prior' | 'legacy';
    }
  | {
      kind: 'predict';
      ds: number;
      from: number;
      to: number;
      alb: number[][];
    }
  | { kind: 'fold'; ds: number; fold: number; alb: number[][] };

const filaments = (s: PrusaSet): string[] => [
  ...new Set(s.rows.flatMap((r) => r.hex)),
];
/** TDs for a skeleton model: the prior uses the published ones, the legacy rule keeps its default. */
const tdsOf = (s: PrusaSet, rule: 'prior' | 'legacy') =>
  rule === 'prior' ? filaments(s).map((h) => s.td[h]) : undefined;
const slotsOf = (s: PrusaSet, r: PrusaRow): number[] => {
  const f = filaments(s);
  return r.hex.map((h) => f.indexOf(h));
};

/**
 * Prusa's data are absolute measurements: hex targets at level 1 (capped just below the inversion limit).
 * Uncalibrated rows use the extinction prior; the cross-validated fit ('fold') starts from the legacy 14/TD
 * rule, as before the prior existed.
 */
function prusaModel(
  job: Job,
  ds: number,
  alb: number[][],
  rule: 'prior' | 'legacy',
): Model {
  const s = job.prusa[ds];
  const hexes = filaments(s);
  const m = skeletonModel(hexes, { rule, td: tdsOf(s, rule) });
  alb.forEach((a, i) => (m.filaments[i].alb = a as RGB));
  return m;
}
const lin2lab = (l: RGB): Lab => labOfLin(l);

function run(job: Job, t: Task): unknown {
  const { cfg } = job;
  if (t.kind === 'ledger') {
    const cal = shippedModel();
    const un = uncalibratedModel(BUILTIN_HEXES, {
      td: BUILTIN_TDS,
      photons: 3000,
      iters: 14,
      seed: 7,
    });
    const un3 = (q: RecipeQuery, patch: boolean): Lab =>
      lin2lab(predict(un, q.comps, q.ratios, q.angle, 3000, 7, patch));
    return job.ledger.rows.map((q) => ({
      cal: lin2lab(calibratedLin(cal, q, 4000)),
      uncal: un3(q, true),
      // black patch switched off (the shipped table has it baked in, so simulate)
      cal_nopatch: lin2lab(
        predict(cal, q.comps, q.ratios, q.angle, 4000, 7, false),
      ),
      uncal_nopatch: un3(q, false),
    }));
  }
  const s = job.prusa[t.ds];
  if (t.kind === 'invert') {
    const hexes = filaments(s);
    return invertHexChannel(
      skeletonModel(hexes, { rule: t.rule, td: tdsOf(s, t.rule) }),
      hexes,
      t.fil,
      t.ch,
      {
        rule: t.rule,
        level: 1,
        cap: 0.97,
        photons: t.rule === 'prior' ? cfg.uncalInvPhotons : cfg.invPhotons,
        iters: 14,
        seed: 7,
      },
    );
  }
  const m = prusaModel(
    job,
    t.ds,
    t.alb,
    t.kind === 'fold' ? 'legacy' : 'prior',
  );
  if (t.kind === 'predict') {
    return s.rows.slice(t.from, t.to).map((r) => {
      const run1 = (patch: boolean) =>
        lin2lab(
          predict(
            m,
            slotsOf(s, r),
            r.ratios,
            cfg.prusaAngle,
            cfg.uncalPhotons,
            7,
            patch,
          ),
        );
      const uncal = run1(true);
      // the patch only touches recipes with a dark filament; skip the duplicate simulation otherwise
      const patched = slotsOf(s, r).some((i) => m.dark?.includes(i));
      return { uncal, uncal_nopatch: patched ? run1(false) : uncal };
    });
  }
  // fold: fit one extinction scale per filament on the train rows (coordinate descent), predict the test rows
  const test = new Set(s.folds[t.fold]);
  const train = s.rows.map((_, i) => i).filter((i) => !test.has(i));
  const slots = s.rows.map((r) => slotsOf(s, r));
  const scale = new Array<number>(m.filaments.length).fill(1);
  const mu0 = m.filaments.map((f) => f.mut[0]);
  const apply = () =>
    m.filaments.forEach(
      (f, i) => (f.mut = Array(3).fill(mu0[i] * scale[i]) as RGB),
    );
  const err = (i: number, photons: number) =>
    deltaE00(
      s.rows[i].lab,
      lin2lab(
        predict(m, slots[i], s.rows[i].ratios, cfg.prusaAngle, photons, 7),
      ),
    );
  const cache = new Map<number, number>();
  apply();
  for (const i of train) cache.set(i, err(i, cfg.fitPhotons));
  const uses = m.filaments.map((_, f) =>
    train.filter((i) => slots[i].includes(f)),
  );
  for (let sw = 0; sw < cfg.sweeps; sw++)
    for (let f = 0; f < m.filaments.length; f++) {
      if (!uses[f].length) continue;
      let best = uses[f].reduce((a, i) => a + cache.get(i)!, 0);
      let bestScale = scale[f];
      let bestErr: Map<number, number> | undefined;
      const cur = scale[f];
      for (const k of cfg.factors) {
        scale[f] = cur * k;
        apply();
        const e = new Map(uses[f].map((i) => [i, err(i, cfg.fitPhotons)]));
        const sum = [...e.values()].reduce((a, b) => a + b, 0);
        if (sum < best - 1e-9) {
          best = sum;
          bestScale = scale[f];
          bestErr = e;
        }
      }
      scale[f] = bestScale;
      if (bestErr) bestErr.forEach((v, i) => cache.set(i, v));
    }
  apply();
  return {
    fold: t.fold,
    scale,
    pred: s.folds[t.fold].map((i) => ({
      i,
      lab: lin2lab(
        predict(
          m,
          slots[i],
          s.rows[i].ratios,
          cfg.prusaAngle,
          cfg.evalPhotons,
          7,
        ),
      ),
    })),
  };
}

if (!isMainThread) {
  const job = workerData.job as Job;
  parentPort!.on('message', (m: { id: number; task: Task }) =>
    parentPort!.postMessage({ id: m.id, result: run(job, m.task) }),
  );
} else {
  const [jobPath, outPath, threadArg] = process.argv.slice(2);
  const job = JSON.parse(readFileSync(jobPath, 'utf8')) as Job;
  const threads = Number(threadArg) || Math.min(4, availableParallelism());
  const t0 = Date.now();
  const workers = Array.from(
    { length: threads },
    () =>
      new Worker(new URL(import.meta.url), {
        workerData: { job },
        execArgv: ['--import', 'tsx'],
      }),
  );
  /** Run tasks on the pool; results come back in task order. */
  const pool = (tasks: Task[]): Promise<unknown[]> =>
    new Promise((resolve, reject) => {
      const out = new Array<unknown>(tasks.length);
      let next = 0;
      let done = 0;
      if (!tasks.length) return resolve(out);
      const feed = (w: Worker) => {
        if (next >= tasks.length) return;
        const id = next++;
        w.postMessage({ id, task: tasks[id] });
      };
      for (const w of workers) {
        w.on('message', (m: { id: number; result: unknown }) => {
          out[m.id] = m.result;
          if (++done === tasks.length) resolve(out);
          else feed(w);
        });
        w.on('error', reject);
        feed(w);
      }
    });
  const log = (s: string) =>
    console.error(
      `[bench_ours ${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}`,
    );

  // stage 1: ledger rows (single task) + albedo inversions of every Prusa filament, longest first
  const inv: Task[] = [];
  job.prusa.forEach((s, ds) =>
    filaments(s).forEach((_, fil) => {
      for (const rule of ['legacy', 'prior'] as const)
        for (let ch = 0; ch < 3; ch++)
          inv.push({ kind: 'invert', ds, fil, ch, rule });
    }),
  );
  const stage1 = await pool([{ kind: 'ledger' }, ...inv]);
  log('ledger + inversions done');
  const ledger = stage1[0];
  const mkAlbs = () => job.prusa.map((s) => filaments(s).map(() => [0, 0, 0]));
  const albs = { legacy: mkAlbs(), prior: mkAlbs() };
  inv.forEach((t, i) => {
    if (t.kind === 'invert')
      albs[t.rule][t.ds][t.fil][t.ch] = stage1[i + 1] as number;
  });
  // stage 2: uncalibrated predictions in chunks + one task per CV fold
  const tasks: Task[] = [];
  job.prusa.forEach((s, ds) => {
    s.folds.forEach((_, fold) =>
      tasks.push({ kind: 'fold', ds, fold, alb: albs.legacy[ds] }),
    );
    for (let from = 0; from < s.rows.length; from += 8)
      tasks.push({
        kind: 'predict',
        ds,
        from,
        to: Math.min(s.rows.length, from + 8),
        alb: albs.prior[ds],
      });
  });
  const stage2 = await pool(tasks);
  log('fits and predictions done');
  const prusa = job.prusa.map((s, ds) => {
    const uncal: Lab[] = [];
    const uncal_nopatch: Lab[] = [];
    const cal: (Lab | null)[] = s.rows.map(() => null);
    const scales: number[][] = [];
    tasks.forEach((t, i) => {
      if (t.kind === 'predict' && t.ds === ds) {
        (stage2[i] as { uncal: Lab; uncal_nopatch: Lab }[]).forEach((l, k) => {
          uncal[t.from + k] = l.uncal;
          uncal_nopatch[t.from + k] = l.uncal_nopatch;
        });
      } else if (t.kind === 'fold' && t.ds === ds) {
        const r = stage2[i] as {
          scale: number[];
          pred: { i: number; lab: Lab }[];
        };
        scales[t.fold] = r.scale;
        r.pred.forEach((p) => (cal[p.i] = p.lab));
      }
    });
    return {
      name: s.name,
      uncal,
      uncal_nopatch,
      cal_cv: cal,
      fold_scales: scales,
    };
  });
  writeFileSync(outPath, JSON.stringify({ ledger, prusa }));
  workers.forEach((w) => void w.terminate());
  log('wrote ' + outPath);
}
