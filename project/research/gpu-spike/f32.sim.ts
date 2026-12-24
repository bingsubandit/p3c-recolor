import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { runKernel } from '../src/lib/lightmodel/v2/kernel';
import type { KernelInput } from '../src/lib/lightmodel/v2/types';
// @ts-expect-error generated JS
import { runKernel as runKernel32 } from './gen/kernel32.mjs';
import { cases, input } from './common';

const g = globalThis as any;
const fr = Math.fround;
/** Inputs rounded to f32, as a GPU uniform/storage buffer would hold them. */
function round32(inp: KernelInput): KernelInput {
  const walk = (x: any): any =>
    typeof x === 'number'
      ? fr(x)
      : Array.isArray(x)
        ? x.map(walk)
        : x && typeof x === 'object'
          ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)]))
          : x;
  const st = (s: any) =>
    s && { mat: s.mat, zend: Float64Array.from(s.zend, fr) };
  return {
    ...inp,
    geometry: walk(inp.geometry),
    stack: st(inp.stack),
    farStack: st(inp.farStack),
    materials: {
      mut: Float64Array.from(inp.materials.mut, fr),
      alb: Float64Array.from(inp.materials.alb, fr),
      g: Float64Array.from(inp.materials.g, fr),
    },
    ri: fr(inp.ri),
    ...(inp.rback !== undefined ? { rback: fr(inp.rback) } : {}),
    ...(inp.mumax !== undefined ? { mumax: fr(inp.mumax) } : {}),
  };
}
const MODES: Record<
  string,
  {
    run: (i: KernelInput) => any;
    acc?: string;
    eps?: number;
    ulp?: number;
    off?: boolean;
  }
> = {
  f64: { run: runKernel },
  'f64 rng24': { run: runKernel32, off: true, eps: 1e-9 },
  'f32 eps1e-9 accf64': { run: runKernel32, acc: 'f64', eps: 1e-9 },
  'f32 eps1e-5 accf64': { run: runKernel32, acc: 'f64', eps: 1e-5 },
  'f32 eps1e-5 accf64 ulp4': {
    run: runKernel32,
    acc: 'f64',
    eps: 1e-5,
    ulp: 4,
  },
  'f32 eps1e-5 accf32': { run: runKernel32, acc: 'f32', eps: 1e-5 },
};
function run(mode: string, inp: KernelInput) {
  const M = MODES[mode];
  g.__F32_ACC = M.acc;
  g.__F32_EPS = M.eps;
  g.__F32_ULP = M.ulp;
  g.__F32_OFF = M.off;
  const t = performance.now();
  const o = M.run(mode === 'f64' || M.off ? inp : round32(inp));
  return { ...o, ms: performance.now() - t };
}
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const sdv = (v: number[]) => {
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
};
const lines: string[] = [];
const log = (s: string) => {
  lines.push(s);
  writeFileSync(
    process.env.OUT ?? `${process.env.SIM_OUT ?? '.'}/f32.txt`,
    lines.join('\n') + '\n',
  );
};

it('value parity', () => {
  const seeds = 8,
    n = 25000;
  log(
    `# value parity: ${seeds} seeds x ${n} photons; z = (mean - ref) / sqrt(sd^2/seeds + se_ref^2); test passes |mean-ref| < 3 se + 0.4% ref`,
  );
  log(
    ['case', ...Object.keys(MODES).map((m) => `${m}: z | steps/ph`)].join(
      ' | ',
    ),
  );
  const zs: Record<string, number[]> = {};
  for (const c of cases) {
    const row = [c.name];
    for (const mode of Object.keys(MODES)) {
      const vals: number[] = [];
      let steps = 0;
      for (let s = 0; s < seeds; s++) {
        const o = run(mode, input(c, n, 7000 + s));
        vals.push(o.value);
        steps += o.steps;
      }
      const se = Math.sqrt(sdv(vals) ** 2 / seeds + c.ref.se ** 2);
      const z = (mean(vals) - c.ref.value) / se;
      const pass =
        Math.abs(mean(vals) - c.ref.value) < 3 * se + 0.004 * c.ref.value;
      (zs[mode] ??= []).push(z);
      row.push(
        `${z.toFixed(2)}${pass ? '' : ' FAIL'} | ${(steps / seeds / n).toFixed(1)}`,
      );
    }
    log(row.join(' | '));
  }
  for (const [m, v] of Object.entries(zs))
    log(
      `${m}: mean z ${mean(v).toFixed(2)}, rms z ${Math.sqrt(mean(v.map((x) => x * x))).toFixed(2)}, max |z| ${Math.max(...v.map(Math.abs)).toFixed(2)}`,
    );
});

