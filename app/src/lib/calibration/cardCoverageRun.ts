// Runs the coverage computation (cardCoverage.ts, seconds of Monte Carlo) in a worker, on the main thread where
// Worker is missing (node, jsdom).
import type { RGB } from '../color';
import { ESTIMATE_SEED } from '../genericOptics';
import { type FilamentSet } from '../filaments';
import type { Model } from '../lightmodel/model';
import type { CardPlan } from './card';
import {
  planCoverage,
  type CoverageStage,
  type RecipeRow,
} from './cardCoverage';
import { estimateAway } from '../userState/estimates';
import { runWorkerOnce } from '../workers';
import CoverageWorker from './coverage.worker?worker&inline';
import type { CoverageJob, CoverageResult, RowsJob } from './coverage.worker';
import {
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
  type MeasuredNub,
} from './measure';

/**
 * The standard error of each measured nub's reading in the model's reflectance scale, by nub index: `relSe` is
 * relative to the references, the model scale spans (white base - black base).
 */
export function readingSes(
  measured: readonly Pick<
    MeasuredNub,
    'index' | 'relSe' | 'whiteBase' | 'blackBase'
  >[],
): [number, RGB][] {
  return measured.flatMap((m) => {
    if (!m.relSe) return [];
    const w = m.whiteBase ?? DEFAULT_WHITE_BASE;
    const k = m.blackBase ?? DEFAULT_BLACK_BASE;
    return [
      [
        m.index,
        [0, 1, 2].map((c) => m.relSe![c] * Math.abs(w[c] - k[c])) as RGB,
      ] as [number, RGB],
    ];
  });
}

/**
 * The set's clean estimate (hex, TD and the optics already recorded for its filaments), the model the coverage is
 * linearised about. Never the current calibration: the gate must not depend on the previous fit.
 */
export const cleanEstimate = (
  set: FilamentSet,
  signal?: AbortSignal,
  onProgress?: (frac: number) => void,
): Promise<Model> =>
  estimateAway(set, { seed: ESTIMATE_SEED }, signal, onProgress);

export interface CoverageExtra {
  /** reading standard errors by nub index (`readingSes`) */
  relSe?: [number, RGB][];
  /** model discrepancy sd (after a fit: `sigmaModelPosterior`) */
  sigmaModel?: number;
}

// The rows of one model and card, computed once: the photo step asks for them in the background and the run that
// follows uses the same ones.
let kept:
  | {
      key: string;
      abort: AbortController;
      rows: Promise<Map<string, RecipeRow>>;
    }
  | undefined;

/** Stop and forget the rows (the calibration dialog closed). */
export function dropCoverageRows(): void {
  kept?.abort.abort();
  kept = undefined;
}

function rowsOf(model: Model, plan: CardPlan) {
  const key = JSON.stringify([model, plan.planId]);
  if (kept?.key !== key) {
    dropCoverageRows();
    const abort = new AbortController();
    const rows = runWorkerOnce<Map<string, RecipeRow>>(
      new CoverageWorker(),
      { model, plan, rows: true } satisfies RowsJob,
      { signal: abort.signal },
    );
    kept = { key, abort, rows };
    rows.catch(() => {
      if (kept?.rows === rows) kept = undefined;
    });
  }
  return kept.rows;
}

/** `p`, rejecting with an AbortError as soon as `signal` aborts (`p` itself goes on). */
const unlessAborted = <T>(p: Promise<T>, signal?: AbortSignal): Promise<T> =>
  !signal
    ? p
    : new Promise<T>((resolve, reject) => {
        const stop = () =>
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        if (signal.aborted) return stop();
        signal.addEventListener('abort', stop, { once: true });
        p.then(resolve, reject).finally(() =>
          signal.removeEventListener('abort', stop),
        );
      });

export function runCoverage(
  model: Model,
  plan: CardPlan,
  accepted: ReadonlySet<number>,
  stages: CoverageStage[] = ['limited', 'accepted'],
  signal?: AbortSignal,
  extra: CoverageExtra = {},
): Promise<CoverageResult> {
  if (typeof Worker === 'undefined')
    return Promise.resolve(
      planCoverage(model, plan, accepted, {
        stages,
        ...(extra.relSe ? { relSe: new Map(extra.relSe) } : {}),
        ...(extra.sigmaModel !== undefined
          ? { sigmaModel: extra.sigmaModel }
          : {}),
      }),
    );
  if (!stages.includes('filtered') && extra.sigmaModel === undefined)
    return unlessAborted(rowsOf(model, plan), signal).then((rows) =>
      planCoverage(model, plan, accepted, {
        stages,
        rows,
        ...(extra.relSe ? { relSe: new Map(extra.relSe) } : {}),
      }),
    );
  return runWorkerOnce<CoverageResult>(
    new CoverageWorker(),
    {
      model,
      plan,
      accepted: [...accepted],
      stages,
      ...extra,
    } satisfies CoverageJob,
    { signal },
  );
}
