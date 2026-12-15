// Coverage of the calibration card, per material (Dec 15). A global cell count says nothing about whether each
// filament's optics are determined: the planner can leave one material with a single mixture while another has
// seven. The report is made at three stages of the same plan:
//   'filtered'  the candidates after the material compatibility filter (before the cell limit);
//   'limited'   the cells the card has after the cell limit (and its K and W references);
//   'accepted'  the cells whose photo reading was accepted (after photo rejection).
//
// Formulation (identifiability and experimental design). The fit (lightmodel/calibrate.ts `fitCore`) has, per
// filament and channel, two parameters: the extinction mu_t, searched, and the albedo, which is not free: it is
// re-inverted at every step so that the pure wall reproduces the pure patch (the solo cell, else `measuredBase`,
// the published colour). So a solo cell fixes the albedo and the mixtures decide mu_t. Linearise the model about
// its current optics; with theta = ln mu_t per filament, u = -ln(1 - albedo), and the pure-wall constraint
// R_pure(theta, u) = const, the albedo follows the extinction (du/dtheta = -(dR_pure/dtheta) / (dR_pure/du)), and
// an observation o of reflectance R_o constrains theta_f through the effective derivative
//   g_of = dR_o/dtheta_f + dR_o/du_f du_f/dtheta_f.
// A pure observation has g = 0 (it is reproduced exactly: it carries the albedo, not the extinction). Channels
// are independent in the model, so each channel c has its own information matrix over the filaments,
//   I_c = sum_o kappa_oc^2 g_oc g_oc^T / sigma^2,
// where kappa_oc converts a reflectance change in channel c to dE00 at the observation (so the noise of the
// photo, sigma = PHOTO_NOISE_DE00 = 1.3 dE00, the repeat-photo agreement of the protocol, applies; one channel's
// share of an observation is approximated by the whole observation's noise, which is conservative in the sense
// that it gives each channel the full noise of its reading).
//
// Threshold. The extinction has a prior from the published colour and TD, a factor 2 wide (the spread of
// TD-based extinction estimates, lightmodel/calibrate.ts START_SCALES): prior sd of theta = ln 2. The Gaussian
// posterior covariance is (I_c + P)^-1 with P = 1 / ln(2)^2 on the diagonal. A parameter is "constrained" by the
// card when the information the data carry about it, 1 / cov_ff - 1 / ln(2)^2, is at least the prior's own
// information 1 / ln(2)^2: the data are worth at least as much as the prior, equivalently the posterior sd is at
// most ln(2) / sqrt(2) = 0.49 (a factor 1.63). That is the usual break-even point of a Bayesian update, with no
// constant of its own. A parameter that is not constrained keeps its prior and is marked estimated. Albedo is
// "measured" when an accepted pure observation (solo cell or reference strip) fixes it, else it is the published
// colour. A material is calibrated only when its albedo is measured and its mu_t is constrained in all three
// channels.
import { deltaE00, linToLab, type RGB } from '../color';
import { cloneModel, type Model } from '../lightmodel/model';
import { engineChannel, engineModel, engineObs } from '../lightmodel/engine';
import { PHOTO_NOISE_DE00 } from '../lightmodel/photonBudget';
import { recipeKey } from '../optimizer';
import type { Recipe } from '../types';
import type { CardPlan } from './card';

/** forward-difference step in ln mu_t and in u (the scale over which the reflectance is smooth, calibrate.ts FD_STEP) */
const FD_STEP = 0.3;
/** prior sd of ln mu_t: a factor 2 */
export const MU_PRIOR_SD = Math.LN2;
/** photons of one Jacobian evaluation (fixed seeds: the derivative is a difference on the same random numbers) */
const ROW_PHOTONS = 8000;

export type CoverageStage = 'filtered' | 'limited' | 'accepted';

/** Linearised response of one recipe's wall reflectance to the optics of the filaments it contains. */
export interface RecipeRow {
  /** 0-based filaments of the recipe */
  slots: number[];
  /**
   * per channel and filament: dR/d ln mu_t of the recipe along the pure-wall constraint (the albedo moves with the
   * extinction so that the filament's pure wall stays as measured), i.e. the effective derivative g_of
   */
  g: number[][];
  /** per channel: dE00 per unit reflectance at this colour */
  kappa: number[];
  /** pure walls only: per channel du/d ln mu_t that keeps the pure wall constant (u = -ln(1 - albedo)) */
  duDtheta?: number[];
}

