// v2 bridge diagnostic (project/research/v2-bridge/): steps from the like-for-like fit A0 (likeForLikeLib.ts) towards the
// joint fit (fitv2/joint.ts), one ingredient at a time. In-sample on the fit data; never a score.
//
//   L1  A0 data and parametrisation, the joint likelihood form (Student-t window norm in camera space, sigma^2 = stat^2 +
//       (tau max(y, 0.1 scale))^2, tau per class by the joint's EM update), identity photometric model (readings as
//       normalised by A0), no nuisance.
//   L2  L1 with the constrained photometric nuisance of photometric.ts on the RAW readings of the same windows (print-1
//       rows: 3 photos with the white nub as W reference; wedge photo 1 with its bare K and W halves).
//   L3  L1 plus the extra datasets of the joint fit (V1, V2 front/top windows, wedge photos 2 and 3, the 4 IMG_2768 walls),
//       readings normalised per photo by its W references (identity photometric model).
//   L4  L2 plus L3 on raw readings with the nuisance per photo (the joint fit's data and likelihood, A0's parameters).
//   L5  L4 with the cavity interior and free ri (the joint fit's shared terms; albedo still inverted from the pure walls).
//
// The objective functions re-use joint.ts (robustRho, irlsWeight) and photometric.ts (photometricSolve) so the likelihood
// and the nuisance are the joint fit's own; the window sigma and the EM update are copied from JointEngine.
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { WHITE_LEVEL } from '../src/lib/filaments';
import type { JointClass, JointWindow } from '../src/lib/calibration/v3/types';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import {
  irlsWeight,
  JOINT_DEFAULT_LOSS,
  robustRho,
} from '../src/lib/calibration/fitv2/joint';
import {
  photometricSolve,
  type PhotometricBasis,
} from '../src/lib/calibration/fitv2/photometric';
import {
  buildModel,
  Evaluator,
  predictDet,
  solo,
  tileGeom,
  wallGeom,
  type Data,
  type Interior,
  type Params,
  type Pred,
} from './likeForLikeLib';
import { jointWindows, loadV, print1Windows } from './globalRefitLib';
import { readFileSync } from 'node:fs';

const K = 3,
  W = 4;
const ABS_FLOOR = 0.0008;
const REL_DARK = 0.1;
const TAU_MIN = 0.003;
const TAU_MAX = 0.3;
const Z0 = 5;
const ZSCALE = 5;
const loss = JOINT_DEFAULT_LOSS;
const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : 0;
};
const quant = (a: number[], q: number) => {
  const s = [...a].sort((x, y) => x - y);
  if (!s.length) return NaN;
  const h = (s.length - 1) * q,
    i = Math.floor(h);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (h - i);
};
const lab = (v: RGB) => linToLab(v.map((x) => Math.max(x, 1e-4)) as RGB);
const de00 = (a: RGB, b: RGB) => deltaE00(lab(a), lab(b));

export type SetName =
  'wall' | 'wedge1' | 'white' | 'V1' | 'V2' | 'wedge23' | 'p2768';

export interface BWin {
  w: JointWindow;
  set: SetName;
  /** Filaments the prediction depends on (cache key). */
  fils: number[];
  /** Prediction of the window. */
  get: (pr: Pred, m: ModelV2, p: Params) => RGB;
  /** Index of the A0 item (walls) or A0 wedge tile (wedge1 samples), else -1. */
  a0: number;
  /** Identity-mode reading (normalised); null = take it from the A0 prediction (wedge tiles depend on the model). */
  yId: RGB | null;
}

const filsOf = (w: JointWindow): number[] => {
  const s = new Set<number>(w.recipe.comps);
  const walk = (x: unknown) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) return x.forEach(walk);
    const o = x as Record<string, unknown>;
    if (typeof o.material === 'number') s.add(o.material);
    if (Array.isArray(o.comps)) (o.comps as number[]).forEach((c) => s.add(c));
    Object.values(o).forEach(walk);
  };
  walk(w.geometry);
  return [...s].sort();
};

