// S6: synthetic validation of the coverage rules (project/research/s6-prereg-2026-12-16.md, sections 3 to 5).
// One variant = one fixture, one truth arm and a block of seed-set indices: FIX=cmykw|eight|dev8 ARM=ln2|dl|dlinf|disc
// SEEDS=a-b. For each seed set k: the truth, the synthetic card, the coverage decisions (legacy and s5), the fits of
// the arms on identical observations, and the dE00 of every arm on the fixed unprinted target list. Writes one JSON.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { cloneModel } from '../src/lib/lightmodel/model';
import { engineModel } from '../src/lib/lightmodel/engine';
import { fitAll, type FitOptions } from '../src/lib/lightmodel/calibrate';
import {
  planCoverage,
  type CardCoverage,
} from '../src/lib/calibration/cardCoverage';
import { fitOptions } from '../src/lib/calibration/inputs';
import {
  S6_CONFIG,
  classOf,
  sigmaOf,
  setupFixture,
  syntheticObservations,
  targetErrors,
  targetList,
  truthModel,
  truthZ,
  type FixtureName,
  type TruthArm,
} from './s6Lib';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};

const FIX = (process.env.FIX ?? 'cmykw') as FixtureName;
const ARM = (process.env.ARM ?? 'ln2') as TruthArm;
const [LO, HI] = (process.env.SEEDS ?? '0-0').split('-').map(Number);
const OUT = process.env.SIM_OUT ?? '/tmp/s6';

const compact = (cov: CardCoverage) => ({
  calibrated: cov.calibrated,
  free: cov.free,
  materials: cov.materials.map((m) => ({
    state: m.state,
    mut: m.mut.map((p) => ({
      label: p.decision,
      action: p.action,
      candidate: p.candidate,
      D: p.D,
      Dj: p.Dj,
      g: p.g,
      V: p.V,
      s: p.sMc,
      ratio: p.ratio,
    })),
  })),
});

it(`s6 ${FIX} ${ARM} seeds ${LO}-${HI}`, async () => {
  const { plan, model: est } = await setupFixture(FIX);
  const n = est.filaments.length;
  const all = new Set(plan.nubs.map((x) => x.index));
  const targets = targetList(
    n,
    plan.nubs.map((x) => x.recipe),
  );
  const classes = targets.map((t) => classOf(est, t.slots));
  const estEng = engineModel(cloneModel(est));
  const runs: unknown[] = [];
  for (let k = LO; k <= HI; k++) {
    const t0 = Date.now();
    const seed = S6_CONFIG.seedOf(k);
    const z = truthZ(FIX, k, n);
    const truth = truthModel(est, sigmaOf(ARM), z);
    const truthEng = engineModel(cloneModel(truth));
    const obs = syntheticObservations(truth, plan, FIX, k, ARM === 'disc');
    const tObs = Date.now();
    // the decisions are those of the dialog's coverage at the clean estimate (they do not depend on the truth)
    const legacy = planCoverage(est, plan, all, { seed, stages: ['accepted'] })
      .accepted!;
    const s5 = planCoverage(est, plan, all, {
      seed,
      stages: ['accepted'],
      rule: 's5',
    }).accepted!;
    const tCov = Date.now();
    const black = est.dark ?? [];
    const noBlackPairs = s5.free.filter(([f]) => !black.includes(f));
    // the free sets of the fit arms; the same set is fitted once
    const arms: Record<string, { opts: FitOptions | null; key: string }> = {
      keep: { opts: null, key: 'keep' },
      legacy: legacy.calibrated.length
        ? {
            opts: fitOptions(legacy.calibrated, null),
            key: `f:${legacy.calibrated}`,
          }
        : { opts: null, key: 'keep' },
      s5: s5.free.length
        ? {
            opts: fitOptions(
              [...new Set(s5.free.map(([f]) => f))],
              null,
              s5.free,
            ),
            key: `p:${s5.free}`,
          }
        : { opts: null, key: 'keep' },
      s5nb: noBlackPairs.length
        ? {
            opts: fitOptions(
              [...new Set(noBlackPairs.map(([f]) => f))],
              null,
              noBlackPairs,
            ),
            key: `p:${noBlackPairs}`,
          }
        : { opts: null, key: 'keep' },
      fitall: { opts: fitOptions([...Array(n).keys()], null), key: 'all' },
      lmmap: { opts: { search: 'lmmap' }, key: 'lmmap' },
    };
    const fitted = new Map<string, { theta: number[][]; seconds: number }>();
    fitted.set('keep', {
      theta: est.filaments.map((f) => f.mut.map(Math.log)),
      seconds: 0,
    });
    const models = new Map<string, ReturnType<typeof engineModel>>([
      ['keep', estEng],
    ]);
    for (const a of Object.values(arms)) {
      if (fitted.has(a.key)) continue;
      const t1 = Date.now();
      const res = fitAll(est, obs, a.opts!);
      fitted.set(a.key, {
        theta: res.model.filaments.map((f) => f.mut.map(Math.log)),
        seconds: (Date.now() - t1) / 1000,
      });
      models.set(a.key, engineModel(cloneModel(res.model)));
    }
    const tFit = Date.now();
    const de: Record<string, number[]> = {};
    const scored = new Map<string, number[]>();
    for (const [name, a] of Object.entries(arms)) {
      if (!scored.has(a.key))
        scored.set(
          a.key,
          targetErrors(truthEng, models.get(a.key)!, targets, seed + 5),
        );
      de[name] = scored.get(a.key)!;
    }
    // fit-to-fit spread: the s5 fit refitted with two more fit seeds, on the same observations
    const spread: number[][] = [];
    if (k - LO < S6_CONFIG.spreadSets && arms.s5.opts) {
      const base = models.get(arms.s5.key)!;
      for (const add of [101, 202]) {
        const res = fitAll(est, obs, { ...arms.s5.opts, seed: 11 + add });
        const re = engineModel(cloneModel(res.model));
        spread.push(targetErrors(base, re, targets, seed + 5));
      }
    }
    runs.push({
      k,
      seed,
      seconds: {
        obs: (tObs - t0) / 1000,
        coverage: (tCov - tObs) / 1000,
        fits: (tFit - tCov) / 1000,
        total: (Date.now() - t0) / 1000,
      },
      thetaTrue: truth.filaments.map((f) => f.mut.map(Math.log)),
      thetaEst: est.filaments.map((f) => f.mut.map(Math.log)),
      legacy: compact(legacy),
      s5: compact(s5),
      armKeys: Object.fromEntries(
        Object.entries(arms).map(([a, v]) => [a, v.key]),
      ),
      thetaFit: Object.fromEntries(
        [...fitted].map(([key, v]) => [
          key,
          { theta: v.theta, seconds: v.seconds },
        ]),
      ),
      de,
      spread,
    });
    process.stderr.write(
      `${FIX} ${ARM} k ${k}: ${(Date.now() - t0) / 1000} s\n`,
    );
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, `s6_${FIX}_${ARM}_${LO}-${HI}.json`),
    JSON.stringify({
      fixture: FIX,
      arm: ARM,
      config: { ...S6_CONFIG, seedOf: undefined },
      targets: targets.map((t, i) => ({ ...t, class: classes[i] })),
      dark: est.dark ?? [],
      white: est.white ?? [],
      runs,
    }),
  );
}, 21_600_000);
