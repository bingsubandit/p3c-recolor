// Gates G1 and G2 of the deterministic 2D cell solver (v2/cell2d.ts), steps 1 and 2 of
// project/research/deterministic-rte-nonflat.md. Synthetic only. Draws are seeds 81..88 of the prior (as the AD gate);
// the E2 truths 71..78 are never used. Output $SIM_OUT/cell_gate_<mode>_<class>.json and .txt.
//
// ===== GATE RULES (G1/G2 written before any G2 run, G3 before any G3 run; do not edit after the first dispatch) =====
// Unit of one "row-channel": one class, one draw (81..88), one colour channel (24 per class).
//
// G1 (GATE=g1, class F:wall:0 is the gate; F:skinK:0 and F:skinW:0 are run as extra checks of the tail operator).
//   value:    |cell - AD| <= 1e-4 AND |cell - AD| <= 1e-3 * AD, on every row-channel (AD = adValue, exact for 1D rows).
//   gradient: the adjoint derivatives (d/dlog mut, d/dlogit alb of every material in the row, d/dlogit ri) against
//             central finite differences of the cell solver itself (steps +-0.1 % in mut, +-0.01 logit in alb and ri):
//             norm of the difference / norm of the FD vector <= 1 % on every row-channel.
//   cost:     forward (mesh + element inverses + solve) <= 500 ms per row-channel, single thread, Node (median reported
//             and the maximum; the gate is the maximum over the class after a warm-up row).
//   Verdict G1 passes iff the three hold for F:wall:0. A miss after mesh / angle refinement stops step 1.
//
// G2 (GATE=g2, one class per job: F:wall:1, F:skinK:1, F:skinW:1; cell solver at its default options).
//   Reference: the full MC kernel (runKernel, no tail operator) at PHOTONS photons (default 2 000 000) on 4 seeds,
//   with its score-function gradients (dMut, dAlb; control variate on). Per row-channel, MC value = mean of the 4
//   seeds, MC sd of that mean = sqrt(mean of the kernel variances / 4).
//   value:    err = |cell - MC|; err_adj = max(0, err - 2 * sd_MC)  (credit of two MC standard deviations).
//             Pass iff err_adj <= 0.005 * MC  AND  err_adj <= 0.5 * obsSd, with obsSd = 0.004 * MC (the relative
//             observation noise of simObsV3), i.e. in effect err_adj <= 0.2 % of the value.
//   gradient: g = (d/dlog mut_k, d/dlogit alb_k) over the materials k of the row, and d/dlogit ri; e = ||g_cell - g_MC||,
//             sdg = sqrt(sum of the squared sds of the MC components over the 4 seeds / 4).
//             Pass iff e <= 0.05 * ||g_MC||  OR  e <= 2 * sdg (within the MC CI).
//   Verdict per class: passes iff all 24 row-channels pass both. The miss factor is
//             max over row-channels of max(err_adj / allowed value error, e_adj / (0.05 ||g_MC||)); the lead stops
//             if it exceeds 2 for a class (e_adj = max(0, e - 2 sdg)).
//   Convergence tables (draw 81): buffer depth 0 / 0.15 / 0.3 / 0.6 mm, and mesh / angle refinements (polar nodes n,
//   azimuths nPhi, z elements tauZ, x grading tau0 and hx, cone quadrature), each as the value and its difference to
//   a fine reference solve of the same row, plus the same against the MC value.
//
// G3 (GATE=g3, one class per job: F:roofF:0, F:roofF:1, T:roofT:0, T:roofT:1; the cell solver at its roof defaults, n 6,
//   nPhi 10, cone 4x8, tol 1e-4, decoupled beams). Written before the first G3 run, against the kernel after the roof-gap
//   fix (3857c1f, aff4e5c). Identical to G2: same reference (4 seeds, PHOTONS photons, default 2 000 000), same value rule
//   (err_adj <= 0.5 % relative and <= 0.5 obsSd after the 2 sd MC credit), same gradient rule (norm error <= 5 % or inside
//   the MC CI), same verdict and miss factor (stop if > 2 for a class). The kernel commit of the reference run is recorded
//   from KERNEL_COMMIT in the summary.
//
// G3b (GATE=g3b DRAW0=89, same four classes, one per job). G3 (draws 81-88, roof defaults) failed. The settings were
//   chosen from the cell's own refinement table only (cell_roof_rich.sim.ts: the middle level, whose spread to the finest
//   level is median 0.113 %, max 0.51 %; no MC): n 8, nPhi 14, cone 5x11, tau0 0.07, hx 0.07, rho 1.2, hz 0.02,
//   tol 1e-5 (G3B in this file). RULE IDENTICAL TO G3, on fresh draws 89..96 (not used by G3 or any fit of the cell),
//   4 seeds, PHOTONS photons. Kernel commit and cost per row-channel are recorded; stop if it fails again or if the
//   forward costs more than 1 s per row-channel on the runner.
//
// Variables: GATE=g1|g2|g3|g3b|conv, DRAW0 (first draw seed, default 81), CLASS=<id>, PHOTONS, DRAWS (default 8). Smoke test: GATE=g2 PHOTONS=20000 DRAWS=1.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { cellSolve, type CellOptions } from '../src/lib/lightmodel/v2/cell2d';
import { runKernel } from '../src/lib/lightmodel/v2/kernel';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { setupClasses } from '../tests/helpers/geometryClasses';
import { anchorWhite, drawTruth, priorModel } from '../tests/helpers/simObsV3';
import type { KernelInput } from '../src/lib/lightmodel/v2/types';

