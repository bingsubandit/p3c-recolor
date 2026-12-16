// Exact du/d ln mu_t of a pure wall by adding-doubling (not in the app bundle: scripts/check_bundle.mjs), the reference
// of the coverage tests and of sims/s1_fieller_calibration.sim.ts.
import { engineModel } from '../../src/lib/lightmodel/engine';
import { cloneModel, type Model } from '../../src/lib/lightmodel/model';
import { adValue } from '../../src/lib/lightmodel/v2/ad';
import { bakeGeometry } from '../../src/lib/lightmodel/v2/backing';
import { buildKernelInput } from '../../src/lib/lightmodel/v2/predict';
import type { ModelV2 } from '../../src/lib/lightmodel/v2/types';

export function pureWallAd(model: Model, f: number, c: number): number {
  const eng: ModelV2 = engineModel(cloneModel(model));
  const rr = { comps: [f], ratios: [1] };
  const geom = bakeGeometry(eng, rr, 90);
  const mut = eng.filaments[f].mut[c];
  const a = eng.filaments[f].alb[c];
  const u = -Math.log(1 - a);
  const at = (m: number, al: number) => {
    const t3 = (x: number[], v: number) =>
      x.map((y, k) => (k === c ? v : y)) as [number, number, number];
    const m2: ModelV2 = {
      ...eng,
      filaments: eng.filaments.map((x, i) =>
        i === f ? { ...x, mut: t3(x.mut, m), alb: t3(x.alb, al) } : x,
      ),
    };
    return adValue(buildKernelInput(m2, rr, geom, c, 1, 0).input).value;
  };
  const e = 1e-3;
  const dT = (at(mut * Math.exp(e), a) - at(mut * Math.exp(-e), a)) / (2 * e);
  const dU =
    (at(mut, 1 - Math.exp(-(u + e))) - at(mut, 1 - Math.exp(-(u - e)))) /
    (2 * e);
  return -dT / dU;
}
