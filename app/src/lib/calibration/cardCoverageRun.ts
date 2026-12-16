// Runs the coverage computation (cardCoverage.ts, seconds of Monte Carlo) in a worker, on the main thread where
// Worker is missing (node, jsdom).
import type { RGB } from '../color';
import { ESTIMATE_SEED, PREBAKED_PHOTONS } from '../genericOptics';
import { modelFromSetAsync, type FilamentSet } from '../filaments';
import type { Model } from '../lightmodel/model';
import type { CardPlan } from './card';
import { planCoverage, type CoverageStage } from './cardCoverage';
import CoverageWorker from './coverage.worker?worker&inline';
import type { CoverageJob, CoverageResult } from './coverage.worker';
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
): Promise<Model> =>
  modelFromSetAsync(set, {
    photons: PREBAKED_PHOTONS,
    seed: ESTIMATE_SEED,
    ...(signal ? { signal } : {}),
  });

export interface CoverageExtra {
  /** reading standard errors by nub index (`readingSes`) */
  relSe?: [number, RGB][];
  /** model discrepancy sd (after a fit: `sigmaModelPosterior`) */
  sigmaModel?: number;
}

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
  return new Promise((resolve, reject) => {
    const w = new CoverageWorker();
    const stop = (err: unknown) => {
      w.terminate();
      reject(err);
    };
    signal?.addEventListener('abort', () =>
      stop(new DOMException('aborted', 'AbortError')),
    );
    w.onmessage = (e: MessageEvent<CoverageResult>) => {
      w.terminate();
      resolve(e.data);
    };
    w.onerror = (e) => stop(e.error ?? new Error(e.message));
    w.postMessage({
      model,
      plan,
      accepted: [...accepted],
      stages,
      ...extra,
    } satisfies CoverageJob);
  });
}
