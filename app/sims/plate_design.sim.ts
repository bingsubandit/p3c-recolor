// Plate v3 unit and recipe design study (project/research/plate-v3-unit-design.md).
// env DESIGN = a | b | b' | c | d | e' | f (= f18) | f16 (= f16-A'), RESCORE = 1 for the confirmatory re-score, TRUTH = 1..7 (1-6: seeds 11-16; 7: misspecified, g = 0.3), BLACK = physical | patch,
// RUN_RUN = fit (default: fit, then score held-out recipes against the truth) | sd (linearised predictive sd of the held-out
// colours from a pair of 64000-photon Jacobians), SMOKE = 1 for a small end-to-end check.
// Every result is printed as one `RESULT {json}` line (artifact downloads are blocked here) and also written to $SIM_OUT.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { deltaE00, linToLab } from '../src/lib/color';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import { priorModel, simulateObs } from '../tests/helpers/simObsV3';
import { Engine, DEFAULT_PHOTONS } from '../src/lib/calibration/fitv2/engine';
import { runFitV2 } from '../src/lib/calibration/fitv2/run';
import {
  buildLayout,
  startVector,
  unconstrained,
  dNatural,
  priorTerm,
} from '../src/lib/calibration/fitv2/params';
import { crossNormal, invertSPD } from '../src/lib/calibration/fitv2/lm';
import { nodeWorkerPool } from '../src/lib/calibration/fitv2/nodepool';
import {
  DESIGNS,
  designPlan,
  heldOutRecipes,
  keepObs,
  makeTruth,
  scoreGeometries,
  type Design,
} from './plateDesignLib';

// DESIGN names without the prime also work (bp = b', ep = e')
const DESIGN = (process.env.DESIGN ?? 'a')
  .replace(/^([be])p$/, "$1'")
  .replace(/^f18$/, 'f') as Design;
const TRUTH = Number(process.env.TRUTH ?? 1);
const BLACK = (process.env.BLACK ?? 'physical') as 'physical' | 'patch';
const RUN_MODE = process.env.RUN ?? 'fit';
const SMOKE = !!process.env.SMOKE;
// RESCORE=1: confirmatory re-score (README "Confirmatory re-score"): truth seeds 17-23, new held-out recipes, new
// scoring seeds, 64000 photons for the simulated observations and the scored predictions.
const RESCORE = !!process.env.RESCORE;
const OBS_PHOTONS = RESCORE ? 64000 : 8000;
const SCORE_PHOTONS = RESCORE ? 64000 : 40000;
const OUT = process.env.SIM_OUT ?? 'scratch_tmp';
const emit = (o: object) => {
  const s = `RESULT ${JSON.stringify(o)}`;
  console.log(s);
  try {
    appendFileSync(`${OUT}/results.log`, s + '\n');
  } catch {
    /* no output directory */
  }
};
const q = (v: number[], p: number) => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const med = (v: number[]) => q(v, 0.5);
const r3 = (v: number) => Math.round(v * 1000) / 1000;

const NU = {
  gain: { F: [1.05, 1, 0.95], T: [1, 1.02, 0.98] },
  offset: { F: [0.004, 0.003, 0.002] },
} as any;

function setup() {
  if (!DESIGNS.includes(DESIGN)) throw new Error(`bad DESIGN ${DESIGN}`);
  const prior = priorModel();
  const truth = makeTruth(prior, TRUTH, RESCORE);
  const plan = designPlan(DESIGN);
  const sim = simulateObs({
    plan,
    truth,
    photons: SMOKE ? 2000 : OBS_PHOTONS,
    noise: 0.004,
    nuisance: NU,
    seed: (RESCORE ? 200 : 100) + TRUTH,
  });
  const fitObs = sim.obs.filter((o) => keepObs(DESIGN, o));
  let held = heldOutRecipes(RESCORE);
  if (SMOKE) held = held.filter((_, i) => i % 20 === 0);
  const items = held.flatMap((h) =>
    scoreGeometries(truth, h.recipe).map((g) => ({ ...h, ...g })),
  );
  return { prior, truth, plan, sim, fitObs, items };
}

