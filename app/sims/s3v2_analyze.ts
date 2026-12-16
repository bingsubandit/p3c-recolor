// S3 v2 analysis: merges the shards of s3v2_prior.sim.ts and s3v2_profile.sim.ts into the result JSON of the v2
// pre-declaration (project/research/s3-prior-prereg-v2-2026-12-16.md). Usage: npx tsx sims/s3v2_analyze.ts SHARDS_DIR OUT_DIR
// Reads only the shard files; no measurement file.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  clusterBootstrap,
  dersimonianLaird,
  mean,
  median,
  percentileInterval,
  unweightedMoment,
  type Interval,
} from './s3Stats';
import { type Material } from './s3Data';
import { S3V2_CONFIG as S3_CONFIG } from './s3v2Config';

interface FitSum {
  seconds: number;
  keys: [number, number][];
  theta: number[];
  invDiag: number[];
  atBound: boolean[];
  rss: number;
  nu: number;
  nEff: number;
  p: number;
  rounds: {
    iterations: number;
    maxIter: number;
    stop: 'tolerance' | 'stall' | 'cap';
  }[];
  noise?: { pre: number; post: number; tol: number; seeds: number };
  rowSq: { palette: string; pure: boolean; sq: number }[];
  seed?: number;
}
interface FullShard {
  commit: string;
  runId: string;
  smoke: boolean;
  materials: Material[];
  lnMu: { E1: number[]; E2: number[] };
  nRows: number;
  fit: FitSum & { start: string };
}
interface Prof {
  optimum: { rss: number; nu: number };
  profile: {
    f: number;
    c: number;
    side: 'lo' | 'hi';
    rss: number;
    nu: number;
    rounds: FitSum['rounds'];
  }[];
}
interface Fold {
  commit: string;
  runId: string;
  heldOut: number;
  orphans: number[];
  nTrainRows: number;
  train: FitSum;
  trainFree: number[];
  held: FitSum;
  nHeldRows: number;
}

const [shards, outDir] = [process.argv[2], process.argv[3]];
const files = readdirSync(shards);
const read = <T>(f: string) =>
  JSON.parse(readFileSync(join(shards, f), 'utf8')) as T;
const fullShards = files
  .filter((f) => /^s3v2_full_/.test(f))
  .map((f) => read<FullShard>(f));
const pick = (start: string) =>
  fullShards
    .filter((x) => x.fit.start === start)
    .sort((a, b) => a.fit.seed! - b.fit.seed!);
const midShards = pick('mid');
const full = {
  ...midShards[0],
  fits: midShards.map((x) => x.fit as FitSum),
  startE1: pick('E1')[0]?.fit as FitSum | undefined,
  startE2: pick('E2')[0]?.fit as FitSum | undefined,
};
const folds = files
  .filter((f) => /^s3v2_fold_\d+\.json$/.test(f))
  .map((f) => read<Fold>(f))
  .sort((a, b) => a.heldOut - b.heldOut);
const profs = files
  .filter((f) => /^s3v2_prof_\d+\.json$/.test(f))
  .map((f) => read<Prof>(f));
const mats = full.materials;
const CH = ['R', 'G', 'B'] as const;
const { B, seed: BSEED, level } = S3_CONFIG.bootstrap;

// ---- identifiability by the profile at the box bounds ---------------------------------------------------------------
// objective C = rss / 2; noise scale s2 = rss_opt / nu_opt (misfit as noise); the 95 % profile interval is
// {C - C_opt <= chi2_1(0.95) / 2 x s2}. A value is unidentified when the bound is inside it on either side.
const s2Opt = full.fits[0].rss / full.fits[0].nu;
const profThr = (S3_CONFIG.profile.chi2 / 2) * s2Opt;
const unident = new Map<string, { lo?: number; hi?: number }>();
const profTable: {
  f: number;
  c: number;
  dLo?: number;
  dHi?: number;
  unidentified: boolean;
}[] = [];
for (const m of mats)
  for (let c = 0; c < 3; c++) {
    const q = (side: 'lo' | 'hi') => {
      const p = profs
        .flatMap((x) => x.profile)
        .find((z) => z.f === m.index && z.c === c && z.side === side);
      return p ? p.rss / 2 - full.fits[0].rss / 2 : undefined;
    };
    const dLo = q('lo');
    const dHi = q('hi');
    if (dLo === undefined && dHi === undefined) continue;
    const un =
      (dLo !== undefined && dLo <= profThr) ||
      (dHi !== undefined && dHi <= profThr);
    profTable.push({ f: m.index, c, dLo, dHi, unidentified: un });
    if (un) unident.set(`${m.index}:${c}`, { lo: dLo, hi: dHi });
  }