const MODE = process.env.GATE ?? 'g1';
const DRAW0 = Number(process.env.DRAW0 ?? 81);
/** G3b roof settings: the middle refinement level of cell_roof_rich.sim.ts, GMRES tol 1e-5. */
const G3B: CellOptions = {
  n: 8,
  nPhi: 14,
  coneNs: 5,
  conePh: 11,
  tau0: 0.07,
  hx: 0.07,
  rho: 1.2,
  hz: 0.02,
  tol: 1e-5,
};
const CLASSES = (process.env.CLASS ?? 'F:wall:0').split(',');
const PHOTONS = Number(process.env.PHOTONS ?? 2_000_000);
const DRAWS = Number(process.env.DRAWS ?? 8);
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');
const SEEDS = [201, 202, 203, 204];

const norm = (v: number[]) => Math.sqrt(v.reduce((a, x) => a + x * x, 0));
const median = (v: number[]) =>
  [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const logit = (p: number) => Math.log(p / (1 - p));
const expit = (u: number) => 1 / (1 + Math.exp(-u));

interface Grad {
  /** one entry per (material, kind) in a fixed order, plus 'ri' */
  keys: string[];
  v: number[];
}

/** d/dlog mut, d/dlogit alb per kernel material that matters, d/dlogit ri, from raw derivative arrays. */
function scaled(
  inp: KernelInput,
  dMut: ArrayLike<number>,
  dAlb: ArrayLike<number>,
  dRi: number,
  used: number[],
): Grad {
  const keys: string[] = [];
  const v: number[] = [];
  for (const k of used) {
    keys.push(`mut:${k}`);
    v.push(dMut[k] * inp.materials.mut[k]);
    keys.push(`alb:${k}`);
    const a = inp.materials.alb[k];
    v.push(dAlb[k] * a * (1 - a));
  }
  keys.push('ri');
  v.push(dRi * inp.ri * (1 - inp.ri));
  return { keys, v };
}

/** Kernel materials that carry weight in a row: those with a nonzero adjoint derivative. */
function usedOf(dMut: ArrayLike<number>, dAlb: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let k = 0; k < dMut.length; k++)
    if (dMut[k] !== 0 || dAlb[k] !== 0) out.push(k);
  return out;
}

