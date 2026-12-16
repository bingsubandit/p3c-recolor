// S6 (synthetic validation of the coverage rules): library. Pre-declaration: project/research/s6-prereg-2026-12-16.md.
// Synthetic only. The only file reads of the S6 code are the two files of the Prusa FITTING set that s3Data.ts names
// (hex and TD of the dev-set filaments); a read-stub test (app/tests/unit/s6.test.ts) proves it.
import { cloneModel, type Model } from '../src/lib/lightmodel/model';
import {
  engineModel,
  engineObs,
  engineRgb,
} from '../src/lib/lightmodel/engine';
import { invertFilamentEngine } from '../src/lib/lightmodel/engineInvert';
import type { Observation } from '../src/lib/lightmodel/calibrate';
import {
  deltaE00,
  labToLin,
  linToLab,
  type Lab,
  type RGB,
} from '../src/lib/color';
import * as Sets from '../src/lib/sets';
import type { SetFilament } from '../src/lib/filaments';
import { planCard, type CardPlan } from '../src/lib/calibration/card';
import { currentModel } from '../src/lib/calibration/store';
import { PHOTO_SD_DE00 } from '../src/lib/calibration/cardCoverage';
import { lnGamma } from '../src/lib/calibration/guards';
import { loadS3Data, type Reader } from './s3Data';
import { rng } from './s3Stats';

export type FixtureName = 'cmykw' | 'eight' | 'dev8';
export type TruthArm = 'ln2' | 'dl' | 'dlinf' | 'disc';
export const FIXTURES: FixtureName[] = ['cmykw', 'eight', 'dev8'];
export const TRUTH_ARMS: TruthArm[] = ['ln2', 'dl', 'dlinf', 'disc'];

/** Declared constants (the pre-declaration, sections 2 to 5). */
export const S6_CONFIG = {
  /** seed set k of the coverage and fit replicates: 900001 + 7919 k (never an earlier development or S5 seed) */
  seedOf: (k: number) => 900001 + 7919 * k,
  /** coverage-only seed sets per fixture (pass rule 3), in shards of 20 */
  covSets: 120,
  /** replicates with fits per fixture and truth arm */
  fitSets: 24,
  /** replicates (the first ones) refitted with two more fit seeds for the fit-to-fit spread */
  spreadSets: 4,
  /** S3 v2 DerSimonian-Laird sigma_p per channel R, G, B (E2, identified values), results-v2 table */
  dlSigma: [0.424, 0.151, 0.689],
  /** S3 v2 leave-one-out mean z^2 per channel (E2) */
  looZ2: [2.13, 3.02, 4.05],
  /** S3 v2 sigma_0 (dE00), the development residual of the fitting set */
  sigma0: 3.056,
  /** truth draws are redrawn when |z| exceeds this: ln mu_t then stays inside the fit's search box mu0 x [1/32, 32] for sigma_p up to ln 2 x 2 */
  zMax: 2.5,
  /** photons of one synthetic observation (per channel), of one target prediction */
  obsPhotons: 60000,
  targetPhotons: 24000,
  /** the margin of pass rule 1: T / 3 (L7) */
  margin: 5 / 3,
  /** eps of rule 3 and the confidence of its upper bound */
  eps: 0.01,
  conf: 0.95,
};

/** truth sigma_p per channel of a truth arm */
export function sigmaOf(arm: TruthArm): number[] {
  const c = S6_CONFIG;
  if (arm === 'dl') return [...c.dlSigma];
  if (arm === 'dlinf')
    return c.dlSigma.map((s, i) => s * Math.sqrt(c.looZ2[i]));
  return [Math.LN2, Math.LN2, Math.LN2];
}

/** Model discrepancy of the 'disc' arm: iid per mixture cell, isotropic in Lab, rms norm sqrt(sigma_0^2 - photo^2). */
export const discrepancySd = (): number =>
  Math.sqrt(S6_CONFIG.sigma0 ** 2 - PHOTO_SD_DE00 ** 2);

const F = (
  name: string,
  hex: string,
  td = 3,
  extra: Partial<SetFilament> = {},
): SetFilament => ({ slot: 0, name, hex, td, ...extra });
export const EIGHT: SetFilament[] = [
  F('Red', '#d02020'),
  F('Orange', '#e8761a'),
  F('Yellow', '#e8d020'),
  F('Green', '#2fa04a'),
  F('Blue', '#2040d0'),
  F('Violet', '#6a2fa0', 2),
  F('Jet Black', '#101010', 0.6, { brand: 'Overture' }),
  F('Snow White', '#f2f2f2', 4, { brand: 'Bambu' }),
].map((f, i) => ({ ...f, slot: i + 1 }));

