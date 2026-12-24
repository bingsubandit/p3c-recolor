import { it } from 'vitest';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import modelJson from '../../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import tableJson from '../../tests/fixtures/historical/recipes.json' with { type: 'json' };
import {
  modelFromJson,
  cloneModel,
  type ModelJson,
  type Model,
} from '../../src/lib/lightmodel/model';
import { fitAll, type Observation } from '../../src/lib/lightmodel/calibrate';
import { fitAll as fitAllV1 } from './legacyCalibrate';
import { planCard } from '../../src/lib/calibration/card';
import {
  engineModel,
  engineObs,
  engineRgb,
} from '../../src/lib/lightmodel/engine';
import { modelFromSet, BUILTIN_SET } from '../../src/lib/filaments';
import { deltaE00, linToLab, labToLin, type RGB } from '../../src/lib/color';

// Q4 synthetic user-fit test. Truth = the shipped model on the engine; 18 card nubs at 90 degrees from the truth at
// 200k photons; optional photo noise of PHOTO dE00 (isotropic Lab, rms magnitude PHOTO) from a fixed generator.
// SEARCH=coord|lm|multistart|cmaes selects the fit search (calibrate.ts; project/research/fit-search-selection-2026-12.md).
// ENGINE=0: legacy v1 fit with the app's former settings; ENGINE=1: the engine fit with its planned photons.
// START=x125: truth mu_t x 1.25; START=prior: the hex + TD pre-calibration of the built-in set.
// SEEDS fit seeds on the same observations (fit-to-fit = MC only); PHOTO_REAL realisations of the photo noise
// (fit-to-truth then includes the photo noise).
// lmeb pre-declaration (project/research/lmeb-predeclaration-2026-12.md), run C: SEED0 (default 11) is the first fit seed
// (fit seeds SEED0 + 101 s); ALPHA="a0,a1,a2" the alpha_c of the lmeb prior; ANCHORED=1 the descriptive anchored arm
// (ESS logged). Every fit is also evaluated at evaluation seed 10 (the evaluation-noise floor, `floor` in the JSON),
// and the JSON holds per-realisation fit-to-truth arrays (`perReal`) and fit times (`times`).
const OUT =
  process.env.SIM_OUT ?? '/tmp/claude-0/s/258095967343/scratchpad/ef_out';
mkdirSync(OUT, { recursive: true });
const tag =
  `${process.env.SEARCH ?? 'coord'}${process.env.LMROUNDS ?? ''}${process.env.LMITERS ?? ''}_x${process.env.REAL0 ?? 0}_t${process.env.TAU ?? ''}_r${process.env.ROUNDS ?? ''}_` +
  `${process.env.ENGINE ?? 1}_${process.env.START ?? 'x125'}_${process.env.PHOTO ?? 0}`;
