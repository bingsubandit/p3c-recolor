import { labToHex, linToLab, srgbToLinear, type Lab } from '../color';

export interface ColorSamples {
  /** linear rgb mean per bin */
  lin: Float64Array; // 3 per point
  lab: Float64Array; // 3 per point
  w: Float64Array;
  n: number;
  total: number;
}

const SRGB_LIN = new Float64Array(256).map((_, i) => srgbToLinear(i / 255));

/** Accumulates weighted sRGB-byte colors into 6-bit-per-channel bins. */
export class ColorHistogram {
  private w = new Float64Array(1 << 18);
  private r = new Float64Array(1 << 18);
  private g = new Float64Array(1 << 18);
  private b = new Float64Array(1 << 18);
  total = 0;
  add(packed: number, weight: number, lin?: [number, number, number]): void {
    const rr = (packed >> 16) & 255,
      gg = (packed >> 8) & 255,
      bb = packed & 255;
    const k = ((rr >> 2) << 12) | ((gg >> 2) << 6) | (bb >> 2);
    this.w[k] += weight;
    this.r[k] += weight * (lin ? lin[0] : SRGB_LIN[rr]);
    this.g[k] += weight * (lin ? lin[1] : SRGB_LIN[gg]);
    this.b[k] += weight * (lin ? lin[2] : SRGB_LIN[bb]);
    this.total += weight;
  }
  finish(): ColorSamples {
    let n = 0;
    for (let k = 0; k < this.w.length; k++) if (this.w[k] > 0) n++;
    const lin = new Float64Array(n * 3),
      lab = new Float64Array(n * 3),
      w = new Float64Array(n);
    let i = 0;
    for (let k = 0; k < this.w.length; k++) {
      const wk = this.w[k];
      if (!(wk > 0)) continue;
      const c: [number, number, number] = [
        this.r[k] / wk,
        this.g[k] / wk,
        this.b[k] / wk,
      ];
      lin.set(c, i * 3);
      lab.set(linToLab(c), i * 3);
      w[i++] = wk;
    }
    return { lin, lab, w, n, total: this.total };
  }
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const d2 = (
  a: ArrayLike<number>,
  i: number,
  c: ArrayLike<number>,
  j: number,
) => {
  const x = a[i] - c[j],
    y = a[i + 1] - c[j + 1],
    z = a[i + 2] - c[j + 2];
  return x * x + y * y + z * z;
};

function kmeansOnce(
  s: ColorSamples,
  k: number,
  rand: () => number,
): { centers: Float64Array; assign: Int32Array; inertia: number } {
  const { lab, w, n, total } = s;
  const centers = new Float64Array(k * 3);
  // k-means++ (weighted)
  const pick = (weights: Float64Array, sum: number) => {
    let r = rand() * sum,
      i = 0;
    for (; i < n - 1; i++) {
      r -= weights[i];
      if (r <= 0) break;
    }
    return i;
  };
  let first = pick(w, total);
  centers.set(lab.subarray(first * 3, first * 3 + 3), 0);
  const dist = new Float64Array(n);
  const prob = new Float64Array(n);
  for (let i = 0; i < n; i++) dist[i] = d2(lab, i * 3, centers, 0);
  for (let c = 1; c < k; c++) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      prob[i] = dist[i] * w[i];
      sum += prob[i];
    }
    if (sum <= 0) {
      k = c;
      break;
    }
    const p = pick(prob, sum);
    centers.set(lab.subarray(p * 3, p * 3 + 3), c * 3);
    for (let i = 0; i < n; i++)
      dist[i] = Math.min(dist[i], d2(lab, i * 3, centers, c * 3));
  }
  const assign = new Int32Array(n).fill(-1);
  let inertia = 0;
  for (let it = 0; it < 40; it++) {
    let changed = 0;
    inertia = 0;
    for (let i = 0; i < n; i++) {
      let best = 0,
        bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = d2(lab, i * 3, centers, c * 3);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      if (assign[i] !== best) {
        assign[i] = best;
        changed++;
      }
      inertia += bd * w[i];
    }
    const sum = new Float64Array(k * 3),
      sw = new Float64Array(k);
    for (let i = 0; i < n; i++) {
      const c = assign[i];
      sw[c] += w[i];
      sum[c * 3] += w[i] * lab[i * 3];
      sum[c * 3 + 1] += w[i] * lab[i * 3 + 1];
      sum[c * 3 + 2] += w[i] * lab[i * 3 + 2];
    }
    for (let c = 0; c < k; c++) {
      if (sw[c] > 0)
        for (let q = 0; q < 3; q++) centers[c * 3 + q] = sum[c * 3 + q] / sw[c];
      else {
        // reseed at the worst-fit point
        let wi = 0,
          wd = -1;
        for (let i = 0; i < n; i++) {
          const d = d2(lab, i * 3, centers, assign[i] * 3) * w[i];
          if (d > wd) {
            wd = d;
            wi = i;
          }
        }
        centers.set(lab.subarray(wi * 3, wi * 3 + 3), c * 3);
        changed++;
      }
    }
    if (!changed) break;
  }
  return { centers: centers.slice(0, k * 3), assign, inertia };
}

export interface Palette {
  hex: string[];
  lab: Lab[];
  /** area fraction of each entry (of the sampled surface) */
  frac: number[];
}

/**
 * Weighted k-means (k-means++ init, CIELAB) to at most k colors.
 * Clusters below minFrac of the area, or within mergeDE of a heavier cluster, are folded away
 * so tiny noise does not consume palette slots.
 */
