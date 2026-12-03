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
  /**
   * Split the photons into two independent half runs (seeds `seed` and `seed2`): the value is their mean, and the
   * two halves' gradients come back separately, so the engine can form an unbiased normal matrix J_a' J_b.
   */
  seed2?: number;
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
  /** Split items: the second half's gradient (`grad` is the first half's). */
  grad2?: [GradTally, GradTally, GradTally];
  steps: number;
}

/** One run of an item: value, variance and gradient. */
function runItem(
  req: EvalRequest,
  it: EvalItem,
  photons: number,
  seed: number,
): Omit<EvalItemResult, 'grad2'> {
  const p = predictObs(req.model, it.recipe, it.geometry, {
    photons,
    seed,
    grad: req.grad,
  });
  const out: EvalItemResult = {
    value: p.value,
    variance: p.variance ?? [0, 0, 0],
    steps: p.steps ?? 0,
  };
  if (p.grad) out.grad = p.grad;
  return out;
}

export function evalRequest(req: EvalRequest): EvalItemResult[] {
  return req.items.map((it) => {
    const photons = it.photons ?? req.photons;
    if (it.seed2 === undefined) return runItem(req, it, photons, it.seed);
    const half = Math.max(1, Math.round(photons / 2));
    const a = runItem(req, it, half, it.seed);
    const b = runItem(req, it, half, it.seed2);
    const out: EvalItemResult = {
      value: a.value.map((v, c) => (v + b.value[c]) / 2) as RGB,
      variance: a.variance.map((v, c) => (v + b.variance[c]) / 4) as RGB,
      steps: a.steps + b.steps,
    };
    if (a.grad) out.grad = a.grad;
    if (b.grad) out.grad2 = b.grad;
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