const unidentCounts = ['R', 'G', 'B'].map((ch, c) => ({
  ch,
  count: [...unident.keys()].filter((k) => k.endsWith(`:${c}`)).length,
  materials: [...unident.keys()]
    .filter((k) => k.endsWith(`:${c}`))
    .map(
      (k) =>
        mats[Number(k.split(':')[0])].palette +
        ' ' +
        mats[Number(k.split(':')[0])].name,
    ),
}));

// ---- per fit: estimate and sampling variance per (material, channel) -------------------------------------------
interface PC {
  theta: number;
  v: number;
  ok: boolean;
}
function perMaterial(s: FitSum, scale2?: number): Map<string, PC> {
  const s2 = scale2 ?? (s.nu > 0 ? s.rss / s.nu : NaN);
  const m = new Map<string, PC>();
  s.keys.forEach(([f, c], k) => {
    const v = s2 * s.invDiag[k];
    m.set(`${f}:${c}`, {
      theta: s.theta[k],
      v,
      ok:
        !s.atBound[k] &&
        Number.isFinite(v) &&
        v > 0 &&
        !unident.has(`${f}:${c}`),
    });
  });
  return m;
}
const lmConverged = (s: FitSum) => s.rounds[s.rounds.length - 1].stop !== 'cap';
const idKey = (f: number, c: number) => `${f}:${c}`;

// full fit: mean over seeds, Laplace variance plus the variance of the mean over seeds
const fullPer = full.fits.map((s) => perMaterial(s));
const fullPC = new Map<string, PC>();
for (const key of fullPer[0].keys()) {
  const xs = fullPer.map((m) => m.get(key)!);
  const th = mean(xs.map((x) => x.theta));
  const seedVar =
    xs.length > 1
      ? xs.reduce((a, x) => a + (x.theta - th) ** 2, 0) / (xs.length - 1)
      : 0;
  const v = mean(xs.map((x) => x.v)) + seedVar / xs.length;
  fullPC.set(key, {
    theta: th,
    v,
    ok: xs.every((x) => x.ok) && Number.isFinite(v),
  });
}

// ---- moment estimates ------------------------------------------------------------------------------------------
type M = 'E1' | 'E2';
const clusterOf = (items: number[]) => {
  const prods = [...new Set(mats.map((m) => m.product))];
  return items.map((i) => prods.indexOf(mats[i].product));
};
interface Est {
  k: number;
  b: number;
  seB: number;
  sigmaP: number;
  tau2Raw: number;
  bU: number;
  sigmaPU: number;
  ci: {
    byMaterial: { b: Interval; sigmaP: Interval; tau2Zero: number };
    byProduct: { b: Interval; sigmaP: Interval; tau2Zero: number };
  };
}
function estimate(y: number[], v: number[], idx: number[]): Est {
  const dl = dersimonianLaird(y, v);
  const un = unweightedMoment(y, v);
  const boot = (cluster: number[], seed: number) => {
    const reps = clusterBootstrap(cluster, B, seed, (items) =>
      dersimonianLaird(
        items.map((i) => y[i]),
        items.map((i) => v[i]),
      ),
    );
    return {
      b: percentileInterval(
        reps.map((r) => r.b),
        level,
      ),
      sigmaP: percentileInterval(
        reps.map((r) => Math.sqrt(r.tau2)),
        level,
      ),
      tau2Zero: reps.filter((r) => r.tau2 === 0).length / reps.length,
    };
  };
  return {
    k: y.length,
    b: dl.b,
    seB: dl.seB,
    sigmaP: Math.sqrt(dl.tau2),
    tau2Raw: dl.tau2Raw,
    bU: un.b,
    sigmaPU: Math.sqrt(un.tau2),
    ci: {
      byMaterial: boot(
        y.map((_, i) => i),
        BSEED,
      ),
      byProduct: boot(clusterOf(idx), BSEED + 1),
    },
  };
}
const GROUPS = {
  all: () => true,
  withTD: (m: Material) => m.td !== undefined,
} as const;
type G = keyof typeof GROUPS;

