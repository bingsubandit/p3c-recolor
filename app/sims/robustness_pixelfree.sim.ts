// Stage S2 of the lighting/phone robustness study: pixel-free perturbation battery on the STORED IMG_2751
// medians. Variant: FACTOR=gate|gamma|scurve|toe|exposure|wb|p3|badphone (one job each; see sims/README.md).
// IMG_2751 is only a fit input; no locked set is read. Output: $SIM_OUT/<FACTOR>.json and .txt.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { deltaE00, linToLab } from '../src/lib/color';
import {
  chain,
  deltaTable,
  exposure,
  gamma,
  identity,
  loadSwatches,
  observations,
  opticsDiff,
  p3Decode,
  predictAll,
  quantile,
  randomRecipes,
  runFit,
  sCurve,
  shipped,
  toe,
  whiteBalance,
  type NormKind,
  type Perturb,
} from './robustnessLib';

const FACTOR = process.env.FACTOR ?? 'gate';
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');
const FIT_PHOTONS = Number(process.env.FIT_PHOTONS ?? 4000);
const PRED_PHOTONS = Number(process.env.PRED_PHOTONS ?? 20000);
const SEED = Number(process.env.SEED ?? 11);
const NORM = (process.env.NORM ?? 'white') as NormKind;
const REF_SEED = 11;
const NOISE_SEEDS = [21, 22, 23, 24, 25];
const ANGLES = [90, 10]; // 90 = wall, 10 = top face (the model's flattest baked angle)

interface Case {
  name: string;
  size: string;
  p: Perturb;
}
const cases = (): Case[] => {
  const c = (name: string, size: string, p: Perturb) => ({ name, size, p });
  switch (FACTOR) {
    case 'gamma':
      return [0.85, 0.92, 1.08, 1.15].map((g) =>
        c('gamma', String(g), gamma(g)),
      );
    case 'scurve':
      return [-0.4, -0.2, 0.2, 0.4].map((a) =>
        c('scurve', String(a), sCurve(a)),
      );
    case 'toe':
      return [-10, -5, -2, 2, 5, 10].map((d) => c('toe', `${d} DN`, toe(d)));
    case 'exposure':
      return [-1, -0.5, -0.25, 0.25, 0.5, 1].map((e) =>
        c('exposure', `${e} EV`, exposure(e)),
      );
    case 'wb':
      return [-10, -5, -1, 1, 5, 10].map((d) =>
        c('wb', `${d} deg`, whiteBalance(d)),
      );
    case 'p3':
      return [c('p3', 'P3->sRGB matrix', p3Decode)];
    case 'badphone':
      return [
        c(
          'badphone',
          'wb 5 + 0.5 EV + S 0.3 + gamma 1.1 + lift 5',
          chain(
            whiteBalance(5),
            exposure(0.5),
            sCurve(0.3),
            gamma(1.1),
            toe(5),
          ),
        ),
      ];
    default:
      return [];
  }
};

const f2 = (x: number) => x.toFixed(2);
const f3 = (x: number) => x.toFixed(3);

