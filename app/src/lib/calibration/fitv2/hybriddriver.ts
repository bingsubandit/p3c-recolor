// Multi-fidelity evaluation of a fit's prediction requests (plan steps 2-3; opt-in via FitV2Options.hybrid). The driver
// sits between the engine and the evaluator, so the engine and the observation function are untouched.
//
// Rows are routed once per "stage" (a change of the request's photon count or seeds, which is how the staged fit and
// the final re-score begin; the first request of a fit is a stage too):
//   ad    exact 1D rows: adding-doubling alone (no noise, finite-difference gradients).
//   gap   not 1D, no white core: value = AD_lo(theta) + gap + G (theta - theta_s). At the stage's first request,
//         theta_s, the kernel runs with gradients: gap = MC - AD_lo, G = grad MC - grad AD_lo (score-function
//         gradient of the kernel, the "anchored LR gradient" at the anchor where the anchor is exact).
//   tail  not 1D with a white core: the kernel whose paths end at the core (reflection operator from AD), every
//         request, plus the value offset (full MC - tail MC) measured at theta_s.
// At theta_s the returned value and gradient are the kernel's own, so a stage starts exactly where the plain fit does.
import type { RGB } from '../../color';
import { naturalValue, routeOf, type Route } from '../../lightmodel/v2/hybrid';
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
}

export const newHybridState = (): HybridState => ({
  sig: '',
  anchors: [],
  refreshes: 0,
  routes: { ad: 0, gap: 0, tail: 0 },
});

type Gen = Generator<EvalRequest, EvalItemResult[], EvalItemResult[]>;

const sub = (
  req: EvalRequest,
  ix: number[],
  kind: 'mc' | 'ad' | 'tail',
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
      route: routeOf(req.model, it.recipe, it.geometry),
      model: req.model,
      geom: it.geometry,
      gap0: [0, 0, 0],
      var0: [0, 0, 0],
    }));
    st.routes = { ad: 0, gap: 0, tail: 0 };
    for (const a of st.anchors) st.routes[a.route]++;
  }
  const at = (r: Route) =>
    st.anchors.flatMap((a, i) => (a.route === r ? [i] : []));
  const iAd = at('ad');
  const iGap = at('gap');
  const iTail = at('tail');
  const out: EvalItemResult[] = new Array(n);

  // AD of the exact rows and of AD_lo for the gap rows
  const iAdAll = [...iAd, ...iGap];
  const adRes = iAdAll.length ? yield sub(req, iAdAll, 'ad', req.grad) : [];
  const adOf = new Map<number, EvalItemResult>();
  iAdAll.forEach((i, k) => adOf.set(i, adRes[k]));
  for (const i of iAd) out[i] = adOf.get(i)!;

  // gap rows
  if (iGap.length) {
    if (refresh) {
      const mc = yield sub(req, iGap, 'mc', true);
      iGap.forEach((i, k) => {
        const a = st.anchors[i];
        const ad = adOf.get(i)!;
        const m = mc[k];
        a.gap0 = [0, 1, 2].map((c) => m.value[c] - ad.value[c]) as RGB;
        a.var0 = m.variance;
        a.G = [{}, {}, {}];
        for (let c = 0; c < 3; c++) {
          const mg = m.grad?.[c] ?? {};
          const ag = ad.grad?.[c] ?? {};
          for (const key of new Set([...Object.keys(mg), ...Object.keys(ag)]))
            a.G[c][key] = (mg[key] ?? 0) - (ag[key] ?? 0);
        }
        out[i] = m;
      });
    } else {
      iGap.forEach((i) => {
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
      });
    }
  }

  // tail rows
  if (iTail.length) {
    const tl = yield sub(req, iTail, 'tail', req.grad);
    if (refresh) {
      const full = yield sub(req, iTail, 'mc', false);
      iTail.forEach((i, k) => {
        const a = st.anchors[i];
        a.gap0 = [0, 1, 2].map((c) => full[k].value[c] - tl[k].value[c]) as RGB;
        a.var0 = full[k].variance;
        out[i] = { ...tl[k], value: full[k].value, variance: full[k].variance };
      });
    } else {
      iTail.forEach((i, k) => {
        const a = st.anchors[i];
        out[i] = {
          ...tl[k],
          value: [0, 1, 2].map((c) => tl[k].value[c] + a.gap0[c]) as RGB,
          variance: [0, 1, 2].map((c) => tl[k].variance[c] + a.var0[c]) as RGB,
        };
      });
    }
  }
  return out;
}