function withMaterials(
  inp: KernelInput,
  k: number,
  kind: 'mut' | 'alb' | 'ri',
  sgn: number,
  step: number,
): KernelInput {
  if (kind === 'ri') return { ...inp, ri: expit(logit(inp.ri) + sgn * step) };
  const mut = Float64Array.from(inp.materials.mut);
  const alb = Float64Array.from(inp.materials.alb);
  if (kind === 'mut') mut[k] *= 1 + sgn * step;
  else alb[k] = expit(logit(alb[k]) + sgn * step);
  return { ...inp, materials: { ...inp.materials, mut, alb } };
}

/** Central finite differences of the cell solver in the same scaled coordinates. */
function fdGrad(inp: KernelInput, used: number[], opts: CellOptions): Grad {
  const keys: string[] = [];
  const v: number[] = [];
  const f = (x: KernelInput) => cellSolve(x, opts).value;
  for (const k of used) {
    const h = 1e-3;
    keys.push(`mut:${k}`);
    v.push(
      (f(withMaterials(inp, k, 'mut', 1, h)) -
        f(withMaterials(inp, k, 'mut', -1, h))) /
        (Math.log(1 + h) - Math.log(1 - h)),
    );
    keys.push(`alb:${k}`);
    v.push(
      (f(withMaterials(inp, k, 'alb', 1, 0.01)) -
        f(withMaterials(inp, k, 'alb', -1, 0.01))) /
        0.02,
    );
  }
  keys.push('ri');
  v.push(
    (f(withMaterials(inp, 0, 'ri', 1, 0.01)) -
      f(withMaterials(inp, 0, 'ri', -1, 0.01))) /
      0.02,
  );
  return { keys, v };
}

const draws = () => {
  const prior = priorModel();
  return Array.from({ length: DRAWS }, (_, d) => {
    const m = anchorWhite(drawTruth(prior, DRAW0 + d), 4, 6000);
    m.deposit = 0.02;
    return { seed: DRAW0 + d, m };
  });
};

function g1(cls: string, lines: string[]): Record<string, unknown> {
  const { picks } = setupClasses();
  const row = picks.find((p) => p.id === cls);
  if (!row) throw new Error(`unknown class ${cls}`);
  const rows: Record<string, unknown>[] = [];
  const tFwd: number[] = [];
  const tAdj: number[] = [];
  let ok = true;
  {
    // warm-up (JIT) on the first draw, not scored for time
    const d0 = draws()[0];
    const inp = buildKernelInput(d0.m, row.recipe, row.geometry, 0, 1, 0).input;
    cellSolve(inp, { grad: true });
  }
  for (const { seed, m } of draws())
    for (let ch = 0; ch < 3; ch++) {
      const inp = buildKernelInput(m, row.recipe, row.geometry, ch, 1, 0).input;
      const ad = adValue(inp);
      const t0 = performance.now();
      const fwd = cellSolve(inp, {});
      const tF = performance.now() - t0;
      const r = cellSolve(inp, { grad: true });
      const used = usedOf(r.dMut as Float64Array, r.dAlb as Float64Array);
      const ga = scaled(
        inp,
        r.dMut as Float64Array,
        r.dAlb as Float64Array,
        r.dRi as number,
        used,
      );
      const gf = fdGrad(inp, used, { tol: 1e-10 });
      const diff = ga.v.map((x, i) => x - gf.v[i]);
      const gErr = norm(diff) / Math.max(norm(gf.v), 1e-30);
      const abs = Math.abs(fwd.value - ad.value);
      const vOk = abs <= 1e-4 && abs <= 1e-3 * ad.value;
      const gOk = gErr <= 0.01;
      tFwd.push(tF);
      tAdj.push(r.msAdj);
      ok &&= vOk && gOk;
      rows.push({
        seed,
        ch,
        ad: ad.value,
        cell: fwd.value,
        abs,
        rel: abs / ad.value,
        vOk,
        gradErrNorm: gErr,
        gOk,
        keys: ga.keys,
        gradAdj: ga.v,
        gradFd: gf.v,
        iters: fwd.iters,
        itersAdj: r.itersAdj,
        msFwd: tF,
        msAdj: r.msAdj,
        mesh: [fwd.nx, fwd.nz, fwd.nOrd],
      });
      lines.push(
        `${cls} seed ${seed} ch ${ch} AD ${ad.value.toFixed(6)} cell ${fwd.value.toFixed(6)} abs ${abs.toExponential(2)} rel ${((100 * abs) / ad.value).toFixed(4)}% gradErr ${(100 * gErr).toFixed(3)}% fwd ${tF.toFixed(0)} ms adj ${r.msAdj.toFixed(0)} ms it ${fwd.iters}/${r.itersAdj} ${vOk && gOk ? 'ok' : 'MISS'}`,
      );
    }
  const worstAbs = Math.max(...rows.map((r) => r.abs as number));
  const worstRel = Math.max(...rows.map((r) => r.rel as number));
  const worstG = Math.max(...rows.map((r) => r.gradErrNorm as number));
  const speedOk = Math.max(...tFwd) <= 500;
  const summary = {
    class: cls,
    verdict: ok && speedOk ? 'PASS' : 'FAIL',
    worstAbs,
    worstRelPct: 100 * worstRel,
    worstGradErrPct: 100 * worstG,
    msFwdMedian: median(tFwd),
    msFwdMax: Math.max(...tFwd),
    msAdjMedian: median(tAdj),
    msAdjMax: Math.max(...tAdj),
    speedOk,
  };
  lines.push(`G1 ${cls} ${JSON.stringify(summary)}`);
  return { summary, rows };
}

