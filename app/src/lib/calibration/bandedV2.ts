// Calibration fit of the banded plate under the v2 light model (opt-in; the v1 fit in fit.ts stays the default).
//
// What is fitted. Every interior nub of the banded plate is read as the front wall face at 90 degrees over its own
// interior (a cavity, 12 mm across, far wall of the same recipe), together with the nub's own K and W bands: the same
// wall with the K filament and with the W filament. The likelihood is the JOINT photometric one (fitv2/joint.ts): the
// raw decoded-linear readings of the colour patch, the K band, the W band and the reference nubs are all windows of
// one photo row, each predicted by the model, with the row's light field, black level and sheen as nuisance terms
// eliminated by variable projection. The ratio form (q = (Rx - RK) / (RW - RK) with the model's own RK and RW) is NOT
// used: with the black's optics free it lets the fit shrink the K/W contrast to shrink its residuals (biases K's
// albedo, project/test-prints/black-V/global-refit/README.md). A photo is one plate row.
//
// Free: mut[3] and alb[3] of every filament on the plate, the shared ri. Fixed: g (0), the deposit d (the model's
// value, DEFAULT_DEPOSIT: it is a property of the printer process and is not refitted per user), the cavity interior,
// no roofs. No black patch and no roles (dark and white are empty), so every filament is just optics.
// Prior: the engine's own log-normal prior (sd 0.7) on every mut and a logit prior (sd 1.5) on every albedo, centred
// on the prior model below: grey mu_t = muPrior(hex, TD), the albedo of each channel inverted so that the filament's
// solo wall reproduces its hex (the TD-based prior of the v1 fit, see filaments.ts).
//
// Solvers. Deterministic only: adding-doubling for the 1D stacks (solo walls, the K and W bands) and the 2D cell
// solver for the mixed walls, CELL_COARSE in the first stage and CELL_FAST in the second (hybrid.ts). No Monte Carlo
// anywhere in the fit (the photon counts of the stages only pick the cell fidelity). A row that neither solver takes
// is an error, never a fallback.
//
// Starts. Three (v1 optics, the prior, one Latin-hypercube point) all run the CELL_COARSE stage; the lowest-cost start
// alone continues through CELL_FAST (multi-start with screening).
import type { RGB } from '../color';
import { hexToLin } from '../color';
import { WHITE_LEVEL, muPrior } from '../filaments';
import { backingFor, LINE_WIDTH } from '../lightmodel/v2/backing';
import { adPredictGrad, cellPredictGrad } from '../lightmodel/v2/hybrid';
import {
  CELL_COARSE,
  CELL_FAST,
  COARSE_BELOW,
  routeOf,
} from '../lightmodel/v2/hybrid';
import { cloneModelV2, DEFAULT_DEPOSIT } from '../lightmodel/v2/model';
import type {
  ModelV2,
  ObsGeometry,
  PrintGeometry,
  RecipeRef,
} from '../lightmodel/v2/types';
import { STRIP } from '../strip';
import type { CalPlan } from './print';
import { type MeasuredNub } from './measure';
import type { JointWindow } from './v3/types';
import { runFitV2 } from './fitv2/run';
import type { FitProgress, FitV2Result } from './fitv2/types';

// ---- flag --------------------------------------------------------------------------------------------------------

/**
 * Whether the v2 fit of the banded plate is switched on: `?fitv2` in the page address, or `p3c-recolor.fitv2` = '1' in
 * localStorage. Off by default: the v1 fit (fit.ts) is what the dialog runs.
 */
export function bandedFitV2Enabled(): boolean {
  try {
    if (
      typeof location !== 'undefined' &&
      new URLSearchParams(location.search).has('fitv2')
    )
      return true;
    return (
      typeof localStorage !== 'undefined' &&
      localStorage.getItem('p3c-recolor.fitv2') === '1'
    );
  } catch {
    return false;
  }
}

// ---- observations ------------------------------------------------------------------------------------------------

/** Print geometry of a banded nub: the model's wall loops, no infill (a cavity), the nub as the part thickness. */
export function nubPrintGeometry(m: ModelV2): PrintGeometry {
  return {
    wallLoops: m.depth / LINE_WIDTH,
    lineWidth: LINE_WIDTH,
    infillDensity: 0,
    topShellLayers: 5,
    bottomShellLayers: 3,
    layer: m.layer,
    partThickness: STRIP.nubDiameter,
  };
}

/** The wall face of a nub (or of one of its bands) at 90 degrees, straight on, over its own cavity. */
export function nubGeometry(m: ModelV2, recipe: RecipeRef): ObsGeometry {
  const pg = nubPrintGeometry(m);
  return {
    mode: 'face',
    theta: 90,
    psi: 0,
    depth: pg.wallLoops * pg.lineWidth,
    layer: pg.layer,
    backing: backingFor(pg, 'wall', recipe, { kind: 'cavity' }),
  };
}

