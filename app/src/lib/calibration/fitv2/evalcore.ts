// Evaluation of a batch of predictions (WS7). Shared by the browser worker, the node worker thread and the
// in-thread driver, so all three give identical numbers.
import type { RGB } from '../../color';
import { predictObs } from '../../lightmodel/v2/predict';
import type {
  GradTally,
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../../lightmodel/v2/types';

export interface EvalItem {
  recipe: RecipeRef;
  geometry: ObsGeometry;
  seed: number;
  /** Second geometry (the paper reflectance moved by `delta`): the item also returns the difference quotient. */
  fd?: { geometry: ObsGeometry; delta: number };
}

/** One batch: predictions of `items` for `model`. */
export interface EvalRequest {
  model: ModelV2;
  items: EvalItem[];
  photons: number;
  grad: boolean;
}

export interface EvalItemResult {
  value: RGB;
  grad?: [GradTally, GradTally, GradTally];
  /** d value / d paper, per channel. */
  dPaper?: RGB;
  steps: number;
}

export function evalRequest(req: EvalRequest): EvalItemResult[] {
  return req.items.map((it) => {
    const p = predictObs(req.model, it.recipe, it.geometry, {
      photons: req.photons,
      seed: it.seed,
      grad: req.grad,
    });
    let steps = p.steps ?? 0;
    const out: EvalItemResult = { value: p.value, steps };
    if (p.grad) out.grad = p.grad;
    if (it.fd) {
      const q = predictObs(req.model, it.recipe, it.fd.geometry, {
        photons: req.photons,
        seed: it.seed,
      });
      steps += q.steps ?? 0;
      out.steps = steps;
      out.dPaper = [0, 1, 2].map(
        (c) => (q.value[c] - p.value[c]) / it.fd!.delta,
      ) as RGB;
    }
    return out;
  });
}

/** Message of the worker protocols. */
export interface WorkerJob {
  id: number;
  req: EvalRequest;
}
export interface WorkerReply {
  id: number;
  results: EvalItemResult[];
}
