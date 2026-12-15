// Runs the coverage computation (cardCoverage.ts, seconds of Monte Carlo) in a worker, on the main thread where
// Worker is missing (node, jsdom).
import type { Model } from '../lightmodel/model';
import type { CardPlan } from './card';
import { planCoverage, type CoverageStage } from './cardCoverage';
import CoverageWorker from './coverage.worker?worker&inline';
import type { CoverageJob, CoverageResult } from './coverage.worker';

export function runCoverage(
  model: Model,
  plan: CardPlan,
  accepted: ReadonlySet<number>,
  stages: CoverageStage[] = ['limited', 'accepted'],
  signal?: AbortSignal,
): Promise<CoverageResult> {
  if (typeof Worker === 'undefined')
    return Promise.resolve(planCoverage(model, plan, accepted, { stages }));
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
    } satisfies CoverageJob);
  });
}