/** Relative sd of a window mean from its pixel statistics (band and colour patches are a few hundred pixels). */
export const STAT_REL = 0.01;
/** Window height (mm above the plinth top) of the three patches of a nub: K band, W band, colour (measure.ts BAND_PATCH_MM). */
export const BAND_Z = { k: 1, w: 6.5, colour: 15 } as const;

export interface BandedObsOptions {
  /** The model whose layer and wall depth the geometry takes (default: the prior model's). */
  model: ModelV2;
  /** Relative sd of a window mean (default STAT_REL). */
  statRel?: number;
}

/**
 * Joint-likelihood windows of the measured nubs of a banded plate (wall faces at 90 degrees, one photo per plate row,
 * key `F<row>.0`). Per interior nub: the colour patch (role 'sample') and, when its own bands were read, the K and W
 * band windows. A reference nub (the row's solo K or W) is one window of that role at colour height; it anchors the
 * row's light field and the absolute level. A nub without bands (a flaw, or a single-point normalisation) contributes
 * its colour patch alone. The K and W filament are those of the plan's row references.
 */
export function buildBandedWindows(
  plan: CalPlan,
  measured: MeasuredNub[],
  opts: BandedObsOptions,
): JointWindow[] {
  const m = opts.model;
  const statRel = opts.statRel ?? STAT_REL;
  const kSlot = plan.refs
    .map((r) => (r.black === undefined ? undefined : plan.nubs[r.black]))
    .find((n) => n)?.recipe.slots[0];
  const wSlot = plan.refs
    .map((r) => (r.white === undefined ? undefined : plan.nubs[r.white]))
    .find((n) => n)?.recipe.slots[0];
  const out: JointWindow[] = [];
  const add = (
    nubIdx: number,
    tag: string,
    role: JointWindow['role'],
    recipe: RecipeRef,
    z: number,
    raw: RGB,
  ) => {
    // a window without a positive reading (a skipped or failed patch) carries no information
    if (!raw.every((v) => Number.isFinite(v) && v > 0)) return;
    const nub = plan.nubs[nubIdx];
    const len = plan.rowLens[nub.row] ?? 1;
    out.push({
      id: `nub${nubIdx}:${tag}`,
      photoKey: `F${nub.row}.0`,
      photo: 'F',
      piece: nub.row,
      frame: 0,
      feature: 'wall',
      role,
      recipe,
      geometry: nubGeometry(m, recipe),
      orient: 'wall',
      cls: 'wall',
      group: 0,
      u: len > 1 ? (2 * nub.col) / (len - 1) - 1 : 0,
      z,
      raw: [...raw] as RGB,
      statRel,
      n: 100,
      clipFrac: 0,
      crushFrac: 0,
    });
  };
  for (const mn of measured) {
    const nub = plan.nubs[mn.index];
    if (!nub) continue;
    const recipe: RecipeRef = {
      comps: nub.recipe.slots.map((s) => s - 1),
      ratios: [...nub.recipe.ratios],
    };
    if (nub.role === 'ref') {
      const isK = nub.recipe.slots[0] === kSlot;
      add(mn.index, 'ref', isK ? 'K' : 'W', recipe, BAND_Z.colour, mn.raw);
      continue;
    }
    add(mn.index, 'c', 'sample', recipe, BAND_Z.colour, mn.raw);
    if (mn.bands && kSlot !== undefined && wSlot !== undefined) {
      add(
        mn.index,
        'k',
        'K',
        { comps: [kSlot - 1], ratios: [1] },
        BAND_Z.k,
        mn.bands.k,
      );
      add(
        mn.index,
        'w',
        'W',
        { comps: [wSlot - 1], ratios: [1] },
        BAND_Z.w,
        mn.bands.w,
      );
    }
  }
  return out;
}

// ---- prior model and starts --------------------------------------------------------------------------------------

export interface PriorFilament {
  hex: string;
  /** published transmission distance, mm */
  td?: number;
}

export interface SharedV2Terms {
  ri: number;
  layer: number;
  depth: number;
}

/** Deterministic value of a recipe: adding-doubling when the stack is 1D, else the cell solver (CELL_FAST). */
export function detPredict(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  cell = CELL_FAST,
): RGB {
  const route = routeOf(m, recipe, geom, {}, { cell: true });
  if (route === 'ad')
    return adPredictGrad(m, recipe, geom, { grad: false }).value;
  if (route === 'cell')
    return cellPredictGrad(m, recipe, geom, { grad: false, cell }).value;
  throw new Error(`no deterministic solver for this geometry (route ${route})`);
}