it(`robustness pixel-free: ${FACTOR}`, () => {
  mkdirSync(OUT, { recursive: true });
  const sw = loadSwatches();
  const recipes = randomRecipes(500);
  const start = shipped();
  const fo = { photons: FIT_PHOTONS };
  const t0 = Date.now();
  const log: string[] = [];
  const say = (s: string) => {
    console.log(s);
    log.push(s);
  };
  const norms: NormKind[] = [NORM];
  const result: Record<string, unknown> = { FACTOR, FIT_PHOTONS, PRED_PHOTONS };

  if (FACTOR === 'gate') {
    const obs = observations(sw, identity, 'white');
    say(`observations: ${obs.length}`);
    const ref = runFit(start, obs, REF_SEED, fo);
    const pRef = predictAll(ref, recipes, ANGLES, PRED_PHOTONS);
    const pShip = predictAll(start, recipes, ANGLES, PRED_PHOTONS);
    const vsShip = deltaTable(pRef, pShip);
    say(`[${((Date.now() - t0) / 1000) | 0}s] ref fit seed ${REF_SEED} done`);
    const stats = (t: number[][]) =>
      t
        .map((r) => `med ${f2(quantile(r, 0.5))} p90 ${f2(quantile(r, 0.9))}`)
        .join(' | ');
    say(
      `refit(seed ${REF_SEED}) vs shipped model_cone.json: pred dE00 (wall | top): ${stats(vsShip)}`,
    );
    const seeds: Record<string, unknown> = {};
    NOISE_SEEDS.forEach((s) => {
      const m = runFit(start, obs, s, fo);
      const d = deltaTable(predictAll(m, recipes, ANGLES, PRED_PHOTONS), pRef);
      const dShip = deltaTable(
        predictAll(m, recipes, ANGLES, PRED_PHOTONS),
        pShip,
      );
      say(`seed ${s} vs ref seed: ${stats(d)}; vs shipped: ${stats(dShip)}`);
      seeds[s] = {
        vsRef: d.map((r) => [quantile(r, 0.5), quantile(r, 0.9)]),
        vsShipped: dShip.map((r) => [quantile(r, 0.5), quantile(r, 0.9)]),
        optics: opticsDiff(m, ref),
      };
    });
    say(
      'optics, refit(ref seed) vs shipped: dlogMut / dAlb per filament (C M Y K W), channels r g b',
    );
    opticsDiff(ref, start).forEach((o, i) =>
      say(
        `  F${i} dlogMut ${o.dlogMut.map(f3).join(' ')}  dAlb ${o.dAlb.map(f3).join(' ')}`,
      ),
    );
    result.gate = {
      vsShipped: vsShip.map((r) => [quantile(r, 0.5), quantile(r, 0.9)]),
      seeds,
      opticsRefVsShipped: opticsDiff(ref, start),
    };
    result.ref = ref;
  } else {
    const obs0 = observations(sw, identity, NORM);
    const ref = runFit(start, obs0, SEED, fo); // paired: reference and perturbed fits share the seed
    const pRef = predictAll(ref, recipes, ANGLES, PRED_PHOTONS);
    const rows: unknown[] = [];
    for (const k of cases())
      for (const norm of norms) {
        const obs = observations(sw, k.p, norm);
        // how far the normalised observations moved (before any fit)
        const base = observations(sw, identity, norm);
        const dIn = obs.map((o, i) =>
          deltaE00(linToLab(o.measuredLin), linToLab(base[i].measuredLin)),
        );
        const m = runFit(start, obs, SEED, fo);
        const d = deltaTable(
          predictAll(m, recipes, ANGLES, PRED_PHOTONS),
          pRef,
        );
        const od = opticsDiff(m, ref);
        const row = {
          factor: k.name,
          size: k.size,
          norm,
          inputMedian: quantile(dIn, 0.5),
          inputP90: quantile(dIn, 0.9),
          wall: [quantile(d[0], 0.5), quantile(d[0], 0.9)],
          top: [quantile(d[1], 0.5), quantile(d[1], 0.9)],
          optics: od,
        };
        rows.push(row);
        say(
          `${k.name} | ${k.size} | norm ${norm} | seed ${SEED} | input dE00 med ${f2(row.inputMedian)} p90 ${f2(row.inputP90)} | pred dE00 wall med ${f2(row.wall[0])} p90 ${f2(row.wall[1])} top med ${f2(row.top[0])} p90 ${f2(row.top[1])} | max|dlogMut| ${f2(Math.max(...od.flatMap((o) => o.dlogMut.map(Math.abs))))} max|dAlb| ${f3(Math.max(...od.flatMap((o) => o.dAlb.map(Math.abs))))} [${((Date.now() - t0) / 1000) | 0}s]`,
        );
      }
    result.rows = rows;
    result.ref = ref;
  }
  writeFileSync(
    resolve(OUT, `${FACTOR}-${NORM}-${SEED}.json`),
    JSON.stringify(result, null, 1),
  );
  writeFileSync(
    resolve(OUT, `${FACTOR}-${NORM}-${SEED}.txt`),
    log.join('\n') + '\n',
  );
});
