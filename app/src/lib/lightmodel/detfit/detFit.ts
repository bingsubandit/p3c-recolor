// The card fit without Monte Carlo noise (project plan 3A.3, candidate D): the objective, prior, bounds and start of
// the photon fit (calibrate.ts, `lmmap`), solved by adding-doubling (single filaments) and the cell solver with
// adjoint slopes (mixes). Not reachable from the app.
//
// Two stages: a coarse mesh finds the neighbourhood, the fine mesh decides the result, so the coarse mesh can change
// the time and not the answer. Each stage freezes its cell meshes at its start: a mesh that follows mu_t makes the
// cost jump.
import { deltaE00, linToLab, type RGB } from '../../color';
import { engineModel, engineObs } from '../engine';
import {
  fitSearchSettings,
  type FitOptions,
  type FitResult,
  type Observation,
} from '../calibrate';
import { cloneModel, type Model } from '../model';
import { MC_TARGET_DE00 } from '../photonBudget';
import type { CellOptions } from '../v2/cell2d';
import { buildKernelInput } from '../v2/predict';
import type { KernelInput, ModelV2 } from '../v2/types';
import { tieAlbedo } from './albedo';
import { marquardt, type Linearised, type StopReason } from './marquardt';
import {
  solveRowsHere,
  type RowJob,
  type RowResult,
  type RowSolver,
} from './rows';

/** Coarse stage: about 8 ms per mix and channel with slopes. */
export const DET_COARSE: CellOptions = {
  n: 4,
  nPhi: 4,
  coneNs: 2,
  conePh: 4,
  tauZ: 0.4,
  hz: 0.08,
  tau0: 0.4,
  rho: 1.6,
  hx: 0.3,
  tol: 1e-4,
};
/**
 * Fine stage. The camera cone is the one the solver gate holds against the kernel (sims/fitdet-gate0.sim.ts): 8 x 48,
 * after 6 x 24 failed it.
 */
export const DET_FINE: CellOptions = {
  n: 6,
  nPhi: 10,
  coneNs: 8,
  conePh: 48,
  tauZ: 0.15,
  tau0: 0.2,
  hx: 0.2,
  tol: 1e-5,
};
/**
 * A remaining step under MC_SHARE of the standard error that the photo noise leaves: the expected decrease in cost
 * units is half the square of that step in dE00.
 */
export const DET_TOLERANCE = MC_TARGET_DE00 ** 2 / 2;
/** safety cap of the steps of one stage; reaching it is reported as not converged */
const MAX_STEPS = 40;
/** observations at this angle or steeper are walls, the only surface this fit solves */
const WALL_ANGLE = 89.9;
/** central-difference step of the residual in linear RGB: relative, with a floor for black patches */
const RGB_STEP = 1e-4;
const RGB_FLOOR = 1e-3;

export interface DetFitOptions extends Pick<
  FitOptions,
  'free' | 'priorSigma' | 'onProgress'
> {
  /** where the rows are solved (default: this thread) */
  solveRows?: RowSolver;
  /** coarse and fine mesh (tests and numerical-error studies) */
  meshes?: readonly [CellOptions, CellOptions];
  /** expected remaining decrease to stop at (default DET_TOLERANCE) */
  tolerance?: number;
  /** safety cap per stage */
  maxSteps?: number;
  /**
   * where the search starts (numerical-error studies); the prior and the bounds stay centred on the fitted model.
   * Default: the fitted model.
   */
  start?: Model;
  /** test runs only: after this many ms the fit ends at its best point, not converged (default: no limit) */
  timeLimitMs?: number;
}

export interface DetFitResult extends FitResult {
  /** false: the fine stage stopped for another reason than its tolerance; the result must not pass as converged */
  converged: boolean;
  stop: StopReason;
  /** accepted steps of the coarse and the fine stage */
  coarseSteps: number;
  fineSteps: number;
}

/** A fitted parameter: ln mu_t of one filament in one channel. */
interface Key {
  f: number;
  c: number;
}

/** One observation as the fit sees it. */
interface Row {
  obs: Observation;
  lab: [number, number, number];
  /** kernel input of one channel of the recipe for the optics of `m` */
  input: (m: ModelV2, c: number) => KernelInput;
}

function makeRow(m: ModelV2, obs: Observation): Row {
  if (obs.angle < WALL_ANGLE)
    throw new Error('det fit: wall observations only');
  const { recipe, geom } = engineObs(m, obs.slots, obs.ratios);
  return {
    obs,
    lab: linToLab(obs.measuredLin),
    input: (model, c) => {
      const built = buildKernelInput(model, recipe, geom, c, 1, 0);
      if (Object.keys(built.derived).length)
        throw new Error('det fit: dispersed materials are not supported');
      return built.input;
    },
  };
}

/** The parameter point as optics: mu_t from x, albedo tied to each filament's pure patch. */
class Optics {
  readonly model: ModelV2;
  /** d albedo / d ln mu_t per key */
  readonly dAlb: number[];
  private readonly keys: Key[];
  private readonly targets: (RGB | undefined)[];