/** The A0 data as windows (raw readings for the photometric model), plus the extra groups. */
export function buildWindows(
  root: string,
  d: Data,
  interior: Interior,
  extras: boolean,
): { a0: BWin[]; extra: BWin[] } {
  const a0: BWin[] = [];
  const p1 = print1Windows(root, false);
  d.items.forEach((it, i) => {
    const w = p1.find((x) => x.id === `P1:${it.name}`)!;
    a0.push({
      w,
      set: 'wall',
      fils: [],
      get: (pr) => pr.walls[i],
      a0: i,
      yId: it.meas,
    });
  });
  // white nubs of the three rows: the pure W wall (normalised to white by construction in identity mode: not a window there)
  for (const w of p1.filter((x) => x.role === 'W'))
    a0.push({
      w,
      set: 'white',
      fils: [W],
      get: (_pr, m) =>
        predictDet(m, solo(W), wallGeom(solo(W), 1.2, -1, interior)),
      a0: -1,
      yId: [WHITE_LEVEL, WHITE_LEVEL, WHITE_LEVEL],
    });
  // wedge photo 1 raw windows
  const WD = JSON.parse(
    readFileSync(
      `${root}/project/research/joint-fit/results/wedge_lin.json`,
      'utf8',
    ),
  ).p1 as Record<string, { overW: RGB; overK: RGB }[]>;
  const TH = [0.2, 0.4, 0.6, 0.8, 1.2, 1.6];
  const ORDER: [string, number][] = [
    ['Cyan', 0],
    ['Magenta', 1],
    ['Yellow', 2],
    ['Black', 3],
    ['White', 4],
  ];
  const ROWS_A0 = ['Cyan', 'Magenta', 'Yellow', 'White', 'Black']; // order of Pred.wedge
  ORDER.forEach(([name, f], ri) => {
    const r = WD[name];
    const mk = (
      id: string,
      half: 'K' | 'W',
      t: number,
      raw: RGB,
      role: 'sample' | 'K' | 'W',
      idx: number,
    ) => {
      const base = half === 'K' ? K : W;
      const recipe = role === 'sample' ? solo(f) : solo(base);
      const w: JointWindow = {
        id: `B1:${name}:${id}`,
        photoKey: 'B0.0',
        photo: 'B',
        piece: 0,
        frame: 0,
        feature:
          role === 'sample' ? (half === 'K' ? 'wedgeK' : 'wedgeW') : 'pinTop',
        role,
        recipe,
        geometry: tileGeom(base, t),
        orient: 'top',
        cls: role === 'sample' ? 'wedge' : role === 'K' ? 'pinK' : 'pinW',
        group: 0,
        u: (ri - 2) / 2,
        z: 0,
        raw,
        statRel: 0.01,
        n: 100,
        clipFrac: 0,
        crushFrac: 0,
      };
      a0.push({
        w,
        set: 'wedge1',
        fils: [],
        get:
          role === 'sample'
            ? (pr) => pr.wedge[idx].pred
            : (_pr, m) => predictDet(m, solo(base), tileGeom(base, 0)),
        a0: role === 'sample' ? idx : -1,
        yId: role === 'sample' ? null : [WHITE_LEVEL, WHITE_LEVEL, WHITE_LEVEL],
      });
    };
    mk('bareK', 'K', 0, r[0].overK, 'K', -1);
    mk('bareW', 'W', 0, r[0].overW, 'W', -1);
    const rowA0 = ROWS_A0.indexOf(name);
    TH.forEach((t, ti) => {
      mk(`${t}:W`, 'W', t, r[ti + 1].overW, 'sample', rowA0 * 12 + ti * 2);
      mk(`${t}:K`, 'K', t, r[ti + 1].overK, 'sample', rowA0 * 12 + ti * 2 + 1);
    });
  });
  const extra: BWin[] = [];
  if (extras) {
    const jw = jointWindows(root, loadV(root), true).filter(
      (w) => !w.photoKey.startsWith('B') || w.piece >= 1,
    );
    const p27 = print1Windows(root, true).filter((w) =>
      w.id.startsWith('P2768'),
    );
    for (const w of [...jw, ...p27]) {
      const set: SetName = w.id.startsWith('P2768')
        ? 'p2768'
        : w.photoKey.startsWith('B')
          ? 'wedge23'
          : w.piece === 0
            ? 'V1'
            : 'V2';
      extra.push({
        w,
        set,
        fils: filsOf(w),
        get: (_pr, m) => predictDet(m, w.recipe, w.geometry),
        a0: -1,
        yId: null,
      });
    }
  }
  return { a0, extra };
}

