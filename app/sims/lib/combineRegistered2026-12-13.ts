/**
 * FROZEN photo-combination rule of the Dec 13 card pre-registration. Do not edit, do not re-point at the app.
 *
 * Source: app/src/lib/calibration/combine.ts (combineMeasurements) and the helpers it used from
 * app/src/lib/calibration/guards.ts (frameCentre, frameAgreement, chi2Upper, normalUpper and their constants),
 * both copied unchanged from commit 08a8e24 (the combine.ts of e0c8b6b, the commit that registered the predictions,
 * is the same rule: linear light after normalisation, the median of the accepted photos of a cell, so the mean of two
 * photos, a cell read in one photo taken from it). `median` is the one of stats.ts at that commit.
 *
 * Why frozen: the pre-registration (project/test-prints/card-2026-12-13/predictions/README.md) scores "by the
 * pipeline's rule". Commits 688880f and a67162f later changed the app's combine.ts and guards.ts (log-space Huber,
 * pooled between-photo sigma, back-light set-aside), so the app's rule is not the registered one. Honest evaluation:
 * the scoring rule is fixed at registration, and the committed scores must reproduce at every later commit.
 * Only the imports differ from the source (the app's color types), and the types are local.
 */
import { deltaE00, linToLab, type RGB } from '../../src/lib/color';
import type { MeasuredNub } from '../../src/lib/calibration/measure';

function median(a: readonly number[]): number {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

const GUARD_CHI2_P = 0.01;
const MAD_TO_SIGMA = 1 / 0.6745;
const HUBER_K = 1.345;

function normalUpper(p: number): number {
  const t = Math.sqrt(-2 * Math.log(p));
  return (
    t -
    (2.515517 + 0.802853 * t + 0.010328 * t * t) /
      (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t)
  );
}

function chi2Upper(k: number, p: number): number {
  if (k <= 1) return normalUpper(p / 2) ** 2;
  if (k === 2) return -2 * Math.log(p);
  const z = normalUpper(p);
  const c = 2 / (9 * k);
  return k * (1 - c + z * Math.sqrt(c)) ** 3;
}

function frameAgreement(
  values: readonly number[],
  ses: readonly number[],
): { chi2: number; dof: number; flag: boolean } {
  const n = values.length;
  if (n < 2) return { chi2: 0, dof: 0, flag: false };
  const w = ses.map((s) => 1 / Math.max(1e-12, s) ** 2);
  const ws = w.reduce((a, b) => a + b, 0);
  const mu = values.reduce((s, v, i) => s + w[i] * v, 0) / ws;
  const chi2 = values.reduce((s, v, i) => s + w[i] * (v - mu) ** 2, 0);
  return { chi2, dof: n - 1, flag: chi2 > chi2Upper(n - 1, GUARD_CHI2_P) };
}

function frameCentre(values: readonly number[]): number {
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
    if (Math.abs(next - mu) < 1e-12 * Math.max(1, Math.abs(mu))) {
      mu = next;
      break;
    }
    mu = next;
  }
  return mu;
}

const MAX_PHOTOS = 3;

export interface CombinedRegistered {
  nubs: MeasuredNub[];
  spread: Map<number, number>;
  unreadable: number[];
  disagree: Set<number>;
}

export function combineMeasurementsRegistered(
  photos: MeasuredNub[][],
  read?: readonly number[],
): CombinedRegistered {
  const used = photos.filter((p) => p.length).slice(0, MAX_PHOTOS);
  const idx = [...new Set(used.flatMap((p) => p.map((n) => n.index)))].sort(
    (a, b) => a - b,
  );
  const nubs: MeasuredNub[] = [];
  const spread = new Map<number, number>();
  const disagree = new Set<number>();
  const unreadable: number[] = [];
  for (const i of idx) {
    const all = used
      .map((p) => p.find((n) => n.index === i))
      .filter((n) => !!n);
    // a nub with a warning had to fall back to other references: not correct data, never used
    const take = all.filter((n) => !n!.warning) as MeasuredNub[];
    if (!take.length) {
      unreadable.push(i);
      continue;
    }
    const lins = take.map((n) => n.lin);
    const lin = [0, 1, 2].map((c) => frameCentre(lins.map((l) => l[c]))) as RGB;
    nubs.push({ ...take[0], lin });
    if (lins.length > 1) {
      let d = 0;
      for (let a = 0; a < lins.length; a++)
        for (let b = a + 1; b < lins.length; b++)
          d = Math.max(d, deltaE00(linToLab(lins[a]), linToLab(lins[b])));
      spread.set(i, d);
      if (take.every((n) => n.se)) {
        const lum = (v: RGB) => (v[0] + v[1] + v[2]) / 3;
        const se = (v: RGB) => Math.hypot(...v) / 3;
        if (
          frameAgreement(
            lins.map(lum),
            take.map((n) => se(n.se!)),
          ).flag
        )
          disagree.add(i);
      }
    }
  }
  for (const i of used.length ? (read ?? []) : [])
    if (!idx.includes(i) && !unreadable.includes(i)) unreadable.push(i);
  unreadable.sort((a, b) => a - b);
  return { nubs, spread, unreadable, disagree };
}