function items(pc: Map<string, PC>, c: number, g: G) {
  return mats
    .filter((m) => GROUPS[g](m) && pc.get(idKey(m.index, c))?.ok)
    .map((m) => m.index);
}

const estimates: Record<string, Est> = {};
const yOf = (pc: Map<string, PC>, e: M, f: number, c: number) =>
  pc.get(idKey(f, c))!.theta - full.lnMu[e][f];
for (const e of ['E1', 'E2'] as M[])
  for (const g of Object.keys(GROUPS) as G[])
    CH.forEach((ch, c) => {
      const idx = items(fullPC, c, g);
      estimates[`${e}/${g}/${ch}`] = estimate(
        idx.map((f) => yOf(fullPC, e, f, c)),
        idx.map((f) => fullPC.get(idKey(f, c))!.v),
        idx,
      );
    });

// ---- start check: E1-start and E2-start fits (same seed), identified values only --------------------------------------
let startCheck: unknown;
let startFailures = 0;
if (full.startE1 && full.startE2) {
  const a = perMaterial(full.startE1);
  const b = perMaterial(full.startE2);
  const seedSdOf = (key: string) => {
    const th = fullPer.map((m) => m.get(key)!.theta);
    const mu = mean(th);
    return Math.sqrt(
      th.reduce((q, x) => q + (x - mu) ** 2, 0) / (th.length - 1),
    );
  };
  const keys = [...a.keys()].filter((k) => !unident.has(k));
  // pooled seed sd per channel: rms of the per-value sds (2 degrees of freedom each, pooled over the identified values)
  const pooled = [0, 1, 2].map((c) => {
    const sds = keys.filter((k) => k.endsWith(`:${c}`)).map(seedSdOf);
    return Math.sqrt(mean(sds.map((x) => x * x)));
  });
  const tolC = pooled.map(
    (x) => S3_CONFIG.accept.level * S3_CONFIG.accept.differenceOfTwoRuns * x,
  );
  const rows = keys.map((k) => {
    const c = Number(k.split(':')[1]);
    const d = a.get(k)!.theta - b.get(k)!.theta;
    return {
      key: k,
      c,
      d,
      tol: tolC[c],
      tolOwn:
        S3_CONFIG.accept.level *
        S3_CONFIG.accept.differenceOfTwoRuns *
        seedSdOf(k),
    };
  });
  const fails = rows.filter((r) => Math.abs(r.d) > r.tol);
  startFailures = fails.length;
  startCheck = {
    identifiedValues: rows.length,
    pooledSeedSd: pooled,
    tolerance: tolC,
    failures: fails.map((r) => ({
      material: mats[Number(r.key.split(':')[0])].name,
      palette: mats[Number(r.key.split(':')[0])].palette,
      ch: CH[r.c],
      diff: r.d,
      tol: r.tol,
    })),
    failuresPerValueSd: rows.filter((r) => Math.abs(r.d) > r.tolOwn).length,
    maxAbsDiff: Math.max(...rows.map((r) => Math.abs(r.d))),
    rmsDiff: Math.sqrt(mean(rows.map((r) => r.d * r.d))),
    lmStop: [full.startE1, full.startE2].map(
      (x) => x.rounds[x.rounds.length - 1].stop,
    ),
  };
}