/** Albedo of one channel whose solo wall (cavity geometry) has linear reflectance `target`, by bisection. */
export function invertSoloAlbedo(
  base: ModelV2,
  f: number,
  ch: number,
  target: number,
  tol = 1e-4,
): number {
  const m = cloneModelV2(base);
  const recipe: RecipeRef = { comps: [f], ratios: [1] };
  const geom = nubGeometry(m, recipe);
  const at = (a: number): number => {
    m.filaments[f].alb = [a, a, a];
    return detPredict(m, recipe, geom, CELL_COARSE)[ch];
  };
  let lo = 0.0005;
  let hi = 0.9999;
  if (at(hi) <= target) return hi;
  if (at(lo) >= target) return lo;
  for (let i = 0; i < 40 && hi - lo > tol; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The solo-wall target of a filament: its hex in white-normalised linear light (v1 modelSteps convention). */
const soloTarget = (hex: string): RGB =>
  hexToLin(hex).map((v) => Math.max(0.02, v * WHITE_LEVEL)) as RGB;

/**
 * The prior model: grey mu_t = muPrior(hex, TD), the albedo of each channel inverted on the deterministic solo wall,
 * cavity interior, deposit DEFAULT_DEPOSIT, no roles.
 */
export function priorModelV2(
  filaments: PriorFilament[],
  shared: SharedV2Terms,
): ModelV2 {
  const m: ModelV2 = {
    family: 'v2',
    filaments: filaments.map((f) => {
      const mu = muPrior(f.hex, f.td);
      return { mut: [mu, mu, mu] as RGB, alb: [0.9, 0.9, 0.9] as RGB };
    }),
    ri: shared.ri,
    interior: { kind: 'cavity' },
    layer: shared.layer,
    depth: shared.depth,
    blackModel: 'patch',
    deposit: DEFAULT_DEPOSIT,
    dark: [],
    white: [],
  };
  filaments.forEach((f, i) => {
    const t = soloTarget(f.hex);
    for (let c = 0; c < 3; c++)
      m.filaments[i].alb[c] = invertSoloAlbedo(m, i, c, t[c]);
  });
  m.measuredBase = filaments.map((f) => soloTarget(f.hex));
  return m;
}

/** mulberry32 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Half-width of the Latin-hypercube box of log mu_t around the prior: two prior sd (sd 0.7 of the engine). */
export const LHS_LOG_MUT = 1.4;
/** Number of strata of the Latin hypercube and the stratum the third start takes. */
export const LHS_STRATA = 3;
export const LHS_STRATUM = 2;
export const LHS_SEED = 20261210;

/**
 * One point of a Latin hypercube over (log mu_t of each filament), `LHS_STRATA` strata per dimension, stratum
 * `LHS_STRATUM` of a seeded permutation in every dimension: log mu_t = log prior + LHS_LOG_MUT (2u - 1). The albedo
 * of each channel is then inverted on the solo wall at that mu_t so that the start still reproduces the hex.
 */
export function lhsStart(
  prior: ModelV2,
  free: number[],
  hexes: string[],
): ModelV2 {
  const r = rng(LHS_SEED + free.length);
  const m = cloneModelV2(prior);
  for (const f of free) {
    const dims = [0, 1, 2];
    for (const c of dims) {
      const perm = [...Array(LHS_STRATA).keys()];
      for (let i = perm.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [perm[i], perm[j]] = [perm[j], perm[i]];
      }
      const u = (perm[LHS_STRATUM] + r()) / LHS_STRATA;
      m.filaments[f].mut[c] =
        prior.filaments[f].mut[c] * Math.exp(LHS_LOG_MUT * (2 * u - 1));
    }
    const t = soloTarget(hexes[f]);
    for (let c = 0; c < 3; c++)
      m.filaments[f].alb[c] = invertSoloAlbedo(m, f, c, t[c]);
  }
  return m;
}

// ---- the fit -----------------------------------------------------------------------------------------------------

/** One stage of the deterministic profile: `photons` only picks the cell fidelity (COARSE below COARSE_BELOW). */
export interface DetStage {
  photons: number;
  maxIter: number;
  /** LM rounds, the model-error scales re-estimated in between (joint fit) */
  rounds: number;
}
/** CELL_COARSE first (one round), then CELL_FAST (two rounds, the model-error scales estimated). */
export const DET_STAGES: DetStage[] = [
  { photons: 4000, maxIter: 12, rounds: 1 },
  { photons: COARSE_BELOW, maxIter: 8, rounds: 2 },
];

export interface BandedFitInput {
  plan: CalPlan;
  measured: MeasuredNub[];
  /** hex and TD of the set's filaments in model order (slot - 1) */
  filaments: PriorFilament[];
  shared: SharedV2Terms;
  /** v1 optics of the set (library or hex/TD defaults) for the first start; absent: the start repeats the prior */
  v1Optics?: { mut: RGB; alb: RGB }[];
  /** the deposit (default DEFAULT_DEPOSIT); held fixed in the fit */
  deposit?: number;
  /** 0-based filaments allowed to move (new filaments only); default every filament on the plate */
  free?: number[];
  /** which starts to run, in order (default all three); a test or a quick pass may use fewer */
  starts?: ('v1' | 'prior' | 'lhs')[];
  /** stages of the deterministic profile (default DET_STAGES) */
  stages?: DetStage[];
  /** relative sd of a window mean (default STAT_REL) */
  statRel?: number;
  workers?: number;
  signal?: AbortSignal;
  onProgress?: (p: FitProgress & { start: number }) => void;
}

export interface BandedFitResult {
  result: FitV2Result;
  /** 0-based filaments the fit moved (the ones on the plate) */
  free: number[];
  /** name and screening-stage cost of every start; `best` indexes the one continued */
  starts: { name: 'v1' | 'prior' | 'lhs'; cost: number; stopReason?: string }[];
  best: number;
  windows: JointWindow[];
  /** distinct predictions by route (all 'ad' or 'cell') */
  routes: Record<'ad' | 'cell', number>;
}

/** Fit the banded plate under the v2 model: three deterministic starts, the lowest cost kept. */
export async function fitBandedV2(
  input: BandedFitInput,
): Promise<BandedFitResult> {
  const prior = priorModelV2(input.filaments, input.shared);
  if (input.deposit !== undefined) prior.deposit = input.deposit;
  const windows = buildBandedWindows(input.plan, input.measured, {
    model: prior,
    statRel: input.statRel,
  });
  if (!windows.length) throw new Error('No measured nubs to fit');
  const routes = { ad: 0, cell: 0 };
  const seen = new Set<string>();
  for (const w of windows) {
    const key = JSON.stringify([w.recipe, w.geometry]);
    if (seen.has(key)) continue;
    seen.add(key);
    const route = routeOf(prior, w.recipe, w.geometry, {}, { cell: true });
    if (route !== 'ad' && route !== 'cell')
      throw new Error(
        `banded v2 fit: window ${w.id} has no deterministic solver (route ${route})`,
      );
    routes[route]++;
  }
  const onPlate = [...new Set(windows.flatMap((w) => w.recipe.comps))].sort(
    (a, b) => a - b,
  );
  const free = input.free
    ? onPlate.filter((f) => input.free!.includes(f))
    : onPlate;
  if (!free.length) throw new Error('banded v2 fit: no filament to fit');
  const v1 = cloneModelV2(prior);
  if (input.v1Optics)
    for (const f of free)
      if (input.v1Optics[f]) {
        v1.filaments[f].mut = [...input.v1Optics[f].mut] as RGB;
        v1.filaments[f].alb = [...input.v1Optics[f].alb] as RGB;
      }
  const make: Record<'v1' | 'prior' | 'lhs', () => ModelV2> = {
    v1: () => v1,
    prior: () => prior,
    lhs: () =>
      lhsStart(
        prior,
        free,
        input.filaments.map((f) => f.hex),
      ),
  };
  const starts = (input.starts ?? ['v1', 'prior', 'lhs']).map((name) => ({
    name,
    model: make[name](),
  }));
  const stages = input.stages ?? DET_STAGES;
  // multi-start with screening: every start runs the first stage (CELL_COARSE); the lowest-cost start alone continues
  // through the remaining stages (CELL_FAST)
  const runStage = (st: DetStage, at: ModelV2, s: number) =>
    runFitV2(prior, [], {
      blackModel: 'patch',
      interior: 'cavity',
      free,
      photons: st.photons,
      maxIter: st.maxIter,
      joint: { windows, bleed: false, rounds: st.rounds },
      hybrid: { cell: true },
      startModel: at,
      workers: input.workers,
      signal: input.signal,
      onProgress: input.onProgress
        ? (p) => input.onProgress!({ ...p, start: s })
        : undefined,
    });
  const runs: FitV2Result[] = [];
  for (let s = 0; s < starts.length; s++)
    runs.push(await runStage(stages[0], starts[s].model, s));
  const screened = runs.map((r) => r.cost ?? Infinity);
  let best = 0;
  runs.forEach((r, i) => {
    if ((r.cost ?? Infinity) < (runs[best].cost ?? Infinity)) best = i;
  });
  for (const st of stages.slice(1))
    runs[best] = await runStage(st, runs[best].model, best);
  return {
    result: runs[best],
    free,
    starts: runs.map((_, i) => ({
      name: starts[i].name,
      cost: screened[i],
      stopReason: runs[i].stopReason,
    })),
    best,
    windows,
    routes,
  };
}