/** the dev-set fixture: the first 8 materials of palette 2 of the Prusa fitting set (hex and TD only) */
export function dev8Set(read?: Reader): SetFilament[] {
  const d = loadS3Data(read);
  return d.materials
    .filter((m) => m.palette === '2')
    .slice(0, 8)
    .map((m, i) => ({
      slot: i + 1,
      name: m.name,
      hex: m.hex,
      ...(m.td !== undefined ? { td: m.td } : {}),
    }));
}

export async function setupFixture(
  fx: FixtureName,
): Promise<{ plan: CardPlan; model: Model }> {
  if (fx === 'eight')
    await Sets.saveSet({ id: 'eight', name: 'eight', filaments: EIGHT });
  if (fx === 'dev8')
    await Sets.saveSet({ id: 'dev8', name: 'dev8', filaments: dev8Set() });
  return { plan: planCard(), model: currentModel() };
}

/** Standard normal by Box-Muller from a uniform stream. */
export const normal = (r: () => number): number =>
  Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

/** The standard normal draws of the truth of (fixture, k): n filaments x 3 channels, |z| <= zMax by redrawing. Common to every truth arm. */
export function truthZ(fx: FixtureName, k: number, n: number): number[][] {
  const r = rng(S6_CONFIG.seedOf(k) * 31 + FIXTURES.indexOf(fx) + 1);
  return Array.from({ length: n }, () =>
    [0, 1, 2].map(() => {
      for (;;) {
        const z = normal(r);
        if (Math.abs(z) <= S6_CONFIG.zMax) return z;
      }
    }),
  );
}

/** The truth model: mu_t = estimate x exp(sigma_c z), the albedo re-inverted so a solo wall reproduces the estimate's base. */
export function truthModel(est: Model, sigma: number[], z: number[][]): Model {
  const t = cloneModel(est);
  t.filaments.forEach((f, i) => {
    for (let c = 0; c < 3; c++)
      f.mut[c] = est.filaments[i].mut[c] * Math.exp(sigma[c] * z[i][c]);
    const base = est.measuredBase?.[i];
    if (base) f.alb = invertFilamentEngine(t, i, base, { seed: 7 }).alb;
  });
  return t;
}

/** Linear reflectance of a recipe at 90 degrees on the engine (slots 0-based). */
export function predictLin(
  eng: ReturnType<typeof engineModel>,
  slots: readonly number[],
  ratios: readonly number[],
  photons: number,
  seed: number,
): RGB {
  return engineRgb(eng, engineObs(eng, slots, ratios), photons, seed).value;
}

/** The synthetic reading of every nub: truth prediction, photo noise (all cells), discrepancy ('disc', mixtures only). */
export function syntheticObservations(
  truth: Model,
  plan: CardPlan,
  fx: FixtureName,
  k: number,
  disc: boolean,
): Observation[] {
  const eng = engineModel(cloneModel(truth));
  const r = rng(S6_CONFIG.seedOf(k) * 17 + FIXTURES.indexOf(fx) + 5);
  const photo = PHOTO_SD_DE00 / Math.sqrt(3);
  const dsd = discrepancySd() / Math.sqrt(3);
  return plan.nubs.map((n, i) => {
    const slots = n.recipe.slots.map((s) => s - 1);
    const lin = predictLin(
      eng,
      slots,
      n.recipe.ratios,
      S6_CONFIG.obsPhotons,
      S6_CONFIG.seedOf(k) + 13 * i,
    );
    const lab = linToLab(lin);
    // the draws are consumed in a fixed order whether or not the arm uses the discrepancy, so arms see the same photo noise
    const p = [normal(r), normal(r), normal(r)];
    const d = [normal(r), normal(r), normal(r)];
    const mixture = slots.length > 1;
    const noisy = lab.map(
      (v, j) => v + photo * p[j] + (disc && mixture ? dsd * d[j] : 0),
    ) as Lab;
    return {
      slots,
      ratios: [...n.recipe.ratios],
      angle: 90,
      measuredLin: labToLin(noisy),
    };
  });
}

/** Unprinted target mixtures of a fixture: pairs at 3:7 and 7:3, triples at 2:3:5; a seeded subset of 40 beyond 40 candidates. */
export function targetList(
  n: number,
  card: readonly { slots: number[]; ratios: number[] }[],
): { slots: number[]; ratios: number[] }[] {
  const all: { slots: number[]; ratios: number[] }[] = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      all.push({ slots: [i, j], ratios: [0.3, 0.7] });
      all.push({ slots: [i, j], ratios: [0.7, 0.3] });
      for (let l = j + 1; l < n; l++)
        all.push({ slots: [i, j, l], ratios: [0.2, 0.3, 0.5] });
    }
  const key = (s: number[], r: number[]) =>
    s.map((x, a) => `${x}:${r[a].toFixed(4)}`).join('|');
  const printed = new Set(
    card.map((c) =>
      key(
        c.slots.map((s) => s - 1),
        c.ratios,
      ),
    ),
  );
  const fresh = all.filter((t) => !printed.has(key(t.slots, t.ratios)));
  if (fresh.length <= 40) return fresh;
  // seeded Fisher-Yates, take the first 40, restore the enumeration order
  const r = rng(20261216);
  const idx = fresh.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx
    .slice(0, 40)
    .sort((a, b) => a - b)
    .map((i) => fresh[i]);
}