const tag = () => ({
  design: DESIGN,
  truth: TRUTH,
  black: BLACK,
  smoke: SMOKE,
  rescore: RESCORE,
});
const byClass = <T extends { cls: string; kind: string }>(
  items: T[],
  v: number[],
) => {
  const out: Record<string, { med: number; p90: number }> = {};
  for (const [name, f] of Object.entries({
    wall: (i: T) => i.kind === 'wall',
    top: (i: T) => i.kind === 'top',
    random: (i: T) => i.cls === 'random',
    pastel: (i: T) => i.cls === 'pastel',
    dark: (i: T) => i.cls === 'dark',
  })) {
    const x = v.filter((_, k) => f(items[k]));
    out[name] = { med: r3(med(x)), p90: r3(q(x, 0.9)) };
  }
  return out;
};

if (RUN_MODE === 'fit')
  it(`fit ${DESIGN} truth ${TRUTH}`, async () => {
    const t0 = Date.now();
    const { prior, truth, plan, fitObs, items } = setup();
    const kinds: Record<string, number> = {};
    fitObs.forEach((o) => (kinds[o.feature] = (kinds[o.feature] ?? 0) + 1));
    console.log(
      `design ${DESIGN}: ${plan.units.length} units, ${fitObs.length} observations`,
      JSON.stringify(kinds),
    );
    const res = await runFitV2(prior, fitObs, {
      free: [0, 1, 2, 3, 4],
      blackModel: BLACK,
      raw: { F: true, T: true },
      photons: SMOKE ? 1000 : DEFAULT_PHOTONS,
      ...(SMOKE ? { maxIter: 2 } : {}),
      workers: 4,
    });
    const tFit = Date.now();
    const at = (m: ModelV2, it_: (typeof items)[number], seed: number) =>
      linToLab(
        predictObs(m, it_.recipe, it_.geometry, {
          photons: SMOKE ? 4000 : SCORE_PHOTONS,
          seed,
        }).value,
      );
    const seeds = RESCORE ? [199, 200] : [99, 100];
    const de = seeds.map((s) =>
      items.map((x) => deltaE00(at(res.model, x, s), at(truth, x, s))),
    );
    // MC floor: truth against itself at the two scoring seeds
    const floor = items.map((x) =>
      deltaE00(at(truth, x, seeds[0]), at(truth, x, seeds[1])),
    );
    const mean2 = de[0].map((v, i) => (v + de[1][i]) / 2);
    const keyErr = (k: string) => res.params?.[k] ?? NaN;
    emit({
      ...tag(),
      nObs: fitObs.length,
      nHeld: items.length,
      med: r3((med(de[0]) + med(de[1])) / 2),
      p90: r3((q(de[0], 0.9) + q(de[1], 0.9)) / 2),
      medSeeds: de.map((d) => r3(med(d))),
      p90Seeds: de.map((d) => r3(q(d, 0.9))),
      mean: r3(mean2.reduce((a, b) => a + b, 0) / mean2.length),
      floor: r3(med(floor)),
      floorP90: r3(q(floor, 0.9)),
      classes: byClass(items, mean2),
      fitResidualMed: r3(med(res.residuals.map((r) => r.dE00))),
      iterations: res.iterations,
      converged: res.converged,
      warnings: res.warnings.length,
      blackFit: res.model.black ?? null,
      blackTruth: truth.black,
      mutRatioMed: r3(
        med(
          Object.keys(res.params ?? {})
            .filter((k) => k.startsWith('mut:'))
            .map(
              (k) =>
                keyErr(k) /
                truth.filaments[Number(k.split(':')[1])].mut[
                  Number(k.split(':')[2])
                ],
            ),
        ),
      ),
      fitSec: Math.round((tFit - t0) / 1000),
      totalSec: Math.round((Date.now() - t0) / 1000),
    });
  }, 21_600_000);