export function reducePalette(
  s: ColorSamples,
  k: number,
  minFrac = 0.0008,
  mergeDE = 3,
): Palette {
  k = Math.max(1, Math.min(k, s.n));
  let best: ReturnType<typeof kmeansOnce> | null = null;
  for (let r = 0; r < 4; r++) {
    const res = kmeansOnce(s, k, rng(1234 + r * 77));
    if (!best || res.inertia < best.inertia) best = res;
  }
  let centers = Array.from({ length: best!.centers.length / 3 }, (_, c) =>
    [...best!.centers.subarray(c * 3, c * 3 + 3)] as Lab,
  );

  // fold away tiny / near-duplicate clusters, then refine assignment
  const assignTo = (cs: Lab[]) => {
    const wsum = new Float64Array(cs.length);
    const member = new Int32Array(s.n);
    for (let i = 0; i < s.n; i++) {
      let bi = 0,
        bd = Infinity;
      for (let c = 0; c < cs.length; c++) {
        const d = d2(s.lab, i * 3, cs[c], 0);
        if (d < bd) {
          bd = d;
          bi = c;
        }
      }
      wsum[bi] += s.w[i];
      member[i] = bi;
    }
    return { wsum, member };
  };
  for (let guard = 0; guard < 32 && centers.length > 1; guard++) {
    const { wsum } = assignTo(centers);
    let drop = -1,
      dw = Infinity;
    for (let c = 0; c < centers.length; c++)
      if (wsum[c] < minFrac * s.total && wsum[c] < dw) {
        dw = wsum[c];
        drop = c;
      }
    if (drop < 0) {
      for (let a = 0; a < centers.length && drop < 0; a++)
        for (let b = a + 1; b < centers.length; b++) {
          if (Math.sqrt(d2(centers[a], 0, centers[b], 0)) < mergeDE) {
            drop = wsum[a] < wsum[b] ? a : b;
            break;
          }
        }
    }
    if (drop < 0) break;
    centers = centers.filter((_, c) => c !== drop);
  }
  const { wsum, member } = assignTo(centers);
  const order = centers
    .map((_, c) => c)
    .filter((c) => wsum[c] > 0)
    .sort((a, b) => wsum[b] - wsum[a]);
  // Representative = weighted geometric median of the cluster in CIELAB (robust location),
  // not the mean: see weightedGeometricMedian.
  const rep = order.map((c) => weightedGeometricMedian(s, member, c));
  return {
    hex: rep.map((l) => labToHex(l)),
    lab: rep,
    frac: order.map((c) => wsum[c] / s.total),
  };
}

/**
 * Weighted geometric (spatial) median of the members of cluster c in CIELAB:
 * argmin_y sum_i w_i |x_i - y|, by Weiszfeld's iteration with the Vardi-Zhang correction for
 * iterates that coincide with a data point.
 *
 * Why not the mean: a palette entry stands in for every colour of its cluster. The mean of a
 * cluster that holds a flat colour plus its shaded variants, anti-aliased edge blends and a small
 * neighbouring region is pulled off the flat by every one of them (toward white for blends with a
 * light neighbour, i.e. washed out), whereas the L1 location estimate has a 50% breakdown point:
 * when one colour carries at least half of the cluster's area it is returned exactly, and for a
 * smooth (photographic) cluster it sits next to the mean. It needs no tuning constant. The mean in
 * linear light, as before, is the right quantity for averaging light, not for naming a colour.
 */
function weightedGeometricMedian(
  s: ColorSamples,
  member: Int32Array,
  c: number,
): Lab {
  const idx: number[] = [];
  let top = -1;
  for (let i = 0; i < s.n; i++)
    if (member[i] === c) {
      idx.push(i);
      if (top < 0 || s.w[i] > s.w[top]) top = i;
    }
  let y: Lab = [s.lab[top * 3], s.lab[top * 3 + 1], s.lab[top * 3 + 2]];
  const EPS = 1e-9;
  for (let it = 0; it < 100; it++) {
    let nx = 0,
      ny = 0,
      nz = 0,
      den = 0,
      rx = 0,
      ry = 0,
      rz = 0,
      wCoin = 0;
    for (const i of idx) {
      const dx = s.lab[i * 3] - y[0],
        dy = s.lab[i * 3 + 1] - y[1],
        dz = s.lab[i * 3 + 2] - y[2];
      const d = Math.hypot(dx, dy, dz);
      if (d < EPS) {
        wCoin += s.w[i];
        continue;
      }
      const k = s.w[i] / d;
      nx += k * s.lab[i * 3];
      ny += k * s.lab[i * 3 + 1];
      nz += k * s.lab[i * 3 + 2];
      den += k;
      rx += k * dx;
      ry += k * dy;
      rz += k * dz;
    }
    if (den === 0) break;
    const R = Math.hypot(rx, ry, rz);
    // y sits on data of weight wCoin: optimal when that weight outweighs the pull of the rest
    if (wCoin >= R) break;
    const t = wCoin > 0 ? wCoin / R : 0;
    const T: Lab = [nx / den, ny / den, nz / den];
    const next: Lab = [
      (1 - t) * T[0] + t * y[0],
      (1 - t) * T[1] + t * y[1],
      (1 - t) * T[2] + t * y[2],
    ];
    const moved = Math.hypot(next[0] - y[0], next[1] - y[1], next[2] - y[2]);
    y = next;
    if (moved < 1e-6) break;
  }
  return y;
}