  constructor(model0: Model, keys: Key[], targets: (RGB | undefined)[]) {
    this.model = engineModel(model0);
    this.keys = keys;
    this.targets = targets;
    this.dAlb = keys.map(() => 0);
  }

  moveTo(x: number[]): void {
    this.keys.forEach(({ f, c }, k) => {
      const optics = this.model.filaments[f];
      optics.mut[c] = Math.exp(x[k]);
      const target = this.targets[f]?.[c];
      if (target === undefined) return;
      const tied = tieAlbedo(this.model, f, c, target);
      optics.alb[c] = tied.alb;
      this.dAlb[k] = tied.dAlbDlnMu;
    });
  }
}

/** Lab difference scaled by dE00 / dE76, so that the squared norm of the three residuals is dE00 squared. */
function residual(lin: RGB, target: [number, number, number]): number[] {
  const lab = linToLab(lin);
  const d = [lab[0] - target[0], lab[1] - target[1], lab[2] - target[2]];
  const norm = Math.hypot(d[0], d[1], d[2]);
  const w = norm > 1e-9 ? deltaE00(lab, target) / norm : 1;
  return [w * d[0], w * d[1], w * d[2]];
}

/** d residual / d linear RGB (3 x 3) by central differences. */
function residualSlopes(lin: RGB, target: [number, number, number]) {
  const columns = [0, 1, 2].map((c) => {
    const h = RGB_STEP * Math.max(lin[c], RGB_FLOOR);
    const up: RGB = [...lin];
    const down: RGB = [...lin];
    up[c] += h;
    down[c] -= h;
    const a = residual(up, target);
    const b = residual(down, target);
    return a.map((v, i) => (v - b[i]) / (2 * h));
  });
  return [0, 1, 2].map((i) => columns.map((column) => column[i]));
}

interface FitPoint extends Linearised {
  /** predicted linear RGB of the rows */
  lins: RGB[];
}

interface Problem {
  rows: Row[];
  keys: Key[];
  x0: number[];
  priorSigma: number;
  optics: Optics;
  solveRows: RowSolver;
}

/** The three channel jobs of a row for the optics `m`. */
function channelJobs(row: Row, m: ModelV2, cell: CellOptions): RowJob[] {
  const solo = row.obs.slots.length === 1 ? row.obs.slots[0] : undefined;
  return [0, 1, 2].map((c) => ({ input: row.input(m, c), solo, cell }));
}

/** The jobs of the fitted rows, each channel on the mesh it was first solved with in this stage. */
function frozenMeshJobs(
  p: Problem,
  cell: CellOptions,
  meshes: Map<number, Float64Array>,
): RowJob[] {
  return p.rows
    .flatMap((row) => channelJobs(row, p.optics.model, cell))
    .map((job, j) => {
      if (!meshes.has(j))
        meshes.set(j, Float64Array.from(job.input.materials.mut));
      return { ...job, cell: { ...cell, meshMut: meshes.get(j) } };
    });
}

/** The three rows of the Jacobian of one observation: its residual by the parameters. */
function rowJacobian(
  p: Problem,
  row: Row,
  x: number[],
  lin: RGB,
  channels: RowResult[],
): number[][] {
  // d linear RGB / d parameter, per channel
  const dLin = channels.map((solved, c) =>
    p.keys.map((key, k) => {
      if (key.c !== c || !row.obs.slots.includes(key.f)) return 0;
      const byMut = solved.dMut[key.f] * Math.exp(x[k]);
      return byMut + solved.dAlb[key.f] * p.optics.dAlb[k];
    }),
  );
  return residualSlopes(lin, row.lab).map((dr) =>
    p.keys.map(
      (_, k) => dr[0] * dLin[0][k] + dr[1] * dLin[1][k] + dr[2] * dLin[2][k],
    ),
  );
}

/** Residuals and Jacobian at x: data rows in dE00, then the Gaussian prior on ln mu_t around x0. */
async function linearise(
  p: Problem,
  x: number[],
  cell: CellOptions,
  meshes: Map<number, Float64Array>,
): Promise<FitPoint> {
  p.optics.moveTo(x);
  const solved = await p.solveRows(frozenMeshJobs(p, cell, meshes));
  const r: number[] = [];
  const J: number[][] = [];
  const lins: RGB[] = [];
  p.rows.forEach((row, i) => {
    const channels = solved.slice(3 * i, 3 * i + 3);
    const lin = channels.map((s) => s.value) as RGB;
    lins.push(lin);
    r.push(...residual(lin, row.lab));
    J.push(...rowJacobian(p, row, x, lin, channels));
  });
  x.forEach((v, k) => {
    r.push((v - p.x0[k]) / p.priorSigma);
    J.push(x.map((_, j) => (j === k ? 1 / p.priorSigma : 0)));
  });
  return { r, J, lins };
}

/** Predictions of rows for optics as they are (no albedo tie). */
async function predictRows(
  solveRows: RowSolver,
  rows: Row[],
  m: ModelV2,
  cell: CellOptions,
): Promise<RGB[]> {
  const solved = await solveRows(
    rows
      .flatMap((row) => channelJobs(row, m, cell))
      .map((job) => ({ ...job, valueOnly: true })),
  );
  return rows.map(
    (_, i) => [0, 1, 2].map((c) => solved[3 * i + c].value) as RGB,
  );
}

