import { afterEach, describe, expect, it } from 'vitest';
import * as Sets from '../sets';
import { BUILTIN_SET, type SetFilament } from '../filaments';
import { recipeKey } from '../optimizer';
import type { Recipe } from '../types';
import { planCard } from './card';
import { cloneModel, type Model } from '../lightmodel/model';
import { fitTarget } from '../lightmodel/photonBudget';
import {
  coverageOf,
  fiellerContains,
  fiellerRatio,
  mmseDu,
  MU_PRIOR_SD,
  PHOTO_SD_DE00,
  chi3MedianOverRms,
  planCoverage,
  sensitivityRows,
  sigmaModelPosterior,
  SIGMA_MODEL_PRIOR,
  type RecipeRow,
} from './cardCoverage';
import { currentModel } from './store';
import { studentUpper } from './guards';
import { pureWallAd } from '../../../tests/helpers/pureWallAd';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

const F = (
  name: string,
  hex: string,
  td = 3,
  extra: Partial<SetFilament> = {},
): SetFilament => ({
  slot: 0,
  name,
  hex,
  td,
  ...extra,
});
const withSlots = (fs: SetFilament[]) =>
  fs.map((f, i) => ({ ...f, slot: i + 1 }));
const EIGHT = withSlots([
  F('Red', '#d02020'),
  F('Orange', '#e8761a'),
  F('Yellow', '#e8d020'),
  F('Green', '#2fa04a'),
  F('Blue', '#2040d0'),
  F('Violet', '#6a2fa0', 2),
  F('Jet Black', '#101010', 0.6, { brand: 'Overture' }),
  F('Snow White', '#f2f2f2', 4, { brand: 'Bambu' }),
]);

// ---- the threshold, on rows that are given (no Monte Carlo) -------------------------------------------------
/** a mixture's effective derivatives (dE00 per ln mu_t) per filament, the same in every channel */
const row = (slots: number[], g: number[]): RecipeRow => ({
  slots: slots.map((s) => s - 1),
  g: [0, 1, 2].map(() => [...g]),
  kappa: [1, 1, 1],
});
const pureRow = (s: number): RecipeRow => ({
  slots: [s - 1],
  g: [[0], [0], [0]],
  kappa: [1, 1, 1],
  duDtheta: [0, 0, 0],
});
const rec = (slots: number[], ratios: number[]): Recipe => ({ slots, ratios });
const rowsOf = (list: [Recipe, RecipeRow][]) =>
  new Map(list.map(([r, w]) => [recipeKey(r), w]));
const mats = [1, 2].map((s) => ({ slot: s, name: `M${s}` }));

/** the observation noise of the given-row tests: total variance of a cell with 3 observations per filament */
const s2Of = (sigmaModel = SIGMA_MODEL_PRIOR.sigma, perFilament = 3) =>
  PHOTO_SD_DE00 ** 2 + fitTarget(perFilament) ** 2 + sigmaModel ** 2;

