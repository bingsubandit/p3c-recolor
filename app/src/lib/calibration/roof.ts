// Roof (45 degree cone) calibration: observations from the second photo and the fit of the single
// roof weight (see optimizer.ts: predictedLin blends from the wall prediction toward the table's
// own angle dependence by roofWeight).
import { deltaE00, linToLab, type RGB } from '../color';
import { getRoles, predictedLinWith } from '../optimizer';
import type { Recipe } from '../types';
import type { MeasuredNub, NormMethod } from './measure';
import type { CalPlan } from './print';
import { median } from './stats';

/** Angle of the calibration cones. */
export const ROOF_ANGLE = 45;

export interface RoofObservation {
  recipe: Recipe;
  /** normalized linear reading of the cone */
  measuredLin: RGB;
  /** how the row was normalized and to which wall reference values (absent: taken as exact) */
  norm?: NormMethod;
  whiteBase?: RGB;
  blackBase?: RGB;
}

/** Roof observations from measured cones; the black/white reference nubs only normalize, so they are skipped. */
export function buildRoofObservations(
  plan: CalPlan,
  measured: MeasuredNub[],
): RoofObservation[] {
  const refs = new Set(
    plan.refs.flatMap((r) => [r.black, r.white]).filter((x) => x !== undefined),
  );
  return measured
    .filter((m) => !refs.has(m.index))
    .map((m) => ({
      recipe: {
        slots: [...plan.nubs[m.index].recipe.slots],
        ratios: [...plan.nubs[m.index].recipe.ratios],
      },
      measuredLin: m.lin,
      norm: m.norm,
      whiteBase: m.whiteBase,
      blackBase: m.blackBase,
    }));
}

export interface RoofFit {
  /** fitted weight in [0,1] */
  weight: number;
  n: number;
  /** median dE00 of the roof observations if roofs print like walls (weight 0) */
  wall: number;
  /** ... if the raw table angle applies (weight 1) */
  raw: number;
  /** ... with the fitted weight */
  fitted: number;
}

/** The set's own white and opaque black references (roles of the active table), not fixed slots; absent when the set has none. */
function referenceSolos(): { W?: Recipe; K?: Recipe } {
  const r = getRoles();
  return {
    W: r.white === undefined ? undefined : { slots: [r.white], ratios: [1] },
    K: r.dark.length ? { slots: [r.dark[0]], ratios: [1] } : undefined,
  };
}

/**
 * The cone photo is normalized with the black/white reference CONES, as if they read like walls. But
 * the reference cones change with the roof weight too, so for a candidate weight re-map each reading
 * to the reference values the cones would have under that weight (linear in the readings).
 */
function remap(o: RoofObservation, w: number): RGB {
  if (!o.norm || o.norm === 'paper' || !o.whiteBase || !o.blackBase)
    return o.measuredLin;
  const { W, K } = referenceSolos();
  // without both references of its own the set has no reference cones to re-map by
  if (!W || !K) return o.measuredLin;
  const sW = ratio(W, w),
    sK = ratio(K, w);
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const bW = o.whiteBase[c],
      bK = o.blackBase[c],
      nW = bW * sW[c],
      nK = bK * sK[c],
      v = o.measuredLin[c];
    out[c] =
      o.norm === 'kw'
        ? ((v - bK) / (bW - bK)) * (nW - nK) + nK
        : o.norm === 'white'
          ? (v * nW) / bW
          : v - bK + nK;
  }
  return out;
}
const ratio = (r: Recipe, w: number): RGB => {
  const a = predictedLinWith(r, ROOF_ANGLE, w),
    b = predictedLinWith(r, ROOF_ANGLE, 0);
  return [a[0] / b[0], a[1] / b[1], a[2] / b[2]];
};

const medianDE = (obs: RoofObservation[], w: number): number =>
  median(
    obs.map((o) =>
      deltaE00(
        linToLab(remap(o, w)),
        linToLab(predictedLinWith(o.recipe, ROOF_ANGLE, w)),
      ),
    ),
  );

/** Sum of squared linear-RGB residuals at weight w. */
function sse(obs: RoofObservation[], w: number): number {
  let s = 0;
  for (const o of obs) {
    const m = remap(o, w),
      p = predictedLinWith(o.recipe, ROOF_ANGLE, w);
    for (let c = 0; c < 3; c++) s += (m[c] - p[c]) ** 2;
  }
  return s;
}

/**
 * Least squares in linear RGB of measured = wall + w * (raw45 - wall) over all observations and
 * channels (one global weight: per-channel weights are ill-conditioned on near-gray recipes),
 * clamped to [0,1]. Readings normalized by reference cones are re-mapped per candidate weight
 * (see remap), which makes the fit a 1-D search. Uses the active table.
 */
export function fitRoofWeight(obs: RoofObservation[]): RoofFit {
  let weight = 0;
  if (obs.some((o) => o.norm && o.norm !== 'paper')) {
    let best = Infinity;
    for (let i = 0; i <= 200; i++) {
      const w = i / 200,
        e = sse(obs, w);
      if (e < best) ((best = e), (weight = w));
    }
    // refine around the grid minimum
    let lo = Math.max(0, weight - 0.005),
      hi = Math.min(1, weight + 0.005);
    for (let k = 0; k < 30; k++) {
      const m1 = lo + (hi - lo) / 3,
        m2 = hi - (hi - lo) / 3;
      if (sse(obs, m1) < sse(obs, m2)) hi = m2;
      else lo = m1;
    }
    weight = (lo + hi) / 2;
  } else {
    let num = 0,
      den = 0;
    for (const o of obs) {
      const wall = predictedLinWith(o.recipe, ROOF_ANGLE, 0);
      const raw = predictedLinWith(o.recipe, ROOF_ANGLE, 1);
      for (let c = 0; c < 3; c++) {
        const d = raw[c] - wall[c];
        num += (o.measuredLin[c] - wall[c]) * d;
        den += d * d;
      }
    }
    weight = den > 1e-12 ? Math.min(1, Math.max(0, num / den)) : 0;
  }
  return {
    weight,
    n: obs.length,
    wall: medianDE(obs, 0),
    raw: medianDE(obs, 1),
    fitted: medianDE(obs, weight),
  };
}