/** The patch an albedo is tied to: the filament's own wall, else its measured base colour. */
function pureTarget(
  model: Model,
  obs: Observation[],
  f: number,
): RGB | undefined {
  const pure = obs.find((o) => o.slots.length === 1 && o.slots[0] === f);
  return pure?.measuredLin ?? model.measuredBase?.[f];
}

function fittedModel(model0: Model, optics: ModelV2, keys: Key[]): Model {
  const model = cloneModel(model0);
  for (const { f, c } of keys) {
    model.filaments[f].mut[c] = optics.filaments[f].mut[c];
    model.filaments[f].alb[c] = optics.filaments[f].alb[c];
  }
  return model;
}

/** the progress figure: summed dE00 of the fitted rows */
const objective = (rows: Row[], lins: RGB[]) =>
  rows.reduce((s, row, i) => s + deltaE00(linToLab(lins[i]), row.lab), 0);

async function fitCore(
  model0: Model,
  targets: number[],
  obs: Observation[],
  opts: DetFitOptions,
): Promise<DetFitResult> {
  const settings = fitSearchSettings();
  const limit = opts.timeLimitMs;
  const begun = performance.now();
  const expired =
    limit === undefined ? undefined : () => performance.now() - begun >= limit;
  const keys = targets.flatMap((f) => [0, 1, 2].map((c) => ({ f, c })));
  const optics = new Optics(
    model0,
    keys,
    model0.filaments.map((_, f) => pureTarget(model0, obs, f)),
  );
  const all = obs.map((o) => makeRow(optics.model, o));
  const inScope = (row: Row) => row.obs.slots.some((s) => targets.includes(s));
  const p: Problem = {
    rows: all.filter(inScope),
    keys,
    x0: keys.map(({ f, c }) => Math.log(model0.filaments[f].mut[c])),
    priorSigma: opts.priorSigma ?? settings.priorSigma,
    optics,
    solveRows: opts.solveRows ?? solveRowsHere,
  };
  const meshes = opts.meshes ?? [DET_COARSE, DET_FINE];
  const fine = meshes[1];
  const beforeLin = await predictRows(
    p.solveRows,
    all,
    engineModel(model0),
    fine,
  );

  const lo = p.x0.map((v) => v - Math.log(settings.muBox));
  const hi = p.x0.map((v) => v + Math.log(settings.muBox));
  const runStage = (x: number[], stage: 0 | 1) => {
    const frozen = new Map<number, Float64Array>();
    return marquardt(x, {
      lo,
      hi,
      evaluate: (at) => linearise(p, at, meshes[stage], frozen),
      tolerance: opts.tolerance ?? DET_TOLERANCE,
      // the fine mesh decides the result: at least one step on it
      minSteps: stage,
      maxSteps: opts.maxSteps ?? MAX_STEPS,
      expired,
      onStep: (step, at) =>
        opts.onProgress?.(
          (stage + 1 - 2 ** -step) / 2,
          objective(p.rows, at.lins),
        ),
    });
  };
  const { start } = opts;
  const first = start
    ? keys.map(({ f, c }) => Math.log(start.filaments[f].mut[c]))
    : p.x0;
  const coarse = await runStage(first, 0);
  const result = await runStage(coarse.x, 1);
  optics.moveTo(result.x);

  // a row without a fitted filament is predicted as before
  const afterLin = all.map((row, i) =>
    inScope(row) ? result.at.lins[p.rows.indexOf(row)] : beforeLin[i],
  );
  const model = fittedModel(model0, optics.model, keys);
  opts.onProgress?.(1, objective(p.rows, result.at.lins));
  return {
    optics: targets.length === 1 ? model.filaments[targets[0]] : undefined,
    model,
    before: all.map((row, i) => deltaE00(linToLab(beforeLin[i]), row.lab)),
    after: all.map((row, i) => deltaE00(linToLab(afterLin[i]), row.lab)),
    converged: result.stop === 'tolerance',
    stop: result.stop,
    coarseSteps: coarse.steps,
    fineSteps: result.steps,
  };
}

/** Fit one filament, as `fitFilament` does. */
export function fitFilamentDet(
  model: Model,
  slotIndex: number,
  observations: Observation[],
  opts: DetFitOptions = {},
): Promise<DetFitResult> {
  return fitCore(model, [slotIndex], observations, opts);
}

/** Jointly fit every filament that appears in the observations, as `fitAll` does. */
export function fitAllDet(
  model: Model,
  observations: Observation[],
  opts: DetFitOptions = {},
): Promise<DetFitResult> {
  const used = new Set(observations.flatMap((o) => o.slots));
  const free = opts.free ? new Set(opts.free) : null;
  return fitCore(
    model,
    [...used].filter((f) => !free || free.has(f)).sort((a, b) => a - b),
    observations,
    opts,
  );
}