const solve = (a: number[][], b: number[]): number[] => {
  // Gauss-Jordan with partial pivoting on a small symmetric positive definite system
  const n = b.length;
  const m = a.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++)
      if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    [m[i], m[p]] = [m[p], m[i]];
    const d = m[i][i];
    for (let c = i; c <= n; c++) m[i][c] /= d;
    for (let r = 0; r < n; r++)
      if (r !== i) {
        const f = m[r][i];
        for (let c = i; c <= n; c++) m[r][c] -= f * m[i][c];
      }
  }
  return m.map((r) => r[n]);
};

/** Diagonal of the inverse of a small SPD matrix. */
function inverseDiag(a: number[][]): number[] {
  const n = a.length;
  return Array.from({ length: n }, (_, j) => {
    const e = new Array(n).fill(0);
    e[j] = 1;
    return solve(a, e)[j];
  });
}

/** The rows of the given recipes (1-based slots) at the model's current optics. */
export function sensitivityRows(
  model: Model,
  recipes: readonly Recipe[],
  photons = ROW_PHOTONS,
  seed0 = 11,
): Map<string, RecipeRow> {
  const rows = new Map<string, RecipeRow>();
  const eng = engineModel(cloneModel(model));
  const used = [...new Set(recipes.flatMap((r) => r.slots.map((s) => s - 1)))];
  const kappaOf = (value: RGB): number[] => {
    const lab0 = linToLab(value);
    return [0, 1, 2].map((c) => {
      const d = Math.max(1e-3, 0.01 * Math.abs(value[c]));
      const w: RGB = [value[0], value[1], value[2]];
      w[c] += d;
      return deltaE00(linToLab(w), lab0) / d;
    });
  };
  // 1. the pure walls: how the albedo has to follow the extinction (du/dtheta = -(dR/dtheta) / (dR/du))
  const duDtheta = new Map<number, number[]>();
  used.forEach((f, i) => {
    const eo = engineObs(eng, [f], [1]);
    const seed = seed0 + 1000 + i * 7;
    const n = photons * 4;
    const value: RGB = [0, 0, 0];
    const du: number[] = [];
    for (let c = 0; c < 3; c++) {
      const r0 = engineChannel(eng, eo, c, n, seed);
      const v0 = r0.value;
      value[c] = v0;
      const mut = eng.filaments[f].mut[c];
      const alb = eng.filaments[f].alb[c];
      eng.filaments[f].mut[c] = mut * Math.exp(FD_STEP);
      const vt = engineChannel(eng, eo, c, n, seed).value;
      eng.filaments[f].mut[c] = mut;
      eng.filaments[f].alb[c] = 1 - (1 - alb) * Math.exp(-FD_STEP);
      const ru = engineChannel(eng, eo, c, n, seed);
      const vu = ru.value;
      eng.filaments[f].alb[c] = alb;
      const dt = vt - v0,
        dv = vu - v0;
      // du = -dt / dv, from two noisy differences. Wiener shrinkage: the estimate dt dv / (dv^2 + se^2) is the
      // minimum mean square error choice, equal to -dt/dv where the pure wall responds to the albedo by more than
      // the standard error of that response (se of the difference of two readings) and going to 0 where it does
      // not (a saturated wall: the albedo does not follow the extinction, and then it does not matter to the
      // mixtures either, they respond to it just as little).
      const se2 = r0.variance + ru.variance;
      du.push(-((dt * dv) / (dv * dv + se2)) * FD_STEP);
    }
    duDtheta.set(f, du);
    rows.set(recipeKey({ slots: [f + 1], ratios: [1] }), {
      slots: [f],
      g: [[0], [0], [0]],
      kappa: kappaOf(value),
      duDtheta: du,
    });
  });
  // 2. the mixtures: one forward difference along the constraint per filament and channel
  recipes.forEach((r, i) => {
    const key = recipeKey(r);
    if (rows.has(key)) return;
    const slots = r.slots.map((s) => s - 1);
    const seed = seed0 + i * 7;
    const eo = engineObs(eng, slots, r.ratios);
    const g: number[][] = [[], [], []];
    const value: RGB = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const v0 = engineChannel(eng, eo, c, photons, seed).value;
      value[c] = v0;
      for (const f of slots) {
        const mut = eng.filaments[f].mut[c];
        const alb = eng.filaments[f].alb[c];
        const du = duDtheta.get(f)![c];
        eng.filaments[f].mut[c] = mut * Math.exp(FD_STEP);
        eng.filaments[f].alb[c] = 1 - (1 - alb) * Math.exp(-du);
        const v1 = engineChannel(eng, eo, c, photons, seed).value;
        eng.filaments[f].mut[c] = mut;
        eng.filaments[f].alb[c] = alb;
        g[c].push((v1 - v0) / FD_STEP);
      }
    }
    rows.set(key, { slots, g, kappa: kappaOf(value) });
  });
  return rows;
}

