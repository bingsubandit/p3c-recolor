// Does the calibration card gain from a 50/50 cyan + yellow cell? Registered in project/research/card-cy-cell-prereg-2026-12.md.
// R0, R1: filament sets R0 to R1 - 1 (true strengths STRENGTHS[i mod 4]). One JSON per set in SIM_OUT, read by
// card_cy_analyse.py. Truths: `three` (three channels, the fit's own form), `spectral` (16 bands, assumed spectra of the
// sim-card-clip generator), `green` (spectral, and cyan absorbs more green the more yellow is mixed with it: the miss seen on job 1).
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import {
  calibratedArmDef,
  calibratedFitOptions,
  JOB1_FIT_SEEDS,
  mulberry32,
} from '../src/lib/benchmark/calibratedArm';
import { calibratedStart } from '../src/lib/benchmark/arms';
import { CARD_MIXES, hash53 } from '../src/lib/calibration/card';
import { MU_PRIOR_SD } from '../src/lib/calibration/cardCoverage';
import { deltaE00, labToLin, linToLab, type RGB } from '../src/lib/color';
import {
  BUILTIN_SET,
  WHITE_LEVEL,
  type FilamentSet,
} from '../src/lib/filaments';
import {
  fitAll,
  solveMonotone,
  type Observation,
} from '../src/lib/lightmodel/calibrate';
import {
  engineChannel,
  engineModel,
  engineObs,
  engineRgb,
} from '../src/lib/lightmodel/engine';
import { cloneModel, type Model } from '../src/lib/lightmodel/model';
import {
  CY,
  noiseSd,
  recKey,
  STRENGTHS,
  targets,
  type Rec,
} from './card_cy_lib';

const OUT = resolve(process.env.SIM_OUT ?? '/tmp/cy');
const TRUTH_PHOTONS = Number(process.env.TP ?? 10000);
const TRUTH_SEED = 20270311;
const SCORE_PHOTONS = 40000;
const SCORE_SEED = 20270312;
const U_MAX = 11.5;
const WHITE_R = 0.85;
const BLACK_R = 0.02;
/** ln of the green lost by cyan 35 + yellow 65 in the truth `green` */
const FAULT_LN = -0.3;
const GREEN = [500, 580];
/** the cell the swap removes: cyan 35, magenta 35, yellow 30 (card_cy_choose.sim.ts) */
const REMOVED = '1:0.35|2:0.35|3:0.30';
// ---- spectra and colour ------------------------------------------------------------------------------------------
const BANDS = Array.from({ length: 16 }, (_, b) => 400 + 20 * b);
/** D65 at BANDS */
const D65 = [
  82.75, 93.43, 104.86, 117.81, 115.92, 109.35, 104.79, 104.41, 100.0, 95.79,
  90.01, 87.7, 83.7, 80.21, 78.28, 71.61,
];
const TO_RGB = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.969266, 1.8760108, 0.041556],
  [0.0556434, -0.2040259, 1.0572252],
];
const WHITE_XYZ = [0.95047, 1.0, 1.08883];
const lobe = (x: number, a: number, m: number, s1: number, s2: number) => {
  const t = (x - m) / (x < m ? s1 : s2);
  return a * Math.exp(-0.5 * t * t);
};
/** CIE 1931 2 degree, multi-lobe fit (Wyman, Sloan and Shirley 2013), as in gamut_scope.py */
const CMF = BANDS.map((x) => [
  lobe(x, 1.056, 599.8, 37.9, 31.0) +
    lobe(x, 0.362, 442.0, 16.0, 26.7) +
    lobe(x, -0.065, 501.1, 20.4, 26.2),
  lobe(x, 0.821, 568.8, 46.9, 40.5) + lobe(x, 0.286, 530.9, 16.3, 31.1),
  lobe(x, 1.217, 437.0, 11.8, 36.0) + lobe(x, 0.681, 459.0, 26.0, 13.8),
]);
/** white-normalised linear sRGB of a reflectance per band, unclipped */
function toRgb(refl: number[]): RGB {
  const xyz = [0, 1, 2].map((k) => {
    let n = 0;
    let v = 0;
    BANDS.forEach((_, b) => {
      n += D65[b] * CMF[b][k];
      v += refl[b] * D65[b] * CMF[b][k];
    });
    return (WHITE_XYZ[k] * v) / n;
  });
  return TO_RGB.map((row) => row.reduce((s, m, k) => s + m * xyz[k], 0)) as RGB;
}

