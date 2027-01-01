import { median } from './stats';

const HUBER_K = 1.345;
const MAD_TO_SIGMA = 1 / 0.6745;

/**
 * Centre of the photos' values: the median, a Huber M-estimate from four values on. The combination rule of the
 * registered targets (benchmark/targets.ts) and of the app's `lmmap` fit (armInputs.ts).
 */
export function centre(values: readonly number[]): number {
  const n = values.length;
  if (n < 4) return median(values);
  const m = median(values);
  const s = MAD_TO_SIGMA * median(values.map((v) => Math.abs(v - m)));
  if (!(s > 0)) return m;
  let mu = m;
  for (let it = 0; it < 50; it++) {
    const next =
      mu +
      values.reduce((a, v) => {
        const r = (v - mu) / s;
        return a + s * Math.max(-HUBER_K, Math.min(HUBER_K, r));
      }, 0) /
        n;
    if (Math.abs(next - mu) < 1e-12 * Math.max(1, Math.abs(mu))) return next;
    mu = next;
  }
  return mu;
}