// Linearised predictive sd of the held-out colours (Lab) at the truth: posterior covariance of the parameters from the
// cross product of two independent Jacobians (cancels the Monte Carlo noise of J'J), pushed through held-out gradients.
if (RUN_MODE === 'sd')
  it(`sd ${DESIGN} truth ${TRUTH}`, async () => {
    const t0 = Date.now();
    const PH = SMOKE ? 2000 : Number(process.env.PH ?? 64000);
    const { prior, truth, fitObs, items } = setup();
    const lay = buildLayout(prior, fitObs, {
      blackModel: BLACK,
      raw: { F: true, T: true },
      free: [0, 1, 2, 3, 4],
    });
    const n = lay.defs.length;
    const eng = new Engine(prior, fitObs, lay);
    const xt = Float64Array.from(startVector(lay));
    lay.defs.forEach((d, j) => {
      const [, a, b] = d.key.split(':');
      let v: number | undefined;
      if (d.kind === 'mut') v = truth.filaments[d.filament!].mut[d.channel];
      else if (d.kind === 'alb')
        v = truth.filaments[d.filament!].alb[d.channel];
      else if (d.kind === 'ri') v = truth.ri;
      else if (d.kind === 'gain') v = NU.gain[a[0]]?.[Number(b)] ?? 1;
      else if (d.kind === 'offset') v = NU.offset[a[0]]?.[Number(b)] ?? 0;
      else if (d.kind === 'paper') v = 0.9;
      else if (d.kind === 'black') v = truth.black![d.key as 'dK'];
      if (v !== undefined) xt[j] = unconstrained(d, v);
    });
    const m = eng.m;
    const pool = await nodeWorkerPool(4);
    const run = async (off: number) => {
      const g = eng.evaluate(xt, PH, off, true);
      let s = g.next();
      while (!s.done) s = g.next(await pool.run(s.value));
      return s.value;
    };
    const Ja = (await run(11)).J,
      Jb = (await run(12)).J;
    pool.close();
    const nObs = fitObs.length;
    const wData = new Float64Array(m).fill(1);
    for (let i = 3 * nObs; i < 3 * nObs + n; i++) wData[i] = 0;
    const D = crossNormal(Ja, Jb, m, n, [m, m], wData);
    const priorInfo = lay.defs.map((d, j) => priorTerm(d, xt[j]).dr ** 2);
    // per-photo nuisance columns stay separate (the fit has one set per piece and photo type)
    const H = Float64Array.from(D);
    for (let j = 0; j < n; j++) H[j * n + j] += priorInfo[j];
    const S = invertSPD(H, n);
    const tJ = Date.now();
    // held-out subset (every third recipe): d Lab / d params
    const sub = items.filter((_, i) => SMOKE || Math.floor(i / 2) % 3 === 0);
    const labJ = (v: number[]) => {
      const l0 = linToLab(v as any);
      return [0, 1, 2].map((c) => {
        const w = [...v] as any;
        w[c] += 1e-5;
        const l = linToLab(w);
        return [0, 1, 2].map((k) => (l[k] - l0[k]) / 1e-5);
      });
    };
    const sds = sub.map((x) => {
      const p = predictObs(truth, x.recipe, x.geometry, {
        photons: SMOKE ? 4000 : 40000,
        seed: 99,
        grad: true,
      });
      const G = [0, 1, 2].map((c) =>
        lay.defs.map((d, j) => {
          const t: any = p.grad![c];
          let dv = 0;
          if (d.kind === 'mut' || d.kind === 'alb')
            dv = d.channel === c ? (t[d.gradKey] ?? 0) : 0;
          else if (
            d.kind === 'g' ||
            d.kind === 'ri' ||
            d.kind === 'rback' ||
            d.kind === 'black'
          )
            dv = t[d.gradKey] ?? 0;
          return dv * dNatural(d, xt[j]);
        }),
      );
      const dL = labJ(p.value as number[]);
      let tr = 0;
      for (let k = 0; k < 3; k++) {
        const row = lay.defs.map((_, j) =>
          [0, 1, 2].reduce((s, c) => s + dL[c][k] * G[c][j], 0),
        );
        for (let a = 0; a < n; a++)
          for (let b = 0; b < n; b++) tr += row[a] * S[a * n + b] * row[b];
      }
      return Math.sqrt(Math.max(tr, 0));
    });
    emit({
      ...tag(),
      mode: 'sd',
      photons: PH,
      nObs,
      nParams: n,
      nItems: sub.length,
      sdMed: r3(med(sds)),
      sdMean: r3(sds.reduce((a, b) => a + b, 0) / sds.length),
      sdP90: r3(q(sds, 0.9)),
      classes: byClass(sub, sds),
      jacSec: Math.round((tJ - t0) / 1000),
      totalSec: Math.round((Date.now() - t0) / 1000),
    });
  }, 21_600_000);