// ---- photometric groups ----
const termValue = (t: string, w: JointWindow): number => {
  const zt = (w.z - Z0) / ZSCALE;
  return t === '1'
    ? 1
    : t === 'u'
      ? w.u
      : t === 'uu'
        ? w.u * w.u
        : t === 'z'
          ? zt
          : w.u * zt;
};
interface Group {
  key: string;
  idx: number[];
  scale: [number, number, number];
  phot: PhotometricBasis;
}
function makeGroups(wins: BWin[]): Group[] {
  const by = new Map<string, number[]>();
  wins.forEach((b, i) =>
    by.set(b.w.photoKey, [...(by.get(b.w.photoKey) ?? []), i]),
  );
  const out: Group[] = [];
  for (const [key, idx] of by) {
    const ws = idx.map((i) => wins[i].w);
    const wedge = ws.some((w) => w.feature.startsWith('wedge'));
    const photo = ws[0].photo === 'B' ? 'T' : ws[0].photo;
    const terms: string[] = wedge
      ? ['1', 'u']
      : photo === 'F' && ws[0].group === 0
        ? ['1', 'u', 'uu', 'z', 'uz']
        : ['1', 'u', 'uu'];
    const whites = ws.filter((w) => w.role === 'W');
    const ref = whites.length ? whites : ws;
    const scale = [0, 1, 2].map(
      (c) => median(ref.map((w) => w.raw[c])) / WHITE_LEVEL,
    ) as [number, number, number];
    const nb = terms.length;
    const phi = new Float64Array(ws.length * nb);
    ws.forEach((w, k) =>
      terms.forEach((t, b) => (phi[k * nb + b] = termValue(t, w))),
    );
    out.push({
      key,
      idx,
      scale,
      phot: {
        nw: ws.length,
        nb,
        phi,
        fixed: terms.map((t) => (t === '1' ? 1 : null)),
        mean: terms.map((t) => (t === '1' ? 1 : 0)),
        sd: terms.map((t) => (t === '1' ? 10 : 0.6)),
        names: terms.map((t) => `field0.${t}`),
        sheenOf: ws.map(() => -1),
        sheenNames: [],
      },
    });
  }
  return out;
}

/** Per-photo identity scale (median W reference reading / WHITE_LEVEL, per channel) for the extra windows. */
function idScales(wins: BWin[]): Map<string, [number, number, number]> {
  const m = new Map<string, [number, number, number]>();
  for (const g of makeGroups(wins)) m.set(g.key, g.scale);
  return m;
}

export interface Fit {
  cost: number;
  stats: Map<JointClass, { q: number; s: number; n: number }>;
  /** Per window: in-fit dE00 (nuisance-corrected reading vs prediction; identity mode: the plain residual). */
  inFit: number[];
  nuisance: Record<string, number>;
  R: RGB[];
}

export class Bridge {
  readonly ev: Evaluator;
  readonly wins: BWin[];
  readonly groups: Group[];
  readonly photometric: boolean;
  readonly tau = new Map<JointClass, number>();
  readonly idScale: Map<string, [number, number, number]>;
  constructor(
    readonly d: Data,
    readonly interior: Interior,
    all: BWin[],
    photometric: boolean,
  ) {
    this.ev = new Evaluator(d, interior);
    this.photometric = photometric;
    // identity mode: A0 walls and wedge tiles (normalised by A0), no white nubs, no bare halves; extras as windows
    this.wins = photometric
      ? all
      : all.filter(
          (b) =>
            b.set === 'wall' ||
            (b.set === 'wedge1' && b.a0 >= 0) ||
            !['wall', 'white', 'wedge1'].includes(b.set),
        );
    this.groups = makeGroups(this.wins);
    this.idScale = idScales(all);
    for (const b of this.wins)
      if (!this.tau.has(b.w.cls)) this.tau.set(b.w.cls, 0.02);
  }

  /** Predictions of every window at p (cached per window through the Evaluator cache). */
  predictions(p: Params): { R: RGB[]; pr: Pred; m: ModelV2 } {
    const pr = this.ev.predict(p);
    const m = buildModel(p, this.interior, pr.alb);
    const R = this.wins.map((b) =>
      b.fils.length
        ? this.ev['pred'](p, b.fils, b.w.id, () => b.get(pr, m, p))
        : b.get(pr, m, p),
    );
    return { R, pr, m };
  }

  /** Identity-mode readings (normalised). */
  yIdentity(pr: Pred): RGB[] {
    return this.wins.map((b) => {
      if (b.yId) return b.yId;
      if (b.set === 'wedge1') return pr.wedge[b.a0].meas;
      const sc = this.idScale.get(b.w.photoKey)!;
      return b.w.raw.map((v, c) => v / sc[c]) as RGB;
    });
  }

  private sigma(y: number, statRel: number, cls: JointClass, scale: number) {
    const stat = Math.max(statRel * y, ABS_FLOOR);
    const tau = this.tau.get(cls) ?? 0.02;
    return Math.hypot(stat, tau * Math.max(y, REL_DARK * scale));
  }

