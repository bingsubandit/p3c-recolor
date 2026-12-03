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
  /** Photons of this item (default: the request's). */
  photons?: number;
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
  /** Monte Carlo variance of `value`, per channel. */
  variance: RGB;
  grad?: [GradTally, GradTally, GradTally];
  steps: number;
}

export function evalRequest(req: EvalRequest): EvalItemResult[] {
  return req.items.map((it) => {
    const p = predictObs(req.model, it.recipe, it.geometry, {
      photons: it.photons ?? req.photons,
      seed: it.seed,
      grad: req.grad,
    });
    const out: EvalItemResult = {
      value: p.value,
      variance: p.variance ?? [0, 0, 0],
      steps: p.steps ?? 0,
    };
    if (p.grad) out.grad = p.grad;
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
