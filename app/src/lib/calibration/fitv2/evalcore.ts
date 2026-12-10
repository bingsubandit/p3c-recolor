// Evaluation of a batch of predictions (WS7). Shared by the browser worker, the node worker thread and the
// in-thread driver, so all three give identical numbers.
import type { RGB } from '../../color';
import type { CellOptions } from '../../lightmodel/v2/cell2d';
import { adPredictGrad, cellPredictGrad } from '../../lightmodel/v2/hybrid';
import { driveBatched, type KernelBackend } from '../../lightmodel/v2/backend';
import { predictObs, predictObsGen } from '../../lightmodel/v2/predict';
import type {
  GeneralGrad,
  GradTally,
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../../lightmodel/v2/types';

export interface EvalItem {
  recipe: RecipeRef;
  geometry: ObsGeometry;
  seed: number;
}

/** One batch: predictions of `items` for `model`. */
export interface EvalRequest {
  model: ModelV2;
  items: EvalItem[];
  photons: number;
  grad: boolean;
  /** Gradients of the general terms (deposit, rLayer, rLoop); absent for a fit that keeps them frozen. */
  general?: GeneralGrad;
  /**
   * What evaluates the items (multi-fidelity fit, see hybriddriver.ts): 'mc' (default, the kernel), 'ad' (adding-doubling
   * with finite-difference gradients, no noise), 'cell' (the 2D cell solver with adjoint gradients, no noise) or 'tail' (the kernel whose paths end at a solid core).
   */
  kind?: 'mc' | 'ad' | 'cell' | 'tail';
  /** Cell solver settings of a 'cell' request (default: the solver's own). */
  cell?: CellOptions;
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
    if (req.kind === 'ad') {
      const a = adPredictGrad(req.model, it.recipe, it.geometry, {
        grad: req.grad,
        ...(req.general ? { general: req.general } : {}),
      });
      const o: EvalItemResult = {
        value: a.value,
        variance: [0, 0, 0],
        steps: 0,
      };
      if (a.grad) o.grad = a.grad;
      return o;
    }
    if (req.kind === 'cell') {
      const a = cellPredictGrad(req.model, it.recipe, it.geometry, {
        grad: req.grad,
        ...(req.cell ? { cell: req.cell } : {}),
        ...(req.general ? { general: req.general } : {}),
      });
      const o: EvalItemResult = {
        value: a.value,
        variance: [0, 0, 0],
        steps: 0,
      };
      if (a.grad) o.grad = a.grad;
      return o;
    }
    return mcResult(
      predictObs(req.model, it.recipe, it.geometry, mcOptions(req, it)),
    );
  });
}

const mcOptions = (req: EvalRequest, it: EvalItem) => ({
  photons: req.photons,
  seed: it.seed,
  grad: req.grad,
  ...(req.general ? { general: req.general } : {}),
  ...(req.kind === 'tail' ? { tail: true } : {}),
});

function mcResult(p: ReturnType<typeof predictObs>): EvalItemResult {
  const out: EvalItemResult = {
    value: p.value,
    variance: p.variance ?? [0, 0, 0],
    steps: p.steps ?? 0,
  };
  if (p.grad) out.grad = p.grad;
  return out;
}

/**
 * The same results as `evalRequest` with the kernel runs of all items dispatched in batches through `backend` (the
 * GPU is asynchronous). The adding-doubling and cell kinds have no photon kernel and run in place.
 */
export async function evalRequestBatch(
  req: EvalRequest,
  backend: KernelBackend,
): Promise<EvalItemResult[]> {
  if (req.kind === 'ad' || req.kind === 'cell') return evalRequest(req);
  const preds = await driveBatched(
    req.items.map((it) =>
      predictObsGen(req.model, it.recipe, it.geometry, mcOptions(req, it)),
    ),
    backend,
  );
  return preds.map(mcResult);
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