it('paired f32 vs f64 at the same seeds (value and kernel variance)', () => {
  log(
    '\n# paired: same seed and the same 24-bit RNG stream, f64 arithmetic vs f32 (eps1e-5, accf64), 4000 photons x 16 seeds: mean diff, sd of diff, t, variance ratio, steps ratio, identical-value runs',
  );
  for (const c of cases) {
    const d: number[] = [];
    const vr: number[] = [];
    let sa = 0,
      sb = 0,
      same = 0;
    for (let s = 0; s < 16; s++) {
      const a = run('f64 rng24', input(c, 4000, 100 + s));
      const b = run('f32 eps1e-5 accf64', input(c, 4000, 100 + s));
      d.push(b.value - a.value);
      vr.push(b.variance / a.variance);
      sa += a.steps;
      sb += b.steps;
      if (Math.abs(b.value - a.value) < 1e-6 * a.value) same++;
    }
    const sd = sdv(d);
    log(
      `${c.name}: mean diff ${mean(d).toExponential(2)}, sd diff ${sd.toExponential(2)}, t ${sd > 0 ? (mean(d) / (sd / 4)).toFixed(2) : 'n/a'}, var ratio ${mean(vr).toFixed(4)}, steps ratio ${(sb / sa).toFixed(4)}, identical to 1e-6: ${same}/16`,
    );
  }
});

it('accumulation at 1M photons', () => {
  log(
    '\n# 1M photons in one run: naive f32 accumulators vs f64 accumulators (same f32 transport)',
  );
  for (const name of ['wall90_mirror', 'top_psi45_lambert']) {
    const c = cases.find((x) => x.name === name)!;
    const a = run('f32 eps1e-5 accf64', input(c, 1_000_000, 3));
    const b = run('f32 eps1e-5 accf32', input(c, 1_000_000, 3));
    log(
      `${name}: accf64 ${a.value.toFixed(6)} (se ${Math.sqrt(a.variance).toExponential(2)}), accf32 ${b.value.toFixed(6)}, rel diff ${(((b.value - a.value) / a.value) * 100).toFixed(3)} %`,
    );
  }
});

