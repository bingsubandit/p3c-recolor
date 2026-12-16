// Fit + rebake orchestration. The fit runs in a worker (it is seconds of synchronous Monte Carlo);
// bakeTable has its own worker pool. Both fall back to the main thread where Worker is missing (node).
import {
  fitAll,
  type FitOptions,
  type FitResult,
  type Observation,
} from '../lightmodel/calibrate';
import {
  bakeTable,
  type BakeOptions,
  type RecipeTable,
} from '../lightmodel/bake';
import { bakeSnapshot } from '../lightmodel/bakeCore';
import type { Model } from '../lightmodel/model';
import { median } from './stats';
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
  return new Promise((resolve, reject) => {
    const w = new FitWorker();
    const stop = (err: unknown) => {
      w.terminate();
      reject(err);
    };
    signal?.addEventListener('abort', () =>
      stop(new DOMException('aborted', 'AbortError')),
    );
    w.onmessage = (e: MessageEvent<FitMessage>) => {
      if (e.data.type === 'progress') onProgress?.(e.data.fraction);
      else {
        w.terminate();
        resolve(e.data.result);
      }
    };
    w.onerror = (e) => stop(e.error ?? new Error(e.message));
    w.postMessage({
      snapshot: bakeSnapshot(model),
      obs,
      opts: fo,
    } satisfies FitJob);
  });
}

export interface CalibrateResult {
  fit: FitResult;
  summary: FitSummary;
  table: RecipeTable;
}

/** Fit from `model`, then bake a full table from the fitted model. */
export async function fitAndBake(
  model: Model,
  obs: Observation[],
  base: RecipeTable,
  opts: {
    fit?: RunFitOptions;
    photons?: number;
    /** 90-degree column on the engine (default: planned photons); `false` keeps the v1 kernel */
    engine90?: BakeOptions['engine90'] | false;
    workers?: number;
    onFit?: (fraction: number) => void;
    onBake?: (done: number, total: number) => void;
    onStage?: (s: 'fit' | 'bake') => void;
    signal?: AbortSignal;
  } = {},
): Promise<CalibrateResult> {
  opts.onStage?.('fit');
  const fit = await runFit(model, obs, {
    ...opts.fit,
    onProgress: opts.onFit,
    signal: opts.signal,
  });
  opts.onStage?.('bake');
  const table = await bakeTable(fit.model, {
    base,
    photons: opts.photons,
    ...(opts.engine90 === false ? {} : { engine90: opts.engine90 ?? {} }),
    workers: opts.workers,
    onProgress: opts.onBake,
    signal: opts.signal,
  });
  // a fitted table is no longer the uncalibrated hex/TD estimate
  delete (table as { uncalibrated?: boolean }).uncalibrated;
  return { fit, summary: summarizeFit(obs, fit), table };
}
