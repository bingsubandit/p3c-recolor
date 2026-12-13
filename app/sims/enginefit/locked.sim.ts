import { it } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fitAll, type Observation } from '../../src/lib/lightmodel/calibrate';
import { fitAll as fitAllV1 } from './legacyCalibrate';
import { predict, type Model } from '../../src/lib/lightmodel/model';
import {
  engineModel,
  engineObs,
  engineRgb,
} from '../../src/lib/lightmodel/engine';
import {
  BUILTIN_HEXES,
  BUILTIN_TDS,
  uncalibratedModel,
} from '../../scripts/benchLib';
import {
  deltaE00,
  labToLin,
  linToLab,
  type Lab,
  type RGB,
} from '../../src/lib/color';

// Locked sets scored through the USER calibration path, old (v1 fit, v1 prediction) against new (engine fit, engine
// prediction at 90 degrees), same data and same start. ARM=old|new. SET=ledger: fit on the model test print (28
// swatches at 90 degrees, overhead photo, white nub x0.85) from the hex+TD prior, predict the calibration check print
// (11 unseen mixes, both normalisations); the model test print itself and the quick-black print are in-sample or
// partly so and are listed as such. SET=prusa-holdout FOLD=k: the benchmark's 4-fold CV on Prusa's 15-filament
// holdout (fit on the other three folds from the legacy 14/TD start, predict fold k). Predictions use 20000 photons
// and seed 7 on both arms, as bench.py does. Nothing here was chosen on these sets.
const OUT =
  process.env.SIM_OUT ?? '/tmp/claude-0/s/258095967343/scratchpad/ef_out';
mkdirSync(OUT, { recursive: true });
const data = JSON.parse(
  readFileSync(
    process.env.LOCKED ?? new URL('./locked.json', import.meta.url).pathname,
    'utf8',
  ),
);
const arm = process.env.ARM ?? 'new';
const set = process.env.SET ?? 'ledger';
const PH = 20000;
const APP_V1 = {
  photons: 3000,
  rounds: 2,
  invertIters: 14,
  finalPhotons: 6000,
};
// SEARCH (coord | lm | multistart | cmaes, with LMROUNDS/LMITERS for lm) picks the fit search of the new arm; the
// fit-search step compares ARM=new SEARCH=coord (the old search) with the chosen one on the engine fit and engine prediction
const searchOpts = {
  ...(process.env.SEARCH ? { search: process.env.SEARCH } : {}),
  ...(process.env.LMROUNDS ? { lmRounds: Number(process.env.LMROUNDS) } : {}),
  ...(process.env.LMITERS ? { lmIters: Number(process.env.LMITERS) } : {}),
};
const fit = (m: Model, obs: Observation[]) =>
  arm === 'new'
    ? fitAll(m, obs, { rounds: 2, ...(searchOpts as object) })
    : fitAllV1(m, obs, APP_V1);
const pred = (m: Model, slots: number[], ratios: number[]): RGB => {
  if (arm === 'old') return predict(m, slots, ratios, 90, PH, 7) as RGB;
  const em = engineModel(m);
  return engineRgb(em, engineObs(em, slots, ratios), PH, 7).value;
};
const q = (v: number[], x: number) =>
  [...v].sort((a, b) => a - b)[
    Math.min(v.length - 1, Math.floor(x * v.length))
  ];
it('locked', () => {
  const res: Record<string, unknown> = { arm, set };
  if (set === 'ledger') {
    const train = data['ledger-model-test'].rows;
    const obs: Observation[] = train.map((r: any) => ({
      slots: r.comps,
      ratios: r.ratios,
      angle: 90,
      measuredLin: labToLin(r.lab as Lab) as RGB,
    }));
    const start = uncalibratedModel(BUILTIN_HEXES, {
      td: BUILTIN_TDS,
      photons: 3000,
      iters: 14,
      seed: 7,
    });
    const t0 = Date.now();
    const r = fit(start, obs);
    res.fitSeconds = (Date.now() - t0) / 1000;
    for (const name of [
      'ledger-check-print',
      'ledger-check-print-paperK',
      'ledger-model-test',
      'ledger-quick-black',
    ]) {
      const des = data[name].rows.map((x: any) =>
        deltaE00(x.lab, linToLab(pred(r.model, x.comps, x.ratios))),
      );
      res[name] = {
        n: des.length,
        median: q(des, 0.5),
        p90: q(des, 0.9),
        mean: des.reduce((a: number, b: number) => a + b, 0) / des.length,
        des,
      };
    }
    // the same predictions from the unfitted prior, for scale
    const des0 = data['ledger-check-print'].rows.map((x: any) =>
      deltaE00(x.lab, linToLab(pred(start, x.comps, x.ratios))),
    );
    res.priorCheck = { median: q(des0, 0.5), p90: q(des0, 0.9) };
  } else {
    const s = data[set];
    const k = Number(process.env.FOLD ?? 0);
    const hexes: string[] = [
      ...new Set(s.rows.flatMap((r: any) => r.hex)),
    ] as string[];
    const tds = hexes.map((h) => s.td[h]);
    const start = uncalibratedModel(hexes, {
      rule: 'legacy',
      td: tds,
      level: 1,
      cap: 0.97,
      photons: 30000,
      iters: 14,
      seed: 7,
    });
    const test = new Set<number>(s.folds[k]);
    const trainIdx = s.rows
      .map((_: unknown, i: number) => i)
      .filter((i: number) => !test.has(i));
    const slotsOf = (r: any) => r.hex.map((h: string) => hexes.indexOf(h));
    const obs: Observation[] = trainIdx.map((i: number) => ({
      slots: slotsOf(s.rows[i]),
      ratios: s.rows[i].ratios,
      angle: 90,
      measuredLin: labToLin(s.rows[i].lab as Lab) as RGB,
    }));
    const t0 = Date.now();
    const r = fit(start, obs);
    res.fitSeconds = (Date.now() - t0) / 1000;
    const des = [...test].map((i) =>
      deltaE00(
        s.rows[i].lab,
        linToLab(pred(r.model, slotsOf(s.rows[i]), s.rows[i].ratios)),
      ),
    );
    res.fold = { k, n: des.length, des, ids: [...test] };
  }
  writeFileSync(
    `${OUT}/locked_${arm}_${process.env.SEARCH ?? 'coord'}${process.env.LMROUNDS ?? ''}_${set}_${process.env.FOLD ?? 'x'}.json`,
    JSON.stringify(res),
  );
  console.log(JSON.stringify(res).slice(0, 600));
}, 21600000);
