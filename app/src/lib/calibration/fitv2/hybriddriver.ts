// Multi-fidelity evaluation of a fit's prediction requests (plan steps 2-3; opt-in via FitV2Options.hybrid). The driver
// sits between the engine and the evaluator, so the engine and the observation function are untouched.
//
// Rows are routed once per "stage" (a change of the request's photon count or seeds, which is how the staged fit and
// the final re-score begin; the first request of a fit is a stage too):
//   ad    exact 1D rows: adding-doubling alone (no noise, finite-difference gradients).
//   mc    (with `cell`) rows that are neither 1D nor cell: the plain kernel at every pass.
//   cell  (opt-in, `cell`) mixed walls, skins and roofs: the 2D cell solver alone (no noise, adjoint gradients).
//   gap   not 1D, no white core: value = AD_lo(theta) + gap + G (theta - theta_s). At the stage's first request,
//         theta_s, the kernel runs with gradients: gap = MC - AD_lo, G = grad MC - grad AD_lo (score-function
//         gradient of the kernel, the "anchored LR gradient" at the anchor where the anchor is exact).
//   tail  as gap, but with a white core: G comes from the kernel whose paths end at the core (reflection operator
//         from AD; the plain kernel's importance weights collapse there), the gap from the full kernel's value.
// At theta_s the returned value and gradient are the kernel's own, so a stage starts exactly where the plain fit does.
import type { RGB } from '../../color';
import {
  cellFidelity,
  naturalValue,
  routeOf,
  type Route,
  type RouteOpts,
} from '../../lightmodel/v2/hybrid';
import type {
  GradTally,
  ModelV2,
  ObsGeometry,
} from '../../lightmodel/v2/types';
import type { EvalItemResult, EvalRequest } from './evalcore';

interface Anchor {
  route: Route;
  model: ModelV2;
  geom: ObsGeometry;
  gap0: RGB;
  G?: [GradTally, GradTally, GradTally];
  var0: RGB;
}

export interface HybridState {
  sig: string;
  anchors: Anchor[];
  /** Photon steps of the refreshes (reported with the fit's work). */
  refreshes: number;
  routes: Record<Route, number>;
  /** Routing options (cell route on or off, roofs by cell or by the Monte Carlo gap). */
  ro: RouteOpts;
}

export const newHybridState = (ro: RouteOpts = {}): HybridState => ({
  sig: '',
  anchors: [],
  refreshes: 0,
  routes: { ad: 0, cell: 0, mc: 0, gap: 0, tail: 0 },
  ro,
});

/**
 * The routing options a fit runs with. A staged fit defaults to the accepted E3 configuration H' (`cell: true`, roofs on
 * the plain kernel); `hybrid: false` turns the multi-fidelity evaluation off. Without `staged` and `hybrid` nothing changes.
 */
export const resolveHybrid = (opts: {
  hybrid?: false | (RouteOpts & { budgetMs?: number });
  staged?: unknown;
}): RouteOpts | undefined =>
  opts.hybrid === false
    ? undefined
    : opts.hybrid
      ? { cell: true, ...opts.hybrid }
      : opts.staged
        ? { cell: true }
        : undefined;

type Gen = Generator<EvalRequest, EvalItemResult[], EvalItemResult[]>;

const sub = (
  req: EvalRequest,
  ix: number[],
  kind: 'mc' | 'ad' | 'cell' | 'tail',
  grad: boolean,
): EvalRequest => ({
  ...req,
  items: ix.map((i) => req.items[i]),
  kind,
  grad,
});