describe('coverage threshold (data information at least the prior information)', () => {
  it('the break-even sensitivity: a filament is constrained exactly when its information reaches 1 / ln(2)^2, i.e. g >= sqrt(sigma^2 / 3) / ln 2', () => {
    // two mixtures, each sensitive to one filament only (effective derivative g dE00 per ln mu_t): the information
    // of filament f is 3 g^2 / sigma_o^2 (the residual's variance sigma_o^2 is split over the three metric
    // coordinates), against the prior's 1 / ln(2)^2
    const solos = [rec([1], [1]), rec([2], [1])];
    const mixA = rec([1, 2], [0.5, 0.5]);
    const mixB = rec([1, 2], [0.3, 0.7]);
    const at = (g: number) =>
      coverageOf(
        rowsOf([
          [solos[0], pureRow(1)],
          [solos[1], pureRow(2)],
          [mixA, row([1, 2], [g, 0])],
          [mixB, row([1, 2], [0, g])],
        ]),
        {
          recipes: [...solos, mixA, mixB],
          cells: 4,
          stage: 'limited',
          materials: mats,
          refs: {},
        },
      );
    const gStar = Math.sqrt(s2Of() / 3) / Math.LN2;
    expect(at(gStar * 0.97).materials[0].mut[0].constrained).toBe(false);
    expect(at(gStar * 1.03).materials[0].mut[0].constrained).toBe(true);
    for (const g of [0.5, 2, 5, 20]) {
      const p = at(g).materials[0].mut[0];
      expect(p.constrained).toBe(p.ratio >= 1);
      expect(p.dataInfo / (1 / MU_PRIOR_SD ** 2)).toBeCloseTo(p.ratio, 9);
      // at break-even the posterior sd is the prior sd over sqrt 2
      if (p.constrained)
        expect(p.sd).toBeLessThanOrEqual(MU_PRIOR_SD / Math.SQRT2 + 1e-9);
      else expect(p.sd).toBeGreaterThan(MU_PRIOR_SD / Math.SQRT2 - 1e-9);
    }
  });
  it('one mixture cannot separate its two filaments: neither is constrained however sensitive it is', () => {
    const solos = [rec([1], [1]), rec([2], [1])];
    const mix = rec([1, 2], [0.5, 0.5]);
    const c = coverageOf(
      rowsOf([
        [solos[0], pureRow(1)],
        [solos[1], pureRow(2)],
        [mix, row([1, 2], [50, 50])],
      ]),
      {
        recipes: [...solos, mix],
        cells: 3,
        stage: 'limited',
        materials: mats,
        refs: {},
      },
    );
    expect(c.materials.map((m) => m.mut[0].constrained)).toEqual([
      false,
      false,
    ]);
  });
  it('a filament with no mixture, or no pure observation, is not calibrated whatever the cell count', () => {
    const solo1 = rec([1], [1]);
    const only = coverageOf(rowsOf([[solo1, pureRow(1)]]), {
      recipes: [solo1],
      cells: 1,
      stage: 'accepted',
      materials: mats,
      refs: {},
    });
    expect(only.materials[0].state).toBe('estimated');
    expect(only.materials[0].mut.every((p) => p.ratio === 0)).toBe(true);
    // material 2 is only in a mixture (no pure observation): its extinction can be constrained but the albedo is
    // only the published colour, so it is not called calibrated
    const mix = rec([1, 2], [0.5, 0.5]);
    const c = coverageOf(
      rowsOf([
        [solo1, pureRow(1)],
        [rec([2], [1]), pureRow(2)],
        [mix, row([1, 2], [30, 0])],
        [rec([1, 2], [0.3, 0.7]), row([1, 2], [0, 30])],
      ]),
      {
        recipes: [solo1, mix, rec([1, 2], [0.3, 0.7])],
        cells: 2,
        stage: 'accepted',
        materials: mats,
        refs: {},
      },
    );
    expect(c.materials[1].albedo).toBe('prior');
    expect(c.materials[1].state).toBe('estimated');
    expect(c.materials[0].state).toBe('calibrated');
  });
});

// ---- the noise model and the albedo (rows that are given, no Monte Carlo) -------------------------------------
describe('photo noise: median to rms', () => {
  it('the median of a chi distribution with 3 degrees of freedom is 0.888 of its rms, and the per-photo rms follows from the pair median', () => {
    // tabulated median of chi^2_3 (2.3660) -> sqrt(2.3660 / 3) = 0.8881; and the CDF at it is 1/2 by direct integration
    expect(chi3MedianOverRms()).toBeCloseTo(Math.sqrt(2.36597 / 3), 4);
    const x = 3 * chi3MedianOverRms() ** 2;
    // density of chi^2_3: sqrt(x / (2 pi)) exp(-x / 2); integrate by Simpson with the substitution x = t^2
    const n = 4000;
    const f = (t: number) =>
      2 * t * Math.sqrt((t * t) / (2 * Math.PI)) * Math.exp((-t * t) / 2);
    const h = Math.sqrt(x) / n;
    let acc = f(0) + f(Math.sqrt(x));
    for (let i = 1; i < n; i++) acc += f(i * h) * (i % 2 ? 4 : 2);
    expect((acc * h) / 3).toBeCloseTo(0.5, 6);
    expect(PHOTO_SD_DE00).toBeCloseTo(
      1.3 / chi3MedianOverRms() / Math.SQRT2,
      12,
    );
    expect(PHOTO_SD_DE00).toBeGreaterThan(1.3 / Math.SQRT2);
  });
});