export interface ParamCoverage {
  channel: number;
  /** information of the data about ln mu_t (marginal, after the albedo constraint), 1 / ln-unit^2 */
  dataInfo: number;
  /** posterior sd of ln mu_t */
  sd: number;
  /** data information over prior information: at least 1 is constrained */
  ratio: number;
  constrained: boolean;
}

export interface MaterialCoverage {
  /** 1-based slot */
  slot: number;
  id?: string;
  name: string;
  /** accepted pure observations of this material (solo cell, reference strip) */
  pure: number;
  /** accepted cells that mix it with another material */
  mixtures: number;
  /** the shared references (K and W strips) that are in the accepted set, when this material is not one of them */
  sharedRefs: { black: boolean; white: boolean };
  /** the albedo is fixed by an accepted pure observation ('measured') or stays at the published colour ('prior') */
  albedo: 'measured' | 'prior';
  mut: ParamCoverage[];
  state: 'calibrated' | 'estimated';
  /** plain request when a reshoot of named cells would change the state */
  reshoot?: string;
}

export interface CardCoverage {
  stage: CoverageStage;
  /** recipe cells counted (references are not) and observations used (references included) */
  recipeCells: number;
  observations: number;
  materials: MaterialCoverage[];
  /** 0-based filaments whose optics the card determines */
  calibrated: number[];
}

export interface CoverageInput {
  /** the observations of this stage (recipes, 1-based slots); pure ones included */
  recipes: Recipe[];
  /** how many of them are colour cells (the rest are references) */
  cells: number;
  stage: CoverageStage;
  materials: { slot: number; id?: string; name: string }[];
  /** 1-based slots of the K and W reference filaments, when the card has them */
  refs: { black?: number; white?: number };
}

/** The coverage of a set of observations from precomputed rows. */
export function coverageOf(
  rows: Map<string, RecipeRow>,
  inp: CoverageInput,
  model?: Pick<Model, 'filaments'>,
): CardCoverage {
  const fil = [...new Set(inp.recipes.flatMap((r) => r.slots))].sort(
    (a, b) => a - b,
  );
  const idx = new Map(fil.map((s, i) => [s, i]));
  const n = fil.length;
  const sigma = PHOTO_NOISE_DE00;
  const prior = 1 / MU_PRIOR_SD ** 2;
  // information matrix per channel over the filaments of the observations
  const info = [0, 1, 2].map(() =>
    Array.from({ length: n }, () => new Array(n).fill(0) as number[]),
  );
  for (const r of inp.recipes) {
    if (r.slots.length < 2) continue;
    const row = rows.get(recipeKey(r));
    if (!row) continue;
    for (let c = 0; c < 3; c++) {
      const g = row.g[c].map((v) => row.kappa[c] * v);
      row.slots.forEach((f, a) =>
        row.slots.forEach((f2, b) => {
          info[c][idx.get(f + 1)!][idx.get(f2 + 1)!] +=
            (g[a] * g[b]) / sigma ** 2;
        }),
      );
    }
  }
  const pure = new Map<number, number>();
  const mixes = new Map<number, number>();
  for (const r of inp.recipes)
    for (const s of r.slots) {
      const m = r.slots.length === 1 ? pure : mixes;
      m.set(s, (m.get(s) ?? 0) + 1);
    }
  const post = info.map((m) => {
    const a = m.map((row, i) => row.map((v, j) => v + (i === j ? prior : 0)));
    return n ? inverseDiag(a) : [];
  });
  const hasRef = (slot?: number) =>
    slot !== undefined &&
    inp.recipes.some((r) => r.slots.length === 1 && r.slots[0] === slot);
  const materials: MaterialCoverage[] = inp.materials.map((mat) => {
    const i = idx.get(mat.slot);
    const mut: ParamCoverage[] = [0, 1, 2].map((c) => {
      const cov = i === undefined ? 1 / prior : post[c][i];
      const dataInfo = Math.max(0, 1 / cov - prior);
      const ratio = dataInfo / prior;
      return {
        channel: c,
        dataInfo,
        sd: Math.sqrt(cov),
        ratio,
        constrained: ratio >= 1,
      };
    });
    const isRef = mat.slot === inp.refs.black || mat.slot === inp.refs.white;
    const pureN = pure.get(mat.slot) ?? 0;
    const albedo: 'measured' | 'prior' = pureN > 0 ? 'measured' : 'prior';
    const state =
      albedo === 'measured' && mut.every((p) => p.constrained)
        ? 'calibrated'
        : 'estimated';
    return {
      slot: mat.slot,
      ...(mat.id ? { id: mat.id } : {}),
      name: mat.name,
      pure: pureN,
      mixtures: mixes.get(mat.slot) ?? 0,
      sharedRefs: {
        black: !isRef && hasRef(inp.refs.black),
        white: !isRef && hasRef(inp.refs.white),
      },
      albedo,
      mut,
      state,
    };
  });
  void model;
  return {
    stage: inp.stage,
    recipeCells: inp.cells,
    observations: inp.recipes.length,
    materials,
    calibrated: materials
      .filter((m) => m.state === 'calibrated')
      .map((m) => m.slot - 1),
  };
}