  fit(p: Params): Fit {
    const { R, pr } = this.predictions(p);
    const nW = this.wins.length;
    const stats = new Map<JointClass, { q: number; s: number; n: number }>();
    const inFit: number[] = new Array(nW).fill(0);
    const nuisance: Record<string, number> = {};
    let cost = 0;
    const addStat = (b: BWin, m2: number, q: number, s: number) => {
      const u = irlsWeight(loss, m2);
      const st = stats.get(b.w.cls) ?? { q: 0, s: 0, n: 0 };
      st.q += (u * q) / 3;
      st.s += s / 3;
      st.n++;
      stats.set(b.w.cls, st);
    };
    if (!this.photometric) {
      const Y = this.yIdentity(pr);
      this.wins.forEach((b, i) => {
        let m2 = 0,
          q = 0,
          s = 0;
        for (let c = 0; c < 3; c++) {
          const y = Y[i][c];
          const sg = this.sigma(y, b.w.statRel, b.w.cls, 1);
          const r = (y - R[i][c]) / sg;
          m2 += r * r;
          const fl = Math.max(y, REL_DARK);
          q += (r * sg) ** 2 / fl ** 2;
          s += (Math.max(b.w.statRel * y, ABS_FLOOR) / fl) ** 2;
        }
        cost += robustRho(loss, m2);
        addStat(b, m2, q, s);
        inFit[i] = de00(R[i], Y[i]);
      });
      return { cost, stats, inFit, nuisance, R };
    }
    // photometric: the joint's inner IRLS and projected solves per photo
    const wt = new Float64Array(nW).fill(1);
    const sig = new Float64Array(3 * nW);
    const y = new Float64Array(3 * nW);
    const Rf = new Float64Array(3 * nW);
    for (const g of this.groups)
      for (const i of g.idx)
        for (let c = 0; c < 3; c++) {
          const b = this.wins[i];
          y[3 * i + c] = b.w.raw[c];
          Rf[3 * i + c] = R[i][c];
          sig[3 * i + c] = this.sigma(
            b.w.raw[c],
            b.w.statRel,
            b.w.cls,
            g.scale[c],
          );
        }
    const solve = (g: Group) => {
      const sub = (a: Float64Array) => {
        const o = new Float64Array(3 * g.idx.length);
        g.idx.forEach((i, k) => {
          for (let q = 0; q < 3; q++) o[3 * k + q] = a[3 * i + q];
        });
        return o;
      };
      return photometricSolve(
        {
          basis: g.phot,
          scale: g.scale,
          R: sub(Rf),
          y: sub(y),
          sigma: sub(sig),
          w: Float64Array.from(g.idx, (i) => wt[i]),
          n: 0,
        },
        false,
      );
    };
    for (let it = 0; it < 4; it++)
      for (const g of this.groups) {
        const o = solve(g);
        g.idx.forEach((i, k) => {
          const m2 =
            o.res[3 * k] ** 2 + o.res[3 * k + 1] ** 2 + o.res[3 * k + 2] ** 2;
          wt[i] = irlsWeight(loss, m2);
        });
      }
    for (const g of this.groups) {
      const o = solve(g);
      g.idx.forEach((i, k) => {
        const b = this.wins[i];
        let m2 = 0,
          q = 0,
          s = 0;
        const meas = [0, 1, 2].map((c) => {
          const f = o.field[3 * k + c];
          return f > 1e-6
            ? Math.max((b.w.raw[c] - o.add[3 * k + c]) / f, 1e-4)
            : R[i][c];
        }) as RGB;
        for (let c = 0; c < 3; c++) {
          const res = o.res[3 * k + c];
          m2 += res * res;
          const fl = Math.max(b.w.raw[c], REL_DARK * g.scale[c]);
          const lev = Math.min(0.9, o.lev[3 * k + c]);
          q += (res * sig[3 * i + c]) ** 2 / (1 - lev) / fl ** 2;
          s += (Math.max(b.w.statRel * b.w.raw[c], ABS_FLOOR) / fl) ** 2;
        }
        cost += robustRho(loss, m2);
        addStat(b, m2, q, s);
        inFit[i] = de00(R[i], meas);
      });
      for (const r of o.rRidge) cost += r * r;
      o.nuNames.forEach((nm, b) => (nuisance[`${nm}:${g.key}`] = o.nuVals[b]));
    }
    return { cost, stats, inFit, nuisance, R };
  }

  /** EM update of the model-error scales (JointEngine.updateTau). */
  updateTau(f: Fit) {
    for (const [cls, st] of f.stats) {
      if (st.n < 4) continue;
      const t2 = st.q / st.n - st.s / st.n;
      this.tau.set(
        cls,
        Math.min(TAU_MAX, Math.max(TAU_MIN, Math.sqrt(Math.max(0, t2)))),
      );
    }
  }

  /** Absolute residuals at p: prediction against the identity-normalised readings, per set. */
  absolute(
    p: Params,
  ): Record<string, { n: number; median: number; p90: number }> {
    const { R, pr } = this.predictions(p);
    const Y = this.yIdentity(pr);
    const by: Record<string, number[]> = {};
    this.wins.forEach((b, i) => {
      if (b.set === 'white') return;
      if (b.w.role !== 'sample') return;
      (by[b.set] ??= []).push(de00(R[i], Y[i]));
    });
    return Object.fromEntries(
      Object.entries(by).map(([k, v]) => [
        k,
        { n: v.length, median: quant(v, 0.5), p90: quant(v, 0.9) },
      ]),
    );
  }
}