export type TargetClass = 'dark' | 'white' | 'chromatic';
/** class of a target: contains a dark-role filament -> dark; else a white-role one -> white; else chromatic */
export function classOf(model: Model, slots: readonly number[]): TargetClass {
  if (slots.some((s) => model.dark?.includes(s))) return 'dark';
  if (slots.some((s) => model.white?.includes(s))) return 'white';
  return 'chromatic';
}

/** dE00 between two models' predictions of every target (common random numbers: one seed per target). */
export function targetErrors(
  truth: ReturnType<typeof engineModel>,
  other: ReturnType<typeof engineModel>,
  targets: readonly { slots: number[]; ratios: number[] }[],
  seed: number,
): number[] {
  return targets.map((t, i) => {
    const a = predictLin(
      truth,
      t.slots,
      t.ratios,
      S6_CONFIG.targetPhotons,
      seed + 31 * i,
    );
    const b = predictLin(
      other,
      t.slots,
      t.ratios,
      S6_CONFIG.targetPhotons,
      seed + 31 * i,
    );
    return deltaE00(linToLab(a), linToLab(b));
  });
}

// ---- statistics of the pass rules -------------------------------------------------------------------------------

export const quantile = (v: readonly number[], q: number): number => {
  const s = [...v].sort((a, b) => a - b);
  if (!s.length) return NaN;
  const h = (s.length - 1) * q;
  const lo = Math.floor(h);
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (h - lo);
};
export const mean = (v: readonly number[]): number =>
  v.reduce((a, b) => a + b, 0) / v.length;

/** P(Bin(n, p) <= x) */
export function binomCdf(x: number, n: number, p: number): number {
  if (x < 0) return 0;
  if (x >= n) return 1;
  let s = 0;
  for (let i = 0; i <= x; i++)
    s += Math.exp(
      lnGamma(n + 1) -
        lnGamma(i + 1) -
        lnGamma(n - i + 1) +
        i * Math.log(p) +
        (n - i) * Math.log1p(-p),
    );
  return Math.min(1, s);
}
/** Clopper-Pearson one-sided upper bound at confidence `conf` for x events in n trials (bisection on the binomial cdf). */
export function cpUpper(x: number, n: number, conf = S6_CONFIG.conf): number {
  if (x >= n) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (binomCdf(x, n, mid) > 1 - conf) lo = mid;
    else hi = mid;
  }
  return hi;
}
/** Exact two-sided 95 % acceptance interval [lo, hi] (counts) of Bin(n, p): the smallest lo with P(X < lo) <= 0.025 side by the cdf. */
export function binomInterval(
  n: number,
  p: number,
  level = 0.95,
): [number, number] {
  const a = (1 - level) / 2;
  let lo = 0;
  while (lo < n && binomCdf(lo, n, p) <= a) lo++;
  let hi = n;
  while (hi > 0 && 1 - binomCdf(hi - 1, n, p) <= a) hi--;
  return [lo, hi];
}
/** Regularised lower incomplete gamma P(a, x) (series for x < a + 1, continued fraction otherwise; Numerical Recipes 6.2). */
export function gammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  const front = Math.exp(-x + a * Math.log(x) - lnGamma(a));
  if (x < a + 1) {
    let sum = 1 / a;
    let term = sum;
    for (let n = 1; n < 1000; n++) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-15) break;
    }
    return sum * front;
  }
  let b = x + 1 - a;
  let c = 1 / 1e-300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return 1 - front * h;
}
/** chi-square cdf with k degrees of freedom */
export const chi2Cdf = (k: number, x: number): number => gammaP(k / 2, x / 2);
/** chi-square quantile (bisection on the cdf) */
export function chi2Quantile(k: number, q: number): number {
  let lo = 0;
  let hi = Math.max(10, 4 * k);
  while (chi2Cdf(k, hi) < q) hi *= 2;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (chi2Cdf(k, mid) < q) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
/** Two-sided chi-square acceptance interval of a sum of n squared standard normals. */
export function chi2Interval(n: number, level = 0.95): [number, number] {
  const a = (1 - level) / 2;
  return [chi2Quantile(n, a), chi2Quantile(n, 1 - a)];
}
