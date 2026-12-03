/**
 * Independent adding-doubling reference for a homogeneous, isotropically scattering slab. Written
 * without reference to either Monte Carlo kernel: it works on flux-transfer matrices between discrete
 * polar streams (Gauss-Legendre nodes in mu = |cos theta|, azimuth averaged), builds the layer by
 * doubling a thin first-order layer, and adds boundary layers.
 *
 * Boundary conditions are matched to the kernels, not to a physical air/glass interface: light entering
 * the slab is fully transmitted (no entry Fresnel loss, direction unchanged) and a ray that reaches the
 * top surface from inside is specularly reflected with a constant probability Ri (angle independent),
 * otherwise it leaves. Backings: escape (nothing), mirror (specular, reflectance r) and Lambert
 * (diffuse, reflectance r).
 *
 * Matrix convention: M[i][j] is the fraction of the flux incident in stream j that leaves in stream i.
 * Streams have nodes mu_k and weights w_k with sum w_k = 1 over (0, 1], so a stream's share of a
 * cosine-weighted (Lambertian) flux is 2 mu_k w_k.
 */
export type Mat = number[][];

export interface Quad {
  mu: number[];
  w: number[];
}

/** Gauss-Legendre nodes and weights on [a, b]. */
export function gaussLegendre(n: number, a: number, b: number): Quad {
  const mu: number[] = [];
  const w: number[] = [];
  for (let i = 0; i < n; i++) {
    let x = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let dp = 1;
    for (let it = 0; it < 100; it++) {
      let p0 = 1;
      let p1 = x;
      for (let k = 2; k <= n; k++) {
        const p2 = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k;
        p0 = p1;
        p1 = p2;
      }
      dp = (n * (x * p1 - p0)) / (x * x - 1);
      const dx = p1 / dp;
      x -= dx;
      if (Math.abs(dx) < 1e-15) break;
    }
    mu.push(0.5 * (a + b) + 0.5 * (b - a) * x);
    w.push((b - a) / ((1 - x * x) * dp * dp));
  }
  const idx = mu.map((_, i) => i).sort((p, q) => mu[p] - mu[q]);
  return { mu: idx.map((i) => mu[i]), w: idx.map((i) => w[i]) };
}

/** Composite Gauss-Legendre on (0, 1] with the given interior break points (ascending). */
export function compositeQuad(breaks: number[], nPer: number): Quad {
  const edges = [0, ...breaks, 1];
  const mu: number[] = [];
  const w: number[] = [];
  for (let k = 0; k + 1 < edges.length; k++) {
    const q = gaussLegendre(nPer, edges[k], edges[k + 1]);
    mu.push(...q.mu);
    w.push(...q.w);
  }
  return { mu, w };
}

const zeros = (n: number): Mat =>
  Array.from({ length: n }, () => new Array<number>(n).fill(0));
const ident = (n: number): Mat => {
  const m = zeros(n);
  for (let i = 0; i < n; i++) m[i][i] = 1;
  return m;
};
const mul = (a: Mat, b: Mat): Mat => {
  const n = a.length;
  const out = zeros(n);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      const aik = a[i][k];
      if (aik === 0) continue;
      for (let j = 0; j < n; j++) out[i][j] += aik * b[k][j];
    }
  return out;
};
const add = (a: Mat, b: Mat): Mat =>
  a.map((r, i) => r.map((v, j) => v + b[i][j]));
const sub = (a: Mat, b: Mat): Mat =>
  a.map((r, i) => r.map((v, j) => v - b[i][j]));
const scale = (a: Mat, s: number): Mat => a.map((r) => r.map((v) => v * s));