describe('coverage noise model', () => {
  const solos = [rec([1], [1]), rec([2], [1])];
  const mixA = rec([1, 2], [0.5, 0.5]);
  const mixB = rec([1, 2], [0.3, 0.7]);
  const input = (
    relSe?: (readonly [number, number, number] | undefined)[],
  ) => ({
    recipes: [...solos, mixA, mixB],
    cells: 4,
    stage: 'limited' as const,
    materials: mats,
    refs: {},
    ...(relSe ? { relSe: relSe as never } : {}),
  });
  const rowsG = (g: number, extra: Partial<RecipeRow> = {}) =>
    rowsOf([
      [solos[0], pureRow(1)],
      [solos[1], pureRow(2)],
      [mixA, { ...row([1, 2], [g, 0]), ...extra }],
      [mixB, row([1, 2], [0, g])],
    ]);
  const info = (sigmaModel?: number) =>
    coverageOf(
      rowsG(3),
      input(),
      sigmaModel === undefined ? {} : { sigmaModel },
    ).materials[0].mut[0].dataInfo;

  it('the information is 3 g^2 / sigma_o^2 and scales as 1 / sigma_o^2 with sigma_o^2 = photo + fit Monte Carlo + model', () => {
    expect(info()).toBeCloseTo((3 * 9) / s2Of(), 9);
    for (const sm of [0, 0.5, 2, 4])
      expect(info(sm)).toBeCloseTo((3 * 9) / s2Of(sm), 9);
    expect(info(0) / info(2)).toBeCloseTo(s2Of(2) / s2Of(0), 9);
  });

  it('a cell with a larger reading error carries less information, through the Lab Jacobian', () => {
    const clean = coverageOf(rowsG(3), input()).materials[0].mut[0].dataInfo;
    const se = 0.02;
    const noisy = coverageOf(
      rowsG(3),
      input([undefined, undefined, [se, se, se], undefined]),
    ).materials[0].mut[0].dataInfo;
    // identity Jacobian (kappa 1): the reading error adds 3 se^2 to the cell's variance (kappa^2 per channel)
    expect(noisy).toBeCloseTo((3 * 9) / (s2Of() + 3 * se * se), 9);
    expect(noisy).toBeLessThan(clean);
  });

  it('pure cells carry no residual: the discrepancy posterior counts only mixtures, 3 per cell minus the fitted parameters', () => {
    const p = SIGMA_MODEL_PRIOR;
    // no residual: the prior value; a residual equal to its expectation keeps it; none of the degrees of freedom -> prior
    expect(sigmaModelPosterior(0, 0, 0)).toBeCloseTo(p.sigma, 12);
    const nMix = 6;
    const pFree = 6;
    const nu = 3 * nMix - pFree;
    // Corrected expectation (the earlier one used rss = nu sigma^2, the per-coordinate scale). sigma is the norm of the
    // residual (coverageOf), each of its three coordinates has variance sigma^2 / 3, so E[rss] = nu sigma^2 / 3, and a
    // residual equal to its expectation gives sigma_o^2 = 3 rss / nu = sigma^2: the prior value stays.
    expect(
      sigmaModelPosterior((nu * p.sigma ** 2) / 3, nMix, pFree),
    ).toBeCloseTo(p.sigma, 12);
    // photo and Monte Carlo noise in the residual are not discrepancy: rss at its expectation for
    // sigma_o^2 = sigma^2 + noise gives back sigma
    const noise = 1.7;
    expect(
      sigmaModelPosterior(
        (nu * (4 + noise)) / 3,
        nMix,
        pFree,
        { sigma: 4, nu0: 0 },
        noise,
      ),
    ).toBeCloseTo(2, 12);
    // a residual below the noise floor: no discrepancy, only the prior's weight remains
    expect(sigmaModelPosterior(0.1, nMix, pFree, p, 5)).toBeCloseTo(
      Math.sqrt((p.nu0 * p.sigma ** 2) / (p.nu0 + nu)),
      12,
    );
    // nu0 = 0: Seber and Wild on the norm scale, sigma^2 = 3 rss / (n - p) (earlier expectation rss / nu: per coordinate)
    expect(
      sigmaModelPosterior(24, nMix, pFree, { sigma: 1, nu0: 0 }),
    ).toBeCloseTo(Math.sqrt((3 * 24) / nu), 12);
    // more fitted parameters than the cells give leave no degrees of freedom: the residual says nothing, the prior stays
    // (the earlier expectation added the rss to the prior with zero dof)
    expect(sigmaModelPosterior(1, 1, 10)).toBeCloseTo(p.sigma, 12);
  });

  it('simulation: with a known sigma_model and known photo and Monte Carlo noise the estimate recovers sigma_model within its sampling error', () => {
    // residual coordinates ~ N(0, (sigma_model^2 + photo^2 + mc^2) / 3); after fitting p parameters rss has nu = 3n - p
    // independent squared coordinates (a chi-square with nu degrees of freedom times s^2 / 3)
    let st = 20261216;
    const u = () => {
      st = (st + 0x6d2b79f5) | 0;
      let t = Math.imul(st ^ (st >>> 15), 1 | st);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const normal = () =>
      Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
    const sigmaModel = 2;
    const photo = PHOTO_SD_DE00;
    const mc = 0.6;
    const noiseVar = photo ** 2 + mc ** 2;
    const s2 = sigmaModel ** 2 + noiseVar;
    const nMix = 40;
    const pFree = 10;
    const nu = 3 * nMix - pFree;
    const reps = 400;
    const est: number[] = [];
    for (let r = 0; r < reps; r++) {
      let rss = 0;
      for (let k = 0; k < nu; k++) rss += (s2 / 3) * normal() ** 2;
      est.push(
        sigmaModelPosterior(rss, nMix, pFree, { sigma: 1, nu0: 0 }, noiseVar) **
          2,
      );
    }
    const mean = est.reduce((a, b) => a + b, 0) / reps;
    // sigma_o^2 = s2 chi2_nu / nu has sd s2 sqrt(2 / nu); the mean of reps of them has that over sqrt(reps)
    const se = (s2 * Math.sqrt(2 / nu)) / Math.sqrt(reps);
    expect(Math.abs(mean - sigmaModel ** 2)).toBeLessThan(4 * se);
  });

  it('a card whose residuals are far above expectation turns a borderline parameter to estimated', () => {
    const g = (Math.sqrt(s2Of() / 3) / Math.LN2) * 1.2; // just inside at the prior discrepancy
    const rows = rowsG(g);
    expect(coverageOf(rows, input()).materials[0].mut[0].constrained).toBe(
      true,
    );
    const sigma = sigmaModelPosterior(60, 2, 2);
    expect(sigma).toBeGreaterThan(SIGMA_MODEL_PRIOR.sigma);
    expect(
      coverageOf(rows, input(), { sigmaModel: sigma }).materials[0].mut[0]
        .constrained,
    ).toBe(false);
  });
});

describe('coverage albedo uncertainty (delta method)', () => {
  const solos = [rec([1], [1]), rec([2], [1])];
  const mixA = rec([1, 2], [0.5, 0.5]);
  const mixB = rec([1, 2], [0.3, 0.7]);
  const inputOf = (recipes: Recipe[]) => ({
    recipes,
    cells: 4,
    stage: 'limited' as const,
    materials: mats,
    refs: {},
  });
  const build = (sU: number | undefined, d: number) =>
    rowsOf([
      [solos[0], { ...pureRow(1), dRdu: [d, d, d] }],
      [solos[1], { ...pureRow(2), dRdu: [d, d, d] }],
      [
        mixA,
        {
          ...row([1, 2], [3, 0]),
          ...(sU === undefined ? {} : { sU: [0, 1, 2].map(() => [sU, 0]) }),
        },
      ],
      [mixB, row([1, 2], [0, 3])],
    ]);
  it('without a response to the albedo (or a perfect pure reading) it is the plain posterior; with one the variance grows by the closed form', () => {
    const plain = coverageOf(
      build(undefined, 0.5),
      inputOf([...solos, mixA, mixB]),
    );
    const zero = coverageOf(build(0, 0.5), inputOf([...solos, mixA, mixB]));
    expect(zero.materials[0].mut[0].sd).toBe(plain.materials[0].mut[0].sd);
    const sU = 0.8;
    const d = 0.5;
    const withU = coverageOf(build(sU, d), inputOf([...solos, mixA, mixB]));
    // closed form for filament 1, channel 0: A = m g^2, B = g m sU / d, S = s2_pure / 3 (kappa 1), m = 3 / s2
    const s2 = s2Of();
    const m = 3 / s2;
    const g = 3;
    const A = m * g * g;
    const P = 1 / MU_PRIOR_SD ** 2;
    const s2pure = PHOTO_SD_DE00 ** 2 + fitTarget(3) ** 2;
    const S = s2pure / 3;
    const B = (g * m * sU) / d;
    const V = 1 / (A + P) + (B * B * S) / (A + P) ** 2;
    expect(withU.materials[0].mut[0].sd).toBeCloseTo(Math.sqrt(V), 9);
    expect(withU.materials[0].mut[0].sd).toBeGreaterThan(
      plain.materials[0].mut[0].sd,
    );
    // a filament without a pure observation takes the published colour as exact: no albedo noise
    const noPure = coverageOf(build(sU, d), inputOf([solos[1], mixA, mixB]));
    const same = coverageOf(
      build(undefined, d),
      inputOf([solos[1], mixA, mixB]),
    );
    expect(noPure.materials[0].mut[0].sd).toBeCloseTo(
      same.materials[0].mut[0].sd,
      12,
    );
  });
});

// ---- the planner and the Monte Carlo sensitivity -------------------------------------------------------------
describe('coverage of the planned card', () => {
  it('eight materials with 16 cells: every material keeps a mixture (plain truncation left 7, 2, 2, 1, 1, 1, 1, 1)', async () => {
    await Sets.saveSet({ id: 'eight', name: 'eight', filaments: EIGHT });
    const plan = planCard();
    expect(plan.cells).toBe(16);
    expect(plan.candidates!.length).toBeGreaterThan(plan.cells);
    const count = new Array(9).fill(0);
    for (const n of plan.nubs.slice(0, plan.cells))
      if (n.recipe.slots.length > 1) for (const s of n.recipe.slots) count[s]++;
    expect(Math.min(...count.slice(1))).toBeGreaterThanOrEqual(1);
  });

  it('CMYKW: Cyan, Magenta and White are determined by the card (two doublings of the undecided rows), Black is borderline; rejected cells make a material estimated with a targeted request', async () => {
    const plan = planCard();
    // photo rejection: every cell with magenta except its solo is rejected
    const accepted = new Set(
      plan.nubs
        .filter(
          (n) => !(n.recipe.slots.includes(2) && n.recipe.slots.length > 1),
        )
        .map((n) => n.index),
    );
    const cov = planCoverage(currentModel(), plan, accepted, {
      seed: 11,
      stages: ['limited', 'accepted'],
      maxGrowth: 2,
    });
    {
      // Step 6 (Dec 16): the per-parameter variance with the others free replaces the regularised marginal, so on the
      // standard card Black and part of Yellow are borderline, where the old rule called all five calibrated.
      // The test used Cyan for the rejection; it uses Magenta, which the new decision fits in all three channels.
      const lim = cov.limited!;
      expect(lim.calibrated).toEqual(expect.arrayContaining([0, 1, 4]));
      expect(lim.materials[3].state).toBe('estimated');
      expect(lim.materials[3].borderline).toBeGreaterThan(0);
      expect(lim.free).toEqual(
        expect.arrayContaining([
          [1, 0],
          [1, 1],
          [1, 2],
        ]),
      );
    }
    const acc = cov.accepted!;
    expect(acc.materials[1].state).toBe('estimated');
    expect(acc.materials[1].mixtures).toBe(0);
    expect(acc.materials[1].reshoot).toMatch(
      /Magenta stays estimated: photograph the card again so that cells/,
    );
    // per material report: shared references and a sensitivity per parameter
    const k = acc.materials[0];
    expect(k.sharedRefs).toEqual({ black: true, white: true });
    expect(k.mut).toHaveLength(3);
    expect(k.mut.every((p) => p.sd > 0 && Number.isFinite(p.ratio))).toBe(true);
    // every decision is one of the three states, and 'fit' is the only one that frees a pair
    for (const m of acc.materials)
      for (const p of m.mut)
        expect(['fit', 'keep', 'borderline']).toContain(p.decision);
    expect(acc.free.length).toBe(
      acc.materials.reduce(
        (n, m) => n + m.mut.filter((p) => p.decision === 'fit').length,
        0,
      ),
    );
  }, 600000);

  it('eight filaments in one card of 16 cells: the report says which are not determined', async () => {
    await Sets.saveSet({ id: 'eight', name: 'eight', filaments: EIGHT });
    const plan = planCard();
    const cov = planCoverage(
      currentModel(),
      plan,
      new Set(plan.nubs.map((n) => n.index)),
      {
        seed: 11,
        stages: ['limited', 'accepted'],
      },
    );
    const byName = Object.fromEntries(
      cov.limited!.materials.map((m) => [m.name, m.state]),
    );
    expect(byName.Green).toBe('estimated');
    expect(byName.Blue).toBe('estimated');
    // Step 6 (Dec 16): Jet Black (the K reference) is not determined in every channel with the other filaments' errors
    // carried into it (before: calibrated by the regularised marginal); its channels are keep or borderline
    expect(byName['Jet Black']).toBe('estimated');
    expect(byName['Snow White']).toBe('calibrated');
    expect(cov.limited!.calibrated.length).toBeLessThan(8);
    // Red's blue channel is absorbed too strongly for the card to see its extinction (the ratio is about 0.5 and
    // stays below 1 in every seed set; the old finite-difference rows scattered it from 0.03 to 4)
    const red = cov.limited!.materials.find((m) => m.name === 'Red')!;
    expect(red.mut[2].constrained).toBe(false);
    // nothing was lost to rejection: the accepted stage equals the limited one
    expect(cov.accepted!.materials.map((m) => m.state)).toEqual(
      cov.limited!.materials.map((m) => m.state),
    );
  }, 600000);
});
/**
 * Pure walls: adding-doubling must lie inside the Fieller interval of the raw ratio -mT/mU. Level: the nominal two-sided
 * level of the 3 standard error rule this test always used (0.0027), now with the t quantile of the batches' B - 1 = 7
 * degrees of freedom and Fieller's interval for a ratio of means. The former implementation compared the shrunk
 * value `duDtheta` with the delta-method se of the unshrunk ratio against a normal 3 se cut: miscalibrated twice (a
 * normal reference for an se with 7 df, and a first-order se for a ratio whose denominator has a non-negligible
 * coefficient of variation near albedo 1). The nominal level, photons and seeds are unchanged; the check of the rule's
 * rate is sims/s1_fieller_calibration.sim.ts.
 */
function pureWallOutside(model: Model, fils?: number[]) {
  const solos = model.filaments.map((_, f) => rec([f + 1], [1]));
  const rows = sensitivityRows(model, solos);
  const out: {
    f: number;
    c: number;
    raw: number;
    exact: number;
    ok: boolean;
  }[] = [];
  solos.forEach((r, f) => {
    if (fils && !fils.includes(f)) return;
    const row = rows.get(recipeKey(r))!;
    for (let c = 0; c < 3; c++) {
      const exact = pureWallAd(model, f, c);
      const fi = row.duFieller![c];
      out.push({
        f,
        c,
        raw: row.duRaw![c],
        exact,
        ok: fiellerContains(fi, exact),
      });
    }
  });
  return out;
}

describe('the pure wall', () => {
  it('du / d ln mu_t from the score-function runs agrees with adding-doubling (exact for one filament): inside the Fieller interval at the 3 se level', () => {
    const model = currentModel();
    const rs = pureWallOutside(model);
    expect(rs).toHaveLength(model.filaments.length * 3);
    for (const r of rs)
      expect(
        r.ok,
        `filament ${r.f} channel ${r.c}: LR ${r.raw} AD ${r.exact}`,
      ).toBe(true);
  }, 240000);
  it('regression at high albedo (>= 0.99): adding-doubling inside the Fieller interval', () => {
    const model = cloneModel(currentModel());
    model.filaments[0].alb = [0.99, 0.995, 0.998];
    for (const r of pureWallOutside(model, [0]))
      expect(r.ok, `channel ${r.c}: LR ${r.raw} AD ${r.exact}`).toBe(true);
  }, 240000);
  it('Fieller: the delta-method interval in the limit, wider when the denominator is noisy', () => {
    const f = fiellerRatio(2, 5, 1e-6, 1e-8, 0, 7);
    if (f.kind !== 'interval') throw new Error(f.kind);
    expect((f.lo + f.hi) / 2).toBeCloseTo(-0.4, 3);
    const noisy = fiellerRatio(2, 1, 0.01, 0.04, 0, 7);
    if (noisy.kind !== 'interval') throw new Error(noisy.kind);
    const delta =
      Math.sqrt(0.01 / 1 + (4 * 0.04) / 1) * studentUpper(7, 0.00135);
    expect(noisy.hi - noisy.lo).toBeGreaterThan(2 * delta);
    const corr = fiellerRatio(2, 1, 0.01, 0.04, 0.015, 7);
    if (corr.kind !== 'interval') throw new Error(corr.kind);
    expect(corr.hi - corr.lo).not.toBeCloseTo(noisy.hi - noisy.lo, 3);
  });
  it('Fieller, A < 0 and D > 0: two rays with a finite excluded gap; a value in the gap fails, outside passes', () => {
    // mU 0.1 is far below its noise: A < 0; the numerator is significantly nonzero: D > 0
    const f = fiellerRatio(2, 0.1, 0.01, 0.04, 0, 7);
    if (f.kind !== 'rays') throw new Error(f.kind);
    expect(f.lo).toBeLessThan(f.hi);
    expect(Number.isFinite(f.lo) && Number.isFinite(f.hi)).toBe(true);
    // the rays are what the data cannot exclude, the gap (lo, hi) is excluded
    const mid = (f.lo + f.hi) / 2;
    expect(fiellerContains(f, mid)).toBe(false);
    expect(fiellerContains(f, f.lo - 1)).toBe(true);
    expect(fiellerContains(f, f.hi + 1)).toBe(true);
    expect(fiellerContains(f, f.lo)).toBe(true);
    expect(fiellerContains(f, f.hi)).toBe(true);
    // every member satisfies the defining inequality, every non-member violates it
    const t2 = studentUpper(7, 0.00135) ** 2;
    const holds = (r: number) =>
      (2 + r * 0.1) ** 2 <= t2 * (0.01 + r * r * 0.04);
    // (not at the roots themselves: the inequality is an equality there, rounding decides)
    for (const r of [
      f.lo - 5,
      f.lo - 1e-6,
      f.lo + 1e-6,
      f.hi - 1e-6,
      f.hi + 1e-6,
      f.hi + 5,
      mid,
      mid + 0.3 * (f.hi - f.lo),
    ])
      expect(fiellerContains(f, r), `${r}`).toBe(holds(r));
  });
  it('Fieller, A < 0 and D <= 0: the whole line', () => {
    // a noisy denominator and a numerator that is not significantly away from 0
    const f = fiellerRatio(0.01, 0.1, 0.01, 0.04, 0, 7);
    expect(f.kind).toBe('all');
    for (const x of [-1e9, -1, 0, 3, 1e9])
      expect(fiellerContains(f, x)).toBe(true);
  });
  it('Fieller, A > 0: the bounded interval; membership at and beyond its ends', () => {
    const f = fiellerRatio(2, 5, 1e-6, 1e-8, 0, 7);
    if (f.kind !== 'interval') throw new Error(f.kind);
    expect(fiellerContains(f, -0.4)).toBe(true);
    expect(fiellerContains(f, f.lo - 0.01)).toBe(false);
    expect(fiellerContains(f, f.hi + 0.01)).toBe(false);
  });
  it('duDtheta is the Wiener shrinkage -(mT mU)/(mU^2 + se^2) of the raw ratio', () => {
    expect(Math.abs(mmseDu(1, 1e-6, 1))).toBeLessThan(1e-5);
    expect(mmseDu(2, 5, 1e-8)).toBeCloseTo(-2 / 5, 6);
    expect(mmseDu(3, 2, 1)).toBeCloseTo(-(3 * 2) / (4 + 1), 12);
    expect(mmseDu(1, 0, 0)).toBe(0);
    const r = sensitivityRows(currentModel(), [rec([1], [1])]).get(
      recipeKey(rec([1], [1])),
    )!;
    r.duRaw!.forEach((raw, c) => {
      expect(Math.abs(r.duDtheta![c])).toBeLessThanOrEqual(
        Math.abs(raw) + 1e-12,
      );
      expect(r.duDtheta![c] * raw).toBeGreaterThanOrEqual(0);
    });
  });
});

describe('coverage rows are deterministic and independent of the plan order', () => {
  it('the same recipes give identical rows twice, in any order and next to other recipes; another seed set redraws them', () => {
    const plan = planCard();
    const model = currentModel();
    const rs = plan.nubs
      .map((n) => n.recipe)
      .filter((r) => r.slots.length > 1)
      .slice(0, 5);
    const a = sensitivityRows(model, rs, 8000, 11);
    const again = sensitivityRows(model, rs, 8000, 11);
    const rev = sensitivityRows(model, [...rs].reverse(), 8000, 11);
    const alone = sensitivityRows(model, [rs[2]], 8000, 11);
    for (const r of rs) {
      const k = recipeKey(r);
      expect(again.get(k)).toEqual(a.get(k));
      expect(rev.get(k)).toEqual(a.get(k));
    }
    expect(alone.get(recipeKey(rs[2]))).toEqual(a.get(recipeKey(rs[2])));
    const other = sensitivityRows(model, rs, 8000, 12);
    expect(other.get(recipeKey(rs[0]))!.g).not.toEqual(
      a.get(recipeKey(rs[0]))!.g,
    );
    // the coverage of a reversed plan is the coverage of the plan (sums in another order: equal to rounding)
    const inp = (recipes: Recipe[]) => ({
      recipes,
      cells: recipes.length,
      stage: 'limited' as const,
      materials: plan.materials,
      refs: {},
    });
    const c1 = coverageOf(a, inp(rs));
    const c2 = coverageOf(a, inp([...rs].reverse()));
    expect(c2.calibrated).toEqual(c1.calibrated);
    c1.materials.forEach((m, i) =>
      m.mut.forEach((p, c) =>
        expect(c2.materials[i].mut[c].ratio).toBeCloseTo(p.ratio, 6),
      ),
    );
  });

  it('every batch row is a mean of independent runs: the standard error shrinks with the photons', () => {
    const plan = planCard();
    const model = currentModel();
    const r = plan.nubs.map((n) => n.recipe).find((q) => q.slots.length > 1)!;
    const lo = sensitivityRows(model, [r], 8000, 3).get(recipeKey(r))!;
    const hi = sensitivityRows(model, [r], 64000, 3).get(recipeKey(r))!;
    const se = (x: typeof lo) => x.gSe!.flat().reduce((s, v) => s + v * v, 0);
    expect(se(hi)).toBeLessThan(se(lo));
    // the cross-batch product is an unbiased estimate of g^2 at any photon count: its diagonal at 64k photons agrees with
    // the one at 512k (a high-photon reference, other seed) within its standard error, to first order 2 |g| se(g) for
    // each of the two estimates. A biased or mis-scaled product (a square of one noisy gradient, a wrong normalisation)
    // leaves this band.
    const ref = sensitivityRows(model, [r], 512000, 4).get(recipeKey(r))!;
    let worst = 0;
    for (let c = 0; c < 3; c++)
      ref.slots.forEach((_, a) => {
        const se =
          2 *
            Math.abs(ref.g[c][a]) *
            Math.hypot(hi.gSe![c][a], ref.gSe![c][a]) +
          1e-9;
        worst = Math.max(
          worst,
          Math.abs(hi.gg![c][a][a] - ref.gg![c][a][a]) / se,
        );
      });
    expect(worst).toBeLessThan(4);
  });
});
void BUILTIN_SET;