function g2(cls: string, lines: string[]): Record<string, unknown> {
  const { picks } = setupClasses();
  const row = picks.find((p) => p.id === cls);
  if (!row) throw new Error(`unknown class ${cls}`);
  const rows: Record<string, unknown>[] = [];
  let allOk = true;
  let miss = 0;
  const tCell: number[] = [];
  const tFwdOnly: number[] = [];
  for (const { seed, m } of draws())
    for (let ch = 0; ch < 3; ch++) {
      const base = buildKernelInput(m, row.recipe, row.geometry, ch, PHOTONS, 0)
        .input;
      const t0 = performance.now();
      const cell = cellSolve(
        base,
        MODE === 'g3b' ? { ...G3B, grad: true } : { grad: true },
      );
      tCell.push(performance.now() - t0);
      const tf0 = performance.now();
      cellSolve(base, MODE === 'g3b' ? G3B : {});
      tFwdOnly.push(performance.now() - tf0);
      const used = usedOf(cell.dMut as Float64Array, cell.dAlb as Float64Array);
      const gc = scaled(
        base,
        cell.dMut as Float64Array,
        cell.dAlb as Float64Array,
        cell.dRi as number,
        used,
      );
      // MC: 4 seeds, value and score-function gradients
      const vals: number[] = [];
      const vars: number[] = [];
      const gs: number[][] = [];
      for (const s of SEEDS) {
        const inp = buildKernelInput(
          m,
          row.recipe,
          row.geometry,
          ch,
          PHOTONS,
          s,
        ).input;
        const out = runKernel({
          ...inp,
          grad: { mut: true, alb: true, g: false, ri: true, rback: false },
        });
        vals.push(out.value);
        vars.push(out.variance ?? 0);
        gs.push(
          scaled(
            inp,
            out.dMut as Float64Array,
            out.dAlb as Float64Array,
            out.dRi as number,
            used,
          ).v,
        );
      }
      const mc = vals.reduce((a, b) => a + b, 0) / SEEDS.length;
      const sdMc = Math.sqrt(vars.reduce((a, b) => a + b, 0)) / SEEDS.length;
      const err = Math.abs(cell.value - mc);
      const errAdj = Math.max(0, err - 2 * sdMc);
      const allowed = Math.min(0.005 * mc, 0.5 * 0.004 * mc);
      const vOk = errAdj <= allowed;
      const nk = gc.v.length;
      const gMean = Array.from(
        { length: nk },
        (_, i) => gs.reduce((a, g) => a + g[i], 0) / SEEDS.length,
      );
      // sd of the mean of each component from the seed scatter
      const gSd = Array.from({ length: nk }, (_, i) =>
        Math.sqrt(
          gs.reduce((a, g) => a + (g[i] - gMean[i]) ** 2, 0) /
            (SEEDS.length - 1) /
            SEEDS.length,
        ),
      );
      const e = norm(gc.v.map((x, i) => x - gMean[i]));
      const sdg = norm(gSd);
      const gRef = norm(gMean);
      const eAdj = Math.max(0, e - 2 * sdg);
      const gOk = e <= 0.05 * gRef || e <= 2 * sdg;
      const factor = Math.max(
        errAdj / Math.max(allowed, 1e-30),
        eAdj / Math.max(0.05 * gRef, 1e-30),
      );
      miss = Math.max(miss, factor);
      allOk &&= vOk && gOk;
      rows.push({
        seed,
        ch,
        cell: cell.value,
        mc,
        sdMc,
        mcSeeds: vals,
        err,
        errAdj,
        allowed,
        relErrPct: (100 * (cell.value - mc)) / mc,
        zMc: (cell.value - mc) / sdMc,
        vOk,
        gradErr: e,
        gradRef: gRef,
        gradErrRelPct: (100 * e) / gRef,
        gradSd: sdg,
        gOk,
        factor,
        keys: gc.keys,
        gradCell: gc.v,
        gradMc: gMean,
        gradMcSd: gSd,
        msCell: tCell[tCell.length - 1],
        iters: cell.iters,
        itersAdj: cell.itersAdj,
      });
      lines.push(
        `${cls} seed ${seed} ch ${ch} cell ${cell.value.toFixed(6)} MC ${mc.toFixed(6)} +-${sdMc.toFixed(6)} err ${((100 * (cell.value - mc)) / mc).toFixed(3)}% (z ${((cell.value - mc) / sdMc).toFixed(1)}) value ${vOk ? 'ok' : 'MISS'} | grad err ${((100 * e) / gRef).toFixed(2)}% (sd ${((100 * sdg) / gRef).toFixed(2)}%) ${gOk ? 'ok' : 'MISS'} | factor ${factor.toFixed(2)} | cell ${tCell[tCell.length - 1].toFixed(0)} ms`,
      );
    }
  const summary = {
    class: cls,
    photons: PHOTONS,
    kernelCommit: process.env.KERNEL_COMMIT ?? null,
    verdict: allOk ? 'PASS' : miss > 2 ? 'FAIL (miss > 2x)' : 'FAIL',
    missFactorMax: miss,
    maxRelErrPct: Math.max(...rows.map((r) => Math.abs(r.relErrPct as number))),
    maxGradErrPct: Math.max(...rows.map((r) => r.gradErrRelPct as number)),
    msFwdMedian: median(tFwdOnly),
    msFwdMax: Math.max(...tFwdOnly),
    msCellMedian: median(tCell),
    msCellMax: Math.max(...tCell),
  };
  lines.push(`G2 ${cls} ${JSON.stringify(summary)}`);
  return { summary, rows };
}