function inverse(m: Mat): Mat {
  const n = m.length;
  const a = m.map((r, i) => [...r, ...ident(n)[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c];
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((r) => r.slice(n));
}

/** A layer: reflection and transmission seen from the top (rt, tt: downward) and from below (rb, tb: upward). */
export interface Op {
  rt: Mat;
  tt: Mat;
  rb: Mat;
  tb: Mat;
}

/** Layer A over layer B. */
export function stack(A: Op, B: Op): Op {
  const n = A.rt.length;
  const I = ident(n);
  const down = inverse(sub(I, mul(A.rb, B.rt)));
  const up = inverse(sub(I, mul(B.rt, A.rb)));
  return {
    rt: add(A.rt, mul(mul(mul(A.tb, B.rt), down), A.tt)),
    tt: mul(mul(B.tt, down), A.tt),
    rb: add(B.rb, mul(mul(mul(B.tt, A.rb), up), B.tb)),
    tb: mul(mul(A.tb, up), B.tb),
  };
}

/** Isotropically scattering slab of optical thickness tau and single scattering albedo omega. */
export function slab(tau: number, omega: number, q: Quad): Op {
  const n = q.mu.length;
  let k = 0;
  let t0 = tau;
  while (t0 > 1e-7) {
    t0 /= 2;
    k++;
  }
  const r = zeros(n);
  const t = zeros(n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      // First-order scattering of a thin layer: omega t0 / 2 * w_i / mu_j (half of the scattered
      // flux goes each way for an isotropic phase function).
      const s = ((omega * t0) / 2) * (q.w[i] / q.mu[j]);
      r[i][j] = s;
      t[i][j] = s + (i === j ? Math.exp(-t0 / q.mu[i]) : 0);
    }
  let op: Op = { rt: r, tt: t, rb: r, tb: t };
  for (let d = 0; d < k; d++) op = stack(op, op);
  return op;
}

/** Top surface: full entry transmission, constant internal reflectance ri (specular). */
export function surface(ri: number, n: number): Op {
  return {
    rt: zeros(n),
    tt: ident(n),
    rb: scale(ident(n), ri),
    tb: scale(ident(n), 1 - ri),
  };
}

export type BackingSpec =
  | { kind: 'escape' }
  | { kind: 'mirror'; r: number }
  | { kind: 'lambert'; r: number };

export function backing(b: BackingSpec, q: Quad): Op {
  const n = q.mu.length;
  const z = zeros(n);
  let rt = z;
  if (b.kind === 'mirror') rt = scale(ident(n), b.r);
  else if (b.kind === 'lambert')
    rt = Array.from({ length: n }, (_, i) =>
      new Array<number>(n).fill(b.r * 2 * q.mu[i] * q.w[i]),
    );
  // An escaping backing is transparent: whatever reaches it leaves and is counted as transmitted.
  const open = b.kind === 'escape';
  return { rt, tt: open ? ident(n) : z, rb: z, tb: open ? ident(n) : z };
}

export interface SlabSpec {
  /** Optical thickness mu_t * depth. */
  tau: number;
  omega: number;
  ri: number;
  backing: BackingSpec;
}

export interface SlabResult {
  quad: Quad;
  /** Total reflected fraction of a collimated beam in stream j (sum over output streams). */
  refl: number[];
  /** Total transmitted fraction through the bottom for a beam in stream j (0 for a backed slab). */
  trans: number[];
}

/** Surface + slab + backing: reflected and transmitted fraction per incident stream. */
export function solveSlab(spec: SlabSpec, q: Quad): SlabResult {
  const n = q.mu.length;
  let op = stack(surface(spec.ri, n), slab(spec.tau, spec.omega, q));
  op = stack(op, backing(spec.backing, q));
  const col = (m: Mat) =>
    Array.from({ length: n }, (_, j) => m.reduce((s, row) => s + row[j], 0));
  return { quad: q, refl: col(op.rt), trans: col(op.tt) };
}

/** Local cubic Lagrange interpolation of a per-stream quantity at an arbitrary mu. */
export function interp(q: Quad, vals: number[], mu: number): number {
  const n = q.mu.length;
  let lo = 0;
  while (lo + 1 < n && q.mu[lo + 1] < mu) lo++;
  const s = Math.min(Math.max(lo - 1, 0), n - 4);
  let out = 0;
  for (let a = s; a < s + 4; a++) {
    let l = 1;
    for (let b = s; b < s + 4; b++)
      if (b !== a) l *= (mu - q.mu[b]) / (q.mu[a] - q.mu[b]);
    out += l * vals[a];
  }
  return out;
}

/** Quadrature with a break exactly at the camera cone edge, 8 nodes per interval. */
export function defaultQuad(cosCone: number): Quad {
  return compositeQuad([0.15, 0.3, 0.45, 0.6, 0.75, 0.88, cosCone], 8);
}