const log = (...a: unknown[]) => {
  const t = a.map(String).join(' ');
  console.log(t);
  appendFileSync(`${OUT}/e5_${tag}.txt`, t + '\n');
};
function gauss(rng: () => number) {
  return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
}
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
it('e5', () => {
  const useEngine = (process.env.ENGINE ?? '1') === '1';
  const photo = Number(process.env.PHOTO ?? 0);
  const K = Number(process.env.SEEDS ?? 5);
  const R = Number(process.env.PHOTO_REAL ?? (photo > 0 ? 3 : 1));
  const truth = modelFromJson(modelJson as unknown as ModelJson);
  const mt = engineModel(truth);
  const plan = planCard([1, 2, 3, 4, 5]);
  const clean = plan.nubs.map((n: any) => {
    const slots = n.recipe.slots.map((s: number) => s - 1);
    return {
      slots,
      ratios: [...n.recipe.ratios] as number[],
      lin: engineRgb(mt, engineObs(mt, slots, n.recipe.ratios), 200000, 3)
        .value,
    };
  });
  const mkObs = (real: number): Observation[] => {
    const rng = lcg(1234 + 77 * real);
    return clean.map((c) => {
      let lin = c.lin;
      if (photo > 0) {
        const lab = linToLab(c.lin);
        const s = photo / Math.sqrt(3);
        lin = labToLin([
          lab[0] + s * gauss(rng),
          lab[1] + s * gauss(rng),
          lab[2] + s * gauss(rng),
        ]) as RGB;
      }
      return { slots: c.slots, ratios: c.ratios, angle: 90, measuredLin: lin };
    });
  };
  let start: Model;
  if (process.env.START === 'prior') start = modelFromSet(BUILTIN_SET);
  else {
    start = cloneModel(truth);
    for (const f of start.filaments) f.mut = f.mut.map((x) => x * 1.25) as RGB;
  }
  const recs = (tableJson as any).recipes.filter(
    (_: any, i: number) => i % Number(process.env.EVERY ?? 48) === 0,
  );
  const ev = (m: Model, evSeed = 9) => {
    const em = engineModel(m);
    return recs.map((e: any) => {
      const c = e.c.map((x: number) => x - 1);
      return engineRgb(
        em,
        engineObs(em, c, e.r),
        Number(process.env.EVPH ?? 30000),
        evSeed,
      ).value;
    });
  };
  const trp = ev(truth);
  const q = (v: number[], x: number) =>
    [...v].sort((a, b) => a - b)[Math.floor(x * v.length)];
  const de = (a: RGB[], b: RGB[]) =>
    a.map((p, k) => deltaE00(linToLab(p), linToLab(b[k])));
  const appOpts = useEngine
    ? {}
    : { photons: 3000, rounds: 2, invertIters: 14, finalPhotons: 6000 };
  const allVt: number[] = [],
    allPair: number[] = [];
  const cvs: string[] = [];
  const perReal: { real: number; vt: number[]; pair: number[] }[] = [];
  const floor: number[] = [];
  const times: number[] = [];
  const essLog: unknown[] = [];
  const real0 = Number(process.env.REAL0 ?? 0);
  for (let real = real0; real < real0 + R; real++) {
    const obs = mkObs(real);
    const fits: Model[] = [];
    const preds: RGB[][] = [];
    for (let s = 0; s < K; s++) {
      const t0 = Date.now();
      const o = {
        ...appOpts,
        seed: Number(process.env.SEED0 ?? 11) + 101 * s,
        ...(process.env.ALPHA
          ? { alpha: process.env.ALPHA.split(',').map(Number) }
          : {}),
        ...(process.env.ANCHORED === '1' ? { anchored: true } : {}),
        ...(useEngine
          ? {
              rounds: Number(process.env.ROUNDS ?? 2),
              ...(process.env.SEARCH ? { search: process.env.SEARCH } : {}),
              ...(process.env.LMROUNDS
                ? { lmRounds: Number(process.env.LMROUNDS) }
                : {}),
              ...(process.env.LMITERS
                ? { lmIters: Number(process.env.LMITERS) }
                : {}),
              ...(process.env.TAU ? { mcTarget: Number(process.env.TAU) } : {}),
            }
          : {}),
      };
      const r = (useEngine ? fitAll : fitAllV1)(start, obs, o as any);
      fits.push(r.model);
      times.push((Date.now() - t0) / 1000);
      preds.push(ev(r.model));
      floor.push(...de(preds[preds.length - 1], ev(r.model, 10)));
      if ((r as any).ess) {
        essLog.push({ real, seed: s, ...(r as any).ess });
        log(' ESS', JSON.stringify((r as any).ess));
      }
      log(
        `real ${real} seed ${s} ${((Date.now() - t0) / 1000).toFixed(0)} s steps ${(r as any).steps ?? '-'} train dE00 median before/after`,
        [...r.before].sort((a, b) => a - b)[r.before.length >> 1].toFixed(2),
        [...r.after].sort((a, b) => a - b)[r.after.length >> 1].toFixed(2),
      );
    }
    const vt: number[] = [],
      pair: number[] = [];
    for (let i = 0; i < K; i++) {
      vt.push(...de(preds[i], trp));
      for (let j = i + 1; j < K; j++) pair.push(...de(preds[i], preds[j]));
    }
    perReal.push({ real, vt, pair });
    allVt.push(...vt);
    allPair.push(...pair);
    const cv = (k: 'mut' | 'alb') =>
      truth.filaments
        .map((_, f) =>
          [0, 1, 2]
            .map((c) => {
              const v = fits.map((m) => m.filaments[f][k][c]);
              const mu = v.reduce((a, b) => a + b) / v.length;
              return (
                (100 *
                  Math.sqrt(
                    v.reduce((a, b) => a + (b - mu) ** 2, 0) / (v.length - 1),
                  )) /
                mu
              ).toFixed(0);
            })
            .join(','),
        )
        .join(' | ');
    log(
      `real ${real}: fit-to-fit median ${q(pair, 0.5).toFixed(2)} p90 ${q(pair, 0.9).toFixed(2)}; fit-to-truth median ${q(vt, 0.5).toFixed(2)} p90 ${q(vt, 0.9).toFixed(2)}`,
    );
    log(` CV% mut ${cv('mut')}`);
    log(` CV% alb ${cv('alb')}`);
    log(
      ' mut',
      fits[0].filaments
        .map((f) => f.mut.map((x) => x.toFixed(2)).join(','))
        .join(' | '),
      'truth',
      truth.filaments
        .map((f) => f.mut.map((x) => x.toFixed(2)).join(','))
        .join(' | '),
    );
  }
  writeFileSync(
    `${OUT}/e5_${tag}.json`,
    JSON.stringify({ allVt, allPair, perReal, floor, times, essLog }),
  );
  log(
    `ALL ${tag}: fit-to-fit median ${q(allPair, 0.5).toFixed(2)} p90 ${q(allPair, 0.9).toFixed(2)}; fit-to-truth median ${q(allVt, 0.5).toFixed(2)} p90 ${q(allVt, 0.9).toFixed(2)}`,
  );
}, 21600000);