// ---- leave-one-material-out -------------------------------------------------------------------------------------
interface Lomo {
  m: number;
  c: number;
  e: M;
  bMinus: number;
  tauMinus2: number;
  yHeld: number;
  vHeld: number;
  z: number;
}
const lomo: Lomo[] = [];
for (const fd of folds) {
  const m = fd.heldOut;
  const train = perMaterial(fd.train);
  const heldS2 = fd.train.nu > 0 ? fd.train.rss / fd.train.nu : NaN;
  const held = perMaterial(fd.held, heldS2);
  for (const e of ['E1', 'E2'] as M[])
    CH.forEach((_, c) => {
      const idx = mats
        .filter((x) => x.index !== m && train.get(idKey(x.index, c))?.ok)
        .map((x) => x.index);
      const dl = dersimonianLaird(
        idx.map((f) => train.get(idKey(f, c))!.theta - full.lnMu[e][f]),
        idx.map((f) => train.get(idKey(f, c))!.v),
      );
      const h = held.get(idKey(m, c));
      if (!h || !h.ok) return;
      const y = h.theta - full.lnMu[e][m];
      lomo.push({
        m,
        c,
        e,
        bMinus: dl.b,
        tauMinus2: dl.tau2,
        yHeld: y,
        vHeld: h.v,
        z: (y - dl.b) / Math.sqrt(dl.tau2 + h.v + dl.seB ** 2),
      });
    });
}
const lomoSummary: Record<string, unknown> = {};
const groupIdx = (g: G, rows: Lomo[]) =>
  rows.filter((r) => GROUPS[g](mats[r.m]));
for (const e of ['E1', 'E2'] as M[])
  for (const g of Object.keys(GROUPS) as G[])
    CH.forEach((ch, c) => {
      const rows = groupIdx(
        g,
        lomo.filter((r) => r.e === e && r.c === c),
      );
      if (!rows.length) return;
      lomoSummary[`${e}/${g}/${ch}`] = {
        n: rows.length,
        bMinusRange: [
          Math.min(...rows.map((r) => r.bMinus)),
          Math.max(...rows.map((r) => r.bMinus)),
        ],
        sigmaPMinusRange: [
          Math.sqrt(Math.min(...rows.map((r) => r.tauMinus2))),
          Math.sqrt(Math.max(...rows.map((r) => r.tauMinus2))),
        ],
        meanZ2: mean(rows.map((r) => r.z * r.z)),
        coverage95:
          rows.filter((r) => Math.abs(r.z) <= 1.959964).length / rows.length,
        msYHeld: mean(rows.map((r) => r.yHeld ** 2)),
        msYHeldMinusB: mean(rows.map((r) => (r.yHeld - r.bMinus) ** 2)),
      };
    });

// E1 against E2, paired over materials (plan 2A: only where at least one ingredient changes, all-material separately)
function paired(g: G, c: number) {
  const rows = lomo.filter((x) => x.c === c);
  const pairs = rows
    .filter((r) => r.e === 'E1' && GROUPS[g](mats[r.m]))
    .map((e1) =>
      [
        e1.m,
        { e1, e2: rows.find((r) => r.e === 'E2' && r.m === e1.m) },
      ] as const,
    )
    .filter(
      (x): x is [number, { e1: Lomo; e2: Lomo }] => x[1].e2 !== undefined,
    ) as [number, { e1: Lomo; e2: Lomo }][];
  const stat =
    (sel: (p: { e1: Lomo; e2: Lomo }) => number) =>
    (ii: number[]) =>
      mean(ii.map((i) => sel(pairs[i][1])));
  const sq0 = (p: { e1: Lomo; e2: Lomo }) => p.e1.yHeld ** 2 - p.e2.yHeld ** 2;
  const sqB = (p: { e1: Lomo; e2: Lomo }) =>
    (p.e1.yHeld - p.e1.bMinus) ** 2 - (p.e2.yHeld - p.e2.bMinus) ** 2;
  const cl = pairs.map((_, i) => i);
  const one = (f: (p: { e1: Lomo; e2: Lomo }) => number, seed: number) => {
    const reps = clusterBootstrap(cl, B, seed, stat(f));
    return {
      mean: stat(f)(cl),
      ci: percentileInterval(reps, level),
    };
  };
  return {
    n: pairs.length,
    medianAbsE1: median(pairs.map(([, p]) => Math.abs(p.e1.yHeld))),
    medianAbsE2: median(pairs.map(([, p]) => Math.abs(p.e2.yHeld))),
    meanSqDiffE1minusE2: one(sq0, BSEED + 2),
    meanSqDiffShiftedE1minusE2: one(sqB, BSEED + 3),
  };
}
const e1vsE2: Record<string, unknown> = {};
for (const g of Object.keys(GROUPS) as G[])
  CH.forEach((ch, c) => {
    if (lomo.length) e1vsE2[`${g}/${ch}`] = paired(g, c);
  });