/** The recipes that make up a plan's observations (cells first, then the K and W references), 1-based slots. */
export const planRecipes = (plan: CardPlan, accepted?: ReadonlySet<number>) =>
  plan.nubs
    .filter((n) => !accepted || accepted.has(n.index))
    .map((n) => n.recipe);

export interface CoverageOptions {
  photons?: number;
  seed?: number;
  /** stages to compute (default all three; the 'filtered' stage needs a row per candidate: the slowest) */
  stages?: CoverageStage[];
}

/** The coverage of a plan at its three stages (filtered candidates, the card's cells, the accepted cells). */
export function planCoverage(
  model: Model,
  plan: CardPlan,
  accepted: ReadonlySet<number>,
  opts: CoverageOptions = {},
): Partial<Record<CoverageStage, CardCoverage>> {
  const want = new Set(opts.stages ?? ['filtered', 'limited', 'accepted']);
  const refRecipes = [plan.refs.black, plan.refs.white]
    .filter((i): i is number => i !== undefined)
    .map((i) => plan.nubs[i].recipe);
  const filtered = [
    ...(plan.candidates ?? plan.nubs.slice(0, plan.cells).map((n) => n.recipe)),
    ...refRecipes,
  ];
  const limited = planRecipes(plan);
  const all = [...(want.has('filtered') ? filtered : []), ...limited];
  const rows = sensitivityRows(model, all, opts.photons, opts.seed);
  const refs = {
    ...(plan.refs.black !== undefined
      ? { black: plan.nubs[plan.refs.black].recipe.slots[0] }
      : {}),
    ...(plan.refs.white !== undefined
      ? { white: plan.nubs[plan.refs.white].recipe.slots[0] }
      : {}),
  };
  const make = (stage: CoverageStage, recipes: Recipe[], cells: number) =>
    coverageOf(rows, {
      recipes,
      cells,
      stage,
      materials: plan.materials,
      refs,
    });
  const out: Partial<Record<CoverageStage, CardCoverage>> = {};
  if (want.has('filtered'))
    out.filtered = make(
      'filtered',
      filtered,
      filtered.length - refRecipes.length,
    );
  if (want.has('limited')) out.limited = make('limited', limited, plan.cells);
  if (want.has('accepted'))
    out.accepted = make(
      'accepted',
      planRecipes(plan, accepted),
      plan.nubs.filter(
        (n) => accepted.has(n.index) && n.index < plan.cells,
      ).length,
    );
  // a targeted reshoot request: the rejected cells that carry a material that the full card would determine
  const planned = out.limited ?? make('limited', limited, plan.cells);
  out.accepted?.materials.forEach((m, i) => {
    if (m.state === 'calibrated' || planned.materials[i].state !== 'calibrated')
      return;
    const lost = plan.nubs
      .filter(
        (n) =>
          n.index < plan.cells &&
          !accepted.has(n.index) &&
          n.recipe.slots.includes(m.slot),
      )
      .map((n) => n.index + 1);
    m.reshoot = lost.length
      ? `${m.name} stays estimated: photograph the card again so that cell${lost.length === 1 ? '' : 's'} ${lost.join(', ')} can be read.`
      : `${m.name} stays estimated: photograph the card again (its cells were not read).`;
  });
  return out;
}