/** Convergence tables on draw 81: buffer depth and mesh / angle refinements, against a fine reference and MC. */
function conv(cls: string, lines: string[]): Record<string, unknown> {
  const { picks } = setupClasses();
  const row = picks.find((p) => p.id === cls);
  if (!row) throw new Error(`unknown class ${cls}`);
  const m = draws()[0].m;
  const FINE: CellOptions = {
    n: 12,
    nPhi: 16,
    tauZ: 0.05,
    hz: 0.015,
    tau0: 0.05,
    hx: 0.05,
    rho: 1.15,
    coneNs: 4,
    conePh: 10,
    buffer: 0.6,
  };
  const variants: [string, CellOptions][] = [
    ['default', {}],
    ['buffer 0', { buffer: 0 }],
    ['buffer 0.15', { buffer: 0.15 }],
    ['buffer 0.3', { buffer: 0.3 }],
    ['buffer 0.6', { buffer: 0.6 }],
    ['buffer 1.2', { buffer: 1.2 }],
    ['n 6', { n: 6 }],
    ['n 12', { n: 12 }],
    ['n 16', { n: 16 }],
    ['nPhi 4', { nPhi: 4 }],
    ['nPhi 6', { nPhi: 6 }],
    ['nPhi 12', { nPhi: 12 }],
    ['nPhi 16', { nPhi: 16 }],
    ['phiP 1 nPhi 16', { phiP: 1, nPhi: 16 }],
    ['phiP 2 nPhi 16', { phiP: 2, nPhi: 16 }],
    ['tauZ 0.6', { tauZ: 0.6, hz: 0.14 }],
    ['tauZ 0.15', { tauZ: 0.15, hz: 0.035 }],
    ['tauZ 0.05', { tauZ: 0.05, hz: 0.015 }],
    ['tau0 0.2', { tau0: 0.2 }],
    ['tau0 0.05', { tau0: 0.05 }],
    ['hx 0.2', { hx: 0.2 }],
    ['hx 0.05', { hx: 0.05 }],
    ['rho 1.15', { rho: 1.15 }],
    ['cone 2x4', { coneNs: 2, conePh: 4 }],
    ['cone 4x10', { coneNs: 4, conePh: 10 }],
    ['fine', FINE],
  ];
  const table: Record<string, unknown>[] = [];
  for (let ch = 0; ch < 3; ch++) {
    const inp = buildKernelInput(m, row.recipe, row.geometry, ch, PHOTONS, 301)
      .input;
    const ref = cellSolve(inp, FINE).value;
    let mcLine = '';
    let mc = NaN;
    if (process.env.CONV_MC !== '0') {
      const o = runKernel(inp);
      mc = o.value;
      mcLine = `MC ${mc.toFixed(6)} +-${Math.sqrt(o.variance ?? 0).toFixed(6)}`;
    }
    lines.push(`${cls} ch ${ch} fine reference ${ref.toFixed(6)} ${mcLine}`);
    for (const [name, o] of variants) {
      const r = cellSolve(inp, o);
      const rec = {
        ch,
        name,
        value: r.value,
        dFinePct: (100 * (r.value - ref)) / ref,
        dMcPct: Number.isFinite(mc) ? (100 * (r.value - mc)) / mc : null,
        ms: r.msSetup + r.msFwd,
        mesh: [r.nx, r.nz, r.nOrd],
      };
      table.push(rec);
      lines.push(
        `${cls} ch ${ch} ${name.padEnd(16)} ${r.value.toFixed(6)} vs fine ${rec.dFinePct.toFixed(3)}%${rec.dMcPct === null ? '' : ` vs MC ${rec.dMcPct.toFixed(3)}%`} ${rec.ms.toFixed(0)} ms mesh ${r.nx}x${r.nz} ord ${r.nOrd}`,
      );
    }
  }
  return { table };
}

it(`cell gate ${MODE} ${CLASSES.join(',')}`, { timeout: 21_600_000 }, () => {
  mkdirSync(OUT, { recursive: true });
  for (const cls of CLASSES) {
    const lines: string[] = [];
    const res =
      MODE === 'g1'
        ? g1(cls, lines)
        : MODE === 'g2' || MODE === 'g3' || MODE === 'g3b'
          ? g2(cls, lines)
          : conv(cls, lines);
    const tag = `${MODE}_${cls.replace(/:/g, '_')}`;
    writeFileSync(`${OUT}/cell_gate_${tag}.json`, JSON.stringify(res, null, 1));
    writeFileSync(`${OUT}/cell_gate_${tag}.txt`, lines.join('\n') + '\n');
    console.log(lines.join('\n'));
  }
});