// gradients: the geometries and materials of kernel.test.ts
const GMATS = { mut: [22, 40, 9], alb: [0.96, 0.5, 0.85], g: [0.1, 0, 0.3] };
const TMATS = { mut: [10, 16, 6], alb: [0.97, 0.8, 0.93], g: [0.1, 0, 0.3] };
const GSTACK = { mat: [0, 2, 1], zend: [0.07, 0.14, 0.2] };
const FARW = { recipe: { comps: [0], ratios: [1] }, depth: 1.2 };
const gradGeos: Record<string, any> = {
  'translucent wall over mirror': {
    mode: 'face',
    theta: 90,
    psi: 0,
    depth: 0.3,
    layer: 0.2,
    backing: { kind: 'mirror' },
  },
  'wall over cavity with far wall': {
    mode: 'face',
    theta: 90,
    psi: 0,
    depth: 1.0,
    layer: 0.2,
    backing: {
      kind: 'cavity',
      gap: 3,
      farWall: FARW,
      then: { kind: 'mirror' },
    },
  },
  'roof 45 psi 20 over solid core': {
    mode: 'face',
    theta: 45,
    psi: 20,
    depth: 0.8,
    layer: 0.2,
    backing: {
      kind: 'solid',
      material: 1,
      thickness: 4,
      then: { kind: 'mirror' },
    },
  },
  'top tile over K|W base': {
    mode: 'top',
    theta: 0,
    psi: 5,
    depth: 0.6,
    layer: 0.2,
    backing: { kind: 'escape' },
    window: {
      x0: -3,
      x1: 3,
      xEdge: 0,
      left: {
        kind: 'solid',
        material: 1,
        thickness: 3,
        then: { kind: 'lambert', r: 0.9 },
      },
      right: {
        kind: 'solid',
        material: 0,
        thickness: 3,
        then: { kind: 'lambert', r: 0.9 },
      },
    },
  },
};
it('gradients f32 vs f64', () => {
  const seeds = 16,
    n = 12000;
  log(
    `\n# likelihood-ratio gradients, ${seeds} seeds x ${n} photons, all flags, lambertWeight on: (mean32 - mean64) / combined se, per output`,
  );
  const flags = {
    mut: true,
    alb: true,
    g: true,
    ri: true,
    rback: true,
    lambert: true,
  };
  const allZ: number[] = [];
  for (const [name, geometry] of Object.entries(gradGeos)) {
    const M = name.startsWith('translucent') ? TMATS : GMATS;
    const mk = (seed: number): KernelInput => ({
      geometry,
      stack: {
        mat: Int32Array.from(GSTACK.mat),
        zend: Float64Array.from(GSTACK.zend),
      },
      farStack: {
        mat: Int32Array.from(GSTACK.mat),
        zend: Float64Array.from(GSTACK.zend),
      },
      materials: {
        mut: Float64Array.from(M.mut),
        alb: Float64Array.from(M.alb),
        g: Float64Array.from(M.g),
      },
      ri: 0.5,
      rback: 0.9,
      photons: n,
      seed,
      mumax: 70,
      grad: flags,
      lambertWeight: true,
    });
    const flat = (o: any) => [
      o.value,
      ...o.dMut,
      ...o.dAlb,
      ...o.dG,
      o.dRi,
      o.dRback ?? 0,
      o.dLambert ?? 0,
    ];
    const labels = [
      'value',
      'dMut0',
      'dMut1',
      'dMut2',
      'dAlb0',
      'dAlb1',
      'dAlb2',
      'dG0',
      'dG1',
      'dG2',
      'dRi',
      'dRback',
      'dLambert',
    ];
    const A: number[][] = [],
      B: number[][] = [];
    for (let s = 0; s < seeds; s++) {
      A.push(flat(run('f64', mk(500 + s))));
      B.push(flat(run('f32 eps1e-5 accf64', mk(900 + s))));
    }
    const parts: string[] = [];
    labels.forEach((l, i) => {
      const a = A.map((r) => r[i]),
        b = B.map((r) => r[i]);
      const se = Math.sqrt((sdv(a) ** 2 + sdv(b) ** 2) / seeds);
      if (se === 0 && mean(a) === 0 && mean(b) === 0) return;
      const z = (mean(b) - mean(a)) / (se || 1e-30);
      allZ.push(z);
      parts.push(
        `${l} ${mean(a).toPrecision(3)}/${mean(b).toPrecision(3)} z ${z.toFixed(1)}`,
      );
    });
    log(`${name}: ${parts.join('; ')}`);
  }
  log(
    `gradient z over all outputs: n ${allZ.length}, rms ${Math.sqrt(mean(allZ.map((x) => x * x))).toFixed(2)}, max |z| ${Math.max(...allZ.map(Math.abs)).toFixed(2)}, |z|>3: ${allZ.filter((z) => Math.abs(z) > 3).length}`,
  );
});