const uniforms = (key: string) =>
  mulberry32(parseInt(hash53(key).slice(-8), 16) >>> 0);
/** standard normals of a named stream (Box-Muller) */
function normals(key: string) {
  const u = uniforms(key);
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
const between = (u: () => number, a: number, b: number) => a + (b - a) * u();

const edge = (x: number, at: number, w: number) =>
  1 / (1 + Math.exp(-(x - at) / w));
type Shape = (u: () => number, w: number) => (x: number) => number;
const longPass =
  (a: number, b: number): Shape =>
  (u, w) => {
    const at = between(u, a, b);
    return (x) => edge(x, at, w);
  };
const shortPass =
  (a: number, b: number): Shape =>
  (u, w) => {
    const f = longPass(a, b)(u, w);
    return (x) => 1 - f(x);
  };
const bandPass =
  (lo: [number, number], hi: [number, number]): Shape =>
  (u, w) => {
    const a = between(u, ...lo);
    const b = between(u, ...hi);
    return (x) => edge(x, a, w) * (1 - edge(x, b, w));
  };
const bandStop =
  (lo: [number, number], hi: [number, number]): Shape =>
  (u, w) => {
    const f = bandPass(lo, hi)(u, w);
    return (x) => 1 - f(x);
  };
const SHAPES = [
  shortPass(560, 590), // cyan
  bandStop([490, 500], [580, 600]), // magenta
  longPass(490, 520), // yellow
];

const hexOf = (refl: number[]) =>
  '#' +
  toRgb(refl)
    .map((v) => {
      const x = Math.min(1, Math.max(0, v / WHITE_LEVEL));
      const e = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
      return Math.round(255 * e)
        .toString(16)
        .padStart(2, '0');
    })
    .join('');
const pure = (s: number): Rec => ({ slots: [s], ratios: [1] });
const zero = (r: Rec) => r.slots.map((s) => s - 1);
const floor5 = (v: readonly number[]) => v.map((q) => Math.max(1e-5, q)) as RGB;

function run(i: number) {
  const t0 = Date.now();
  const tick = (w: string) =>
    console.log('set', i, w, Math.round((Date.now() - t0) / 1000), 's');
  const seed = 8_600_000 + i;
  const [cs, ys] = STRENGTHS[i % STRENGTHS.length];
  const spectra = [0, 1, 2].map((s) => {
    const u = uniforms(`${seed}|spectrum|${s}`);
    const low = between(u, 0, 0.05);
    const width = between(u, 5, 20);
    const shape = SHAPES[s](u, width);
    return BANDS.map((x) => low + (WHITE_R - low) * shape(x));
  });
  spectra.push(
    BANDS.map(() => BLACK_R),
    BANDS.map(() => WHITE_R),
  );
  const set: FilamentSet = {
    id: `cy-${i}`,
    name: 'cy',
    filaments: BUILTIN_SET.filaments
      .slice(0, 5)
      .map((f, s) => ({
        slot: f.slot,
        name: f.name,
        hex: hexOf(spectra[s]),
        td: s < 3 ? 3 : s === 3 ? 0.6 : f.td,
      })),
  };
  const start = calibratedStart(set);
  const est = start.model;
  const mut = est.filaments.map((f, s) => {
    const z = normals(`${seed}|mu|${s}`);
    const knots = [z(), z(), z()].map((v) => 0.5 * v + [cs, 0, ys, 0, 0][s]);
    return BANDS.map((x) => {
      const t = Math.min(2, Math.max(0, (x - 450) / 100));
      const k = Math.min(1, Math.floor(t));
      return (
        f.mut[0] *
        Math.exp(
          MU_PRIOR_SD *
            (s > 2 ? 0 : knots[k] + (knots[k + 1] - knots[k]) * (t - k)),
        )
      );
    });
  });
  const em = engineModel(est);
  const invert = (
    m: ReturnType<typeof engineModel>,
    s: number,
    c: 0 | 1 | 2,
    goal: number,
  ) => {
    const o = engineObs(m, [s], [1]);
    const x = solveMonotone(
      (u) => {
        m.filaments[s].alb[c] = 1 - Math.exp(-u);
        return engineChannel(m, o, c, TRUTH_PHOTONS, TRUTH_SEED).value - goal;
      },
      3,
      0,
      U_MAX,
      () => 1e-4,
      30,
    );
    m.filaments[s].alb[c] = 1 - Math.exp(-x);
    return m.filaments[s].alb[c];
  };
  const alb = spectra.map((spec, s) =>
    BANDS.map((_, b) => {
      em.filaments[s].mut[0] = mut[s][b];
      return invert(em, s, 0, spec[b]);
    }),
  );
  /** one band of a wall; `kappa`: extra green absorption of cyan per share of yellow */
  const band = (r: Rec, b: number, kappa: number, photons = TRUTH_PHOTONS) => {
    const t = engineModel(est);
    const c = r.slots.indexOf(1),
      y = r.slots.indexOf(3);
    const share =
      c >= 0 && y >= 0 ? r.ratios[y] / (r.ratios[c] + r.ratios[y]) : 0;
    for (const s of zero(r)) {
      let mu = mut[s][b],
        a = alb[s][b];
      if (
        s === 0 &&
        kappa * share > 0 &&
        BANDS[b] >= GREEN[0] &&
        BANDS[b] <= GREEN[1]
      ) {
        const m2 = mu + mu * (1 - a) * kappa * share;
        a = (mu * a) / m2;
        mu = m2;
      }
      t.filaments[s].mut[0] = mu;
      t.filaments[s].alb[0] = a;
    }
    return engineChannel(
      t,
      engineObs(t, zero(r), r.ratios),
      0,
      photons,
      TRUTH_SEED,
    ).value;
  };
  const probe: Rec = { slots: [1, 3], ratios: [0.35, 0.65] };
  const gb = BANDS.flatMap((x, b) =>
    x >= GREEN[0] && x <= GREEN[1] ? [b] : [],
  );
  const green = (k: number) =>
    gb.reduce((s, b) => s + band(probe, b, k, 5000), 0);
  const g0 = green(0);
  let lo = -3,
    hi = 6;
  for (let n = 0; n < 12; n++) {
    const m = (lo + hi) / 2;
    if (Math.log(green(Math.exp(m)) / g0) > FAULT_LN) lo = m;
    else hi = m;
  }
  const kappa = Math.exp((lo + hi) / 2);
  tick('truth set up');
  const fault = Math.log(green(kappa) / g0);
  const memo = new Map<string, RGB>();
  const spectral =
    (k: number) =>
    (r: Rec): RGB => {
      const key = `${r.slots.includes(1) && r.slots.includes(3) ? k : 0}|${recKey(r)}`;
      if (!memo.has(key))
        memo.set(key, toRgb(BANDS.map((_, b) => band(r, b, k))));
      return memo.get(key)!;
    };
  // `three`: mu_t averaged over each channel's band, albedo from the solid's three-channel colour
  const resp = [0, 1, 2].map((c) =>
    BANDS.map((_, b) =>
      Math.max(
        0,
        D65[b] *
          TO_RGB[c].reduce((s, m, k) => s + m * CMF[b][k] * WHITE_XYZ[k], 0),
      ),
    ),
  );
  const three = engineModel(est);
  est.filaments.forEach((_, s) => {
    const goal = spectral(0)(pure(s + 1)).map((v) => Math.max(5e-4, v));
    for (const c of [0, 1, 2] as const) {
      three.filaments[s].mut[c] =
        mut[s].reduce((q, m, b) => q + m * resp[c][b], 0) /
        resp[c].reduce((q, v) => q + v, 0);
      invert(three, s, c, goal[c]);
    }
  });
  const worlds: Record<string, (r: Rec) => RGB> = {
    three: (r) =>
      engineRgb(
        three,
        engineObs(three, zero(r), r.ratios),
        TRUTH_PHOTONS,
        TRUTH_SEED,
      ).value,
    spectral: spectral(0),
    green: spectral(kappa),
  };
  const now: Rec[] = CARD_MIXES.map((m) => ({
    slots: m.map((x) => x[0]),
    ratios: m.map((x) => x[1] / 100),
  }));
  const cards: Record<string, Rec[]> = {
    now,
    swap: [...now.filter((r) => recKey(r) !== REMOVED), CY],
    add: [...now, CY],
  };
  const T = targets();
  const white = start.bases.whiteBase!,
    black = start.bases.blackBase!;
  const def = calibratedArmDef('lmmap');
  const out: unknown[] = [];
  for (const [world, truth] of Object.entries(worlds)) {
    const k = truth(pure(4)),
      w = truth(pure(5));
    const scale = (v: RGB) =>
      v.map(
        (q, c) =>
          ((q - k[c]) / (w[c] - k[c])) * (white[c] - black[c]) + black[c],
      ) as RGB;
    tick(`${world} solids`);
    const goal = T.map((t) => floor5(scale(truth(t.r))));
    // the reading of a cell depends on the recipe and the draw only, so cards share the readings of their common cells
    const reading = (r: Rec, draw: number): RGB => {
      const z = normals(`${seed}|read|${world}|${draw}|${recKey(r)}`),
        sd = noiseSd(r);
      const lab = linToLab(floor5(scale(truth(r)))).map(
        (v) => v + sd * z(),
      ) as RGB;
      return floor5(labToLin(lab));
    };
    const score = (arm: string, m: Model) => {
      const e = engineModel(m);
      const cells = T.map((t, n) => {
        const p = floor5(
          engineRgb(
            e,
            engineObs(e, zero(t.r), t.r.ratios),
            SCORE_PHOTONS,
            SCORE_SEED,
          ).value,
        );
        const a = linToLab(p),
          b = linToLab(goal[n]);
        return {
          g: t.group,
          r: recKey(t.r),
          de: deltaE00(a, b),
          dL: a[0] - b[0],
          dC: Math.hypot(a[1], a[2]) - Math.hypot(b[1], b[2]),
          green: Math.log(p[1] / goal[n][1]),
        };
      });
      out.push({ world, arm, cells });
    };
    score('estimate', est);
    tick(`${world} truth`);
    for (const [arm, card, draw] of [
      ['now', cards.now, 0],
      ['again', cards.now, 1],
      ['swap', cards.swap, 0],
      ['add', cards.add, 0],
    ] as const) {
      const obs: Observation[] = card.map((r) => ({
        slots: zero(r),
        ratios: [...r.ratios],
        angle: 90,
        measuredLin: reading(r, draw),
      }));
      score(
        arm,
        fitAll(
          cloneModel(est),
          obs,
          calibratedFitOptions(
            def,
            start.fitOptions([0, 1, 2], null),
            JOB1_FIT_SEEDS[0],
          ),
        ).model,
      );
      tick(`${world} ${arm}`);
    }
  }
  writeFileSync(
    `${OUT}/cy_${i}.json`,
    JSON.stringify({ i, strength: [cs, ys], kappa, fault, out }),
  );
  console.log('set', i, 'written');
}

it('cyan + yellow cell', () => {
  mkdirSync(OUT, { recursive: true });
  for (let i = Number(process.env.R0); i < Number(process.env.R1); i++) run(i);
});