export function* hybridEval(st: HybridState, req: EvalRequest): Gen {
  const items = req.items;
  const n = items.length;
  const sig = `${req.photons}|${items
    .slice(0, 3)
    .map((i) => i.seed)
    .join(',')}|${n}`;
  if (!req.grad && st.anchors.length !== n) return yield req;
  const refresh = req.grad && (st.sig !== sig || st.anchors.length !== n);
  if (refresh) {
    st.sig = sig;
    st.refreshes++;
    st.anchors = items.map((it) => ({
      route: routeOf(req.model, it.recipe, it.geometry, {}, st.ro),
      model: req.model,
      geom: it.geometry,
      gap0: [0, 0, 0],
      var0: [0, 0, 0],
    }));
    st.routes = { ad: 0, cell: 0, mc: 0, gap: 0, tail: 0 };
    for (const a of st.anchors) st.routes[a.route]++;
  }
  const at = (r: Route) =>
    st.anchors.flatMap((a, i) => (a.route === r ? [i] : []));
  const iAd = at('ad');
  const iCell = at('cell');
  const iMc = at('mc');
  const iGap = at('gap');
  const iTail = at('tail');
  const out: EvalItemResult[] = new Array(n);

  // cell rows: exact at every theta, nothing to anchor
  if (iCell.length) {
    const cr = yield {
      ...sub(req, iCell, 'cell', req.grad),
      cell: st.ro.cellOptions ?? cellFidelity(req.photons),
    };
    iCell.forEach((i, k) => (out[i] = cr[k]));
  }
  // mc rows: the kernel itself at every pass (fixed seeds, so the objective stays smooth), as the plain fit does
  if (iMc.length) {
    const mr = yield sub(req, iMc, 'mc', req.grad);
    iMc.forEach((i, k) => (out[i] = mr[k]));
  }

  // AD of the exact rows and AD_lo of the others
  const iAdAll = [...iAd, ...iGap, ...iTail];
  const adRes = iAdAll.length ? yield sub(req, iAdAll, 'ad', req.grad) : [];
  const adOf = new Map<number, EvalItemResult>();
  iAdAll.forEach((i, k) => adOf.set(i, adRes[k]));
  for (const i of iAd) out[i] = adOf.get(i)!;

  // gap and tail rows: AD_lo + gap + G (theta - theta_s); the kernel (tail rows: the value by the full kernel, the
  // gradient by the tail kernel, which keeps the importance weights healthy) runs only at the stage's first request
  const iSur = [...iGap, ...iTail];
  if (iSur.length) {
    if (refresh) {
      const mc = iGap.length ? yield sub(req, iGap, 'mc', true) : [];
      const tl = iTail.length ? yield sub(req, iTail, 'tail', true) : [];
      const full = iTail.length ? yield sub(req, iTail, 'mc', false) : [];
      const gradOf = new Map<number, EvalItemResult>();
      const valOf = new Map<number, EvalItemResult>();
      iGap.forEach((i, k) => {
        gradOf.set(i, mc[k]);
        valOf.set(i, mc[k]);
      });
      iTail.forEach((i, k) => {
        gradOf.set(i, tl[k]);
        valOf.set(i, full[k]);
      });
      for (const i of iSur) {
        const a = st.anchors[i];
        const ad = adOf.get(i)!;
        const gm = gradOf.get(i)!;
        const vm = valOf.get(i)!;
        a.gap0 = [0, 1, 2].map((c) => vm.value[c] - ad.value[c]) as RGB;
        a.var0 = vm.variance;
        a.G = [{}, {}, {}];
        for (let c = 0; c < 3; c++) {
          const mg = gm.grad?.[c] ?? {};
          const ag = ad.grad?.[c] ?? {};
          for (const key of new Set([...Object.keys(mg), ...Object.keys(ag)]))
            a.G[c][key] = (mg[key] ?? 0) - (ag[key] ?? 0);
        }
        out[i] = {
          value: vm.value,
          variance: vm.variance,
          steps: vm.steps + (gm === vm ? 0 : gm.steps),
          ...(gm.grad ? { grad: gm.grad } : {}),
        };
      }
    } else {
      for (const i of iSur) {
        const a = st.anchors[i];
        const ad = adOf.get(i)!;
        const value = [0, 0, 0] as RGB;
        const grad: [GradTally, GradTally, GradTally] = [{}, {}, {}];
        for (let c = 0; c < 3; c++) {
          let v = ad.value[c] + a.gap0[c];
          for (const [key, g] of Object.entries(a.G?.[c] ?? {})) {
            v +=
              g *
              (naturalValue(req.model, items[i].geometry, key, c) -
                naturalValue(a.model, a.geom, key, c));
          }
          value[c] = v;
          if (req.grad) {
            const keys = new Set([
              ...Object.keys(ad.grad?.[c] ?? {}),
              ...Object.keys(a.G?.[c] ?? {}),
            ]);
            for (const key of keys)
              grad[c][key] =
                (ad.grad?.[c]?.[key] ?? 0) + (a.G?.[c]?.[key] ?? 0);
          }
        }
        out[i] = {
          value,
          variance: a.var0,
          steps: 0,
          ...(req.grad ? { grad } : {}),
        };
      }
    }
  }
  return out;
}