// the same comparison on the full-fit y (no held-out refit), per channel
const e1vsE2Full: Record<string, unknown> = {};
for (const g of Object.keys(GROUPS) as G[])
  CH.forEach((ch, c) => {
    const idx = items(fullPC, c, g);
    const d = idx.map(
      (f) => yOf(fullPC, 'E1', f, c) ** 2 - yOf(fullPC, 'E2', f, c) ** 2,
    );
    const reps = clusterBootstrap(
      idx.map((_, i) => i),
      B,
      BSEED + 4,
      (ii) => mean(ii.map((i) => d[i])),
    );
    e1vsE2Full[`${g}/${ch}`] = {
      n: idx.length,
      meanSqDiffE1minusE2: mean(d),
      ci: percentileInterval(reps, level),
    };
  });

// ---- sigma_0, nu_0 ----------------------------------------------------------------------------------------------
function chi2sf(x: number, df: number): number {
  // regularised upper incomplete gamma Q(df/2, x/2): series for x < a + 1, else Lentz continued fraction
  const a = df / 2;
  const t = x / 2;
  const lg = (z: number): number => {
    const g = [
      676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012,
      9.9843695780195716e-6, 1.5056327351493116e-7,
    ];
    z -= 1;
    let s = 0.99999999999980993;
    g.forEach((c, i) => (s += c / (z + i + 1)));
    const tt = z + g.length - 0.5;
    return (
      0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(tt) - tt + Math.log(s)
    );
  };
  if (t < a + 1) {
    let sum = 1 / a;
    let term = sum;
    for (let n = 1; n < 500; n++) {
      term *= t / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-14) break;
    }
    return 1 - sum * Math.exp(-t + a * Math.log(t) - lg(a));
  }
  let b = t + 1 - a;
  let c = 1e300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.exp(-t + a * Math.log(t) - lg(a)) * h;
}
const s2Seeds = full.fits.map((s) => s.rss / s.nu);
const palettes = [...new Set(mats.map((m) => m.palette))].filter((p) =>
  full.fits[0].rowSq.some((r) => r.palette === p),
);
const palettePart = palettes.map((p) => {
  const nuP = (s: FitSum) => {
    const nMix = s.rowSq.filter((r) => r.palette === p && !r.pure).length;
    const nMat = mats.filter((m) => m.palette === p).length;
    return 3 * nMix - 3 * nMat;
  };
  const s2 = mean(
    full.fits.map(
      (s) =>
        s.rowSq
          .filter((r) => r.palette === p && !r.pure)
          .reduce((a, r) => a + r.sq, 0) / nuP(s),
    ),
  );
  return { palette: p, nu: nuP(full.fits[0]), s2 };
});
const nuAll = full.fits[0].nu;
const s2All = mean(s2Seeds);
const sumNu = palettePart.reduce((a, q) => a + q.nu, 0);
const bartlett =
  palettePart.length > 1
    ? (() => {
        const k = palettePart.length;
        const num =
          sumNu *
            Math.log(palettePart.reduce((a, q) => a + q.nu * q.s2, 0) / sumNu) -
          palettePart.reduce((a, q) => a + q.nu * Math.log(q.s2), 0);
        const corr =
          1 +
          (palettePart.reduce((a, q) => a + 1 / q.nu, 0) - 1 / sumNu) /
            (3 * (k - 1));
        const stat = num / corr;
        return { stat, df: k - 1, p: chi2sf(stat, k - 1) };
      })()
    : undefined;
const sigma0 = {
  sigma0: Math.sqrt(s2All),
  nu0Nominal: nuAll,
  s2PerSeed: s2Seeds,
  palettes: palettePart.map((q) => ({
    palette: q.palette,
    nu: q.nu,
    sigma: Math.sqrt(q.s2),
  })),
  bartlett,
};

