// Fit + rebake orchestration. The fit runs in a worker (it is seconds of synchronous Monte Carlo);
// bakeTable has its own worker pool. Both fall back to the main thread where Worker is missing (node).
import {
  fitAll,
  type FitOptions,
  type FitResult,
  type Observation,
} from '../lightmodel/calibrate';
import { bakeTable, type BakeOptions } from '../lightmodel/bake';
import { planRecipes } from '../lightmodel/model';
import type { Table } from '../optimizer';
import { bakeSnapshot } from '../lightmodel/bakeCore';
import type { Model } from '../lightmodel/model';
import { median } from './stats';
import { runWorkerOnce } from '../workers';
import FitWorker from './fit.worker?worker&inline';
import type { FitMessage, FitJob } from './fit.worker';

export interface FilamentSummary {
  /** 0-based filament index */
  filament: number;
  n: number;
  before: number;
  after: number;
}
export interface FitSummary {
  before: number;
  after: number;
  perFilament: FilamentSummary[];
}

/** Median dE00 per filament (observations containing it) and overall, before/after the fit. */
export function summarizeFit(obs: Observation[], res: FitResult): FitSummary {
  const perFilament: FilamentSummary[] = [];
  for (let f = 0; f < res.model.filaments.length; f++) {
    const idx = obs
      .map((o, i) => (o.slots.includes(f) ? i : -1))
      .filter((i) => i >= 0);
    if (!idx.length) continue;
    perFilament.push({
      filament: f,
      n: idx.length,
      before: median(idx.map((i) => res.before[i])),
      after: median(idx.map((i) => res.after[i])),
    });
  }
  return { before: median(res.before), after: median(res.after), perFilament };
}

export interface RunFitOptions extends Omit<FitOptions, 'onProgress'> {
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export function runFit(
  model: Model,
  obs: Observation[],
  opts: RunFitOptions = {},
): Promise<FitResult> {
  const { onProgress, signal, ...fo } = opts;
  if (typeof Worker === 'undefined') {
    return Promise.resolve(
      fitAll(model, obs, { ...fo, onProgress: (f) => onProgress?.(f) }),
    );
  }
  return runWorkerOnce<FitResult, FitMessage>(
    new FitWorker(),
    {
      snapshot: bakeSnapshot(model),
      obs,
      opts: fo,
    } satisfies FitJob,
    {
      signal,
      onMessage: (m) => {
        if (m.type === 'progress') {
          onProgress?.(m.fraction);
          return undefined;
        }
        return { value: m.result };
      },
    },
  );
}

export interface CalibrateResult {
  fit: FitResult;
  summary: FitSummary;
  table: Table;
}

/** The full table of a fitted model, to take the place of `base`. */
export async function bakeFitted(
  model: Model,
  base: Table,
  opts: {
    photons?: number;
    engine90?: BakeOptions['engine90'] | false;
    /** the set's see-through filaments (filaments.ts, `seeThroughBake`) */
    seeThrough?: BakeOptions['seeThrough'];
    workers?: number;
    onBake?: (done: number, total: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<Table> {
  // no more components per mix than the replaced table holds (the printer's mix limit)
  const limit = Math.max(...base.recipes.map((r) => r.c.length));
  const specs = planRecipes(model.filaments.length).specs.filter(
    (s) => s.comps.length <= limit,
  );
  const baked = await bakeTable(model, {
    base,
    specs,
    photons: opts.photons,
    ...(opts.engine90 === false ? {} : { engine90: opts.engine90 ?? {} }),
    workers: opts.workers,
    seeThrough: opts.seeThrough,
    onProgress: opts.onBake,
    signal: opts.signal,
  });
  const table: Table = { ...baked, filaments: base.filaments };
  // a fitted table is no longer the uncalibrated hex/TD estimate
  delete (table as { uncalibrated?: boolean }).uncalibrated;
  return table;
}

/** Fit from `model`, then bake a full table from the fitted model. */
export async function fitAndBake(
  model: Model,
  obs: Observation[],
  base: Table,
  opts: {
    fit?: RunFitOptions;
    photons?: number;
    /** 90-degree column on the engine (default: planned photons); `false` keeps the v1 kernel */
    engine90?: BakeOptions['engine90'] | false;
    /** see `bakeFitted` */
    seeThrough?: BakeOptions['seeThrough'];
    workers?: number;
    onFit?: (fraction: number) => void;
    onBake?: (done: number, total: number) => void;
    onStage?: (s: 'fit' | 'bake') => void;
    signal?: AbortSignal;
    /** true: the fitted model is of no use, and no table is baked (`table` is then `base`) */
    skipBake?: (fit: FitResult) => boolean;
  } = {},
): Promise<CalibrateResult> {
  opts.onStage?.('fit');
  const fit = await runFit(model, obs, {
    ...opts.fit,
    onProgress: opts.onFit,
    signal: opts.signal,
  });
  if (opts.skipBake?.(fit))
    return { fit, summary: summarizeFit(obs, fit), table: base };
  opts.onStage?.('bake');
  const table = await bakeFitted(fit.model, base, opts);
  return { fit, summary: summarizeFit(obs, fit), table };
}