// ---- convergence -------------------------------------------------------------------------------------------------
function conv(label: string, fits: FitSum[]) {
  const nMat = (s: FitSum) =>
    [...new Set(s.keys.map(([f]) => f))].filter((f) =>
      [0, 1, 2].some((c) => {
        const k = s.keys.findIndex(([ff, cc]) => ff === f && cc === c);
        return (
          k < 0 ||
          s.atBound[k] ||
          !(s.invDiag[k] > 0) ||
          !Number.isFinite(s.invDiag[k])
        );
      }),
    ).length;
  return {
    label,
    fits: fits.length,
    lmNotConverged: fits.filter((s) => !lmConverged(s)).length,
    stops: Object.fromEntries(
      ['tolerance', 'stall', 'cap'].map((t) => [
        t,
        fits.filter((s) => s.rounds[s.rounds.length - 1].stop === t).length,
      ]),
    ),
    iterationsLastRound: {
      median: median(fits.map((s) => s.rounds[s.rounds.length - 1].iterations)),
      max: Math.max(
        ...fits.map((s) => s.rounds[s.rounds.length - 1].iterations),
      ),
    },
    objectiveNoiseSd: {
      median: median(fits.map((s) => s.noise?.pre ?? NaN)),
      postMedian: median(fits.map((s) => s.noise?.post ?? NaN)),
    },
    materialsAtBoundOrSingular: fits.map(nMat),
    seconds: {
      median: median(fits.map((s) => s.seconds)),
      max: Math.max(...fits.map((s) => s.seconds)),
    },
  };
}
const convergence = [
  conv('full', full.fits),
  ...(full.startE1 && full.startE2
    ? [conv('startCheck', [full.startE1, full.startE2])]
    : []),
  conv(
    'foldTrain',
    folds.map((f) => f.train),
  ),
  conv(
    'foldHeld',
    folds.map((f) => f.held),
  ),
];
const unusable = mats
  .map((m) => ({
    name: `${m.palette} ${m.name}`,
    channels: CH.filter((_, c) => !fullPC.get(idKey(m.index, c))?.ok),
  }))
  .filter((x) => x.channels.length);

const result = {
  schema: 's3-prior-v1',
  provenance: {
    commit: full.commit,
    runIds: [...new Set([full.runId, ...folds.map((f) => f.runId)])],
    foldCommits: [...new Set(folds.map((f) => f.commit))],
    smoke: full.smoke,
    configSha256: createHash('sha256')
      .update(JSON.stringify(S3_CONFIG))
      .digest('hex'),
    predictionConfigFileSha256: (() => {
      try {
        return createHash('sha256')
          .update(
            readFileSync(
              join(
                import.meta.dirname,
                '../../config/prediction-config-v0.json',
              ),
            ),
          )
          .digest('hex');
      } catch {
        return null;
      }
    })(),
    config: S3_CONFIG,
  },
  materials: mats.map((m) => ({
    ...m,
    lnMuE1: full.lnMu.E1[m.index],
    lnMuE2: full.lnMu.E2[m.index],
    channels: CH.map((ch, c) => {
      const pc = fullPC.get(idKey(m.index, c));
      return pc
        ? {
            ch,
            theta: pc.theta,
            v: pc.v,
            ok: pc.ok,
            yE1: yOf(fullPC, 'E1', m.index, c),
            yE2: yOf(fullPC, 'E2', m.index, c),
          }
        : { ch };
    }),
  })),
  estimates,
  startCheck,
  identifiability: {
    threshold: profThr,
    s2: s2Opt,
    counts: unidentCounts,
    table: profTable,
  },
  lomo: { folds: folds.length, summary: lomoSummary, rows: lomo },
  e1vsE2: { heldOut: e1vsE2, fullFit: e1vsE2Full },
  sigma0,
  convergence,
  unusable,
  stopConditions: {
    identifiedStartCheckFailures: startFailures,
    fullFitsAtCap: full.fits.filter((x) => !lmConverged(x)).length,
    foldTrainAtCap: folds.filter((x) => !lmConverged(x.train)).length,
  },
};
mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, 's3_result.json'),
  JSON.stringify(result, null, 1) + '\n',
);
console.log(
  JSON.stringify(
    {
      estimates: Object.fromEntries(
        Object.entries(estimates).map(([k, e]) => [
          k,
          {
            k: e.k,
            b: +e.b.toFixed(3),
            sigmaP: +e.sigmaP.toFixed(3),
            bCI: e.ci.byMaterial.b,
            sigmaCI: e.ci.byMaterial.sigmaP,
          },
        ]),
      ),
      sigma0,
      convergence,
      unusable,
      startCheck,
    },
    null,
    1,
  ),
);
