// Cases and comparison for the kernel parity test (v2/parity.test.ts). A case is a complete KernelInput; the test runs
// it through a kernel and compares every output field with a recorded one (or with a second kernel).
//
// Three groups: `class` (the geometry classes of geometryClasses.ts, inputs frozen in the fixture), `opt` (every
// opt-in feature switched on over those classes) and `fuzz` (random inputs over the whole KernelInput space). `opt`
// and `fuzz` are rebuilt from code. The generators use only + - * /, so the inputs are the same on every machine.
import type {
  Backing,
  KernelGradFlags,
  KernelInput,
  KernelOutput,
  TailOp,
  ZCore,
} from '../../src/lib/lightmodel/v2/types';

export interface Case {
  id: string;
  input: KernelInput;
}

// ---- encoding of inputs and outputs in the fixture ------------------------------------------------------------

const b64 = (a: Float64Array | Int32Array): string =>
  Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const unb64 = (s: string): ArrayBuffer =>
  new Uint8Array(Buffer.from(s, 'base64')).buffer;

/** JSON with typed arrays as base64 and `undefined` kept as a present key (`tail: {a, b: undefined}` differs from {a}). */
export function encodeInput(i: KernelInput): unknown {
  const enc = (v: unknown): unknown => {
    if (v instanceof Float64Array) return { f64: b64(v) };
    if (v instanceof Int32Array) return { i32: b64(v) };
    if (v === undefined) return { undef: 1 };
    if (!v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(enc);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)]));
  };
  return enc(i);
}

export function decodeInput(j: unknown): KernelInput {
  const dec = (v: unknown): unknown => {
    if (!v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(dec);
    const o = v as Record<string, unknown>;
    if (typeof o.f64 === 'string') return new Float64Array(unb64(o.f64));
    if (typeof o.i32 === 'string') return new Int32Array(unb64(o.i32));
    if (o.undef === 1) return undefined;
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, dec(x)]));
  };
  return dec(j) as KernelInput;
}

/** One line per output: `key=number[,number...]` in a fixed key order. Doubles round-trip exactly. */
const KEYS = [
  'value',
  'variance',
  'steps',
  'ess',
  'dMut',
  'dAlb',
  'dG',
  'dRi',
  'dRback',
  'dLambert',
  'dRLayer',
  'dRLoop',
] as const;
const num = (x: number): string => (Object.is(x, -0) ? '-0' : String(x));

export function encodeOutput(o: KernelOutput): string {
  const extra = Object.keys(o).filter((k) => !KEYS.includes(k as 'value'));
  if (extra.length) throw new Error(`unknown output fields ${extra.join()}`);
  return KEYS.filter((k) => o[k] !== undefined)
    .map((k) => {
      const v = o[k]!;
      return `${k}=${typeof v === 'number' ? num(v) : Array.from(v, num).join(',')}`;
    })
    .join(' ');
}

export interface Tolerance {
  /** relative tolerance of every floating-point output; 0 demands identical bits */
  rtol: number;
  /** absolute floor, for entries that are a cancellation to about zero */
  atol: number;
}
/** Same engine and same math functions. */
export const EXACT: Tolerance = { rtol: 0, atol: 0 };
/** Different math libraries or CPUs: sin, cos and log differ by one unit in the last place on 1-3 % of inputs. */
export const CROSS_PLATFORM: Tolerance = { rtol: 1e-9, atol: 1e-12 };

/** Differences between two encoded outputs (empty: they match). `steps` must always be identical. */
export function diffOutputs(
  want: string,
  got: string,
  tol: Tolerance,
): string[] {
  if (want === got) return [];
  const parse = (s: string) =>
    new Map(
      s.split(' ').map((f) => {
        const [k, v] = f.split('=');
        return [k, v.split(',').map(Number)] as const;
      }),
    );
  const a = parse(want);
  const b = parse(got);
  const keys = [...a.keys()].join();
  if (keys !== [...b.keys()].join())
    return [`fields ${keys} != ${[...b.keys()].join()}`];
  const out: string[] = [];
  for (const [k, va] of a) {
    const vb = b.get(k)!;
    if (va.length !== vb.length) {
      out.push(`${k}: length ${va.length} != ${vb.length}`);
      continue;
    }
    va.forEach((x, q) => {
      const y = vb[q];
      if (Object.is(x, y)) return;
      const exact = k === 'steps' || (tol.rtol === 0 && tol.atol === 0);
      const near =
        Math.abs(x - y) <=
        tol.atol + tol.rtol * Math.max(Math.abs(x), Math.abs(y));
      if (exact || !near) out.push(`${k}[${q}]: ${x} != ${y}`);
    });
  }
  return out;
}

// ---- opt-in features over the class inputs ----------------------------------------------------------------------

export const ALL_GRADS: KernelGradFlags = {
  mut: true,
  alb: true,
  g: true,
  ri: true,
  rback: true,
  lambert: true,
  rLayer: true,
  rLoop: true,
};

/** Variants of one class input: each opt-in alone, so a failure names the feature. */
export function optCases(classes: Case[]): Case[] {
  const out: Case[] = [];
  for (const { id, input } of classes) {
    const i: KernelInput = { ...input, photons: 600 };
    const add = (name: string, patch: Partial<KernelInput>) =>
      out.push({ id: `${name} ${id}`, input: { ...i, ...patch } });
    const anchor = {
      mut: i.materials.mut.map((v) => Math.max(v * 1.05, 1e-3)),
      ri: i.ri * 0.97,
    };
    const planes = { rLayer: 0.05, rLoop: 0.1 };
    add('no-grad', { grad: undefined });
    add('all-grad', { grad: ALL_GRADS });
    add('no-baseline', { baseline: false });
    add('lambert-roulette', { lambertWeight: false });
    add('default-majorant', { mumax: undefined });
    add('planes', { interfaces: planes, grad: ALL_GRADS });
    add('layer-planes', {
      interfaces: { rLayer: 0.2, loopWidth: 0.5 },
      grad: ALL_GRADS,
    });
    add('loop-planes', { interfaces: { rLoop: 0.2 }, grad: ALL_GRADS });
    add('anchor', {
      anchor: { ...anchor, rLayer: 0, rLoop: 0 },
      grad: ALL_GRADS,
    });
    add('anchor-planes', {
      interfaces: planes,
      anchor: { ...anchor, rLayer: 0.07, rLoop: 0.12 },
      grad: ALL_GRADS,
    });
    add('anchor-planes-at-zero', {
      anchor: { ...anchor, rLayer: 0.07, rLoop: 0.12 },
      grad: ALL_GRADS,
    });
    add('mirror', {
      geometry: { ...i.geometry, backing: { kind: 'mirror' } },
      rback: 0.9,
      grad: ALL_GRADS,
    });
    add('transmit', { geometry: { ...i.geometry, mode: 'transmit' } });
    add('anisotropic-tilted', {
      geometry: { ...i.geometry, psi: -25 },
      materials: { ...i.materials, g: i.materials.g.map(() => 0.4) },
      grad: ALL_GRADS,
    });
  }
  return out;
}

// ---- random inputs --------------------------------------------------------------------------------------------

/** mulberry32 */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A made-up reflection operator: zero and negative entries reach the kernel's clamps. */
function fuzzTail(r: () => number): TailOp {
  const n = [2, 3, 4, 8, 16][(r() * 5) | 0];
  const raw = Array.from({ length: n }, () => 0.2 + r());
  const sum = raw.reduce((a, x) => a + x, 0);
  const w = Float64Array.from(raw, (x) => x / sum);
  const edge = new Float64Array(n + 1);
  const cq = new Float64Array(n);
  const mu = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    edge[i] = acc;
    mu[i] = acc + w[i] / 2;
    acc += w[i];
    cq[i] = acc;
  }
  edge[n] = 1;
  const kind = r();
  const R = Float64Array.from({ length: n * n }, () =>
    kind < 0.08 ? 0 : kind < 0.2 ? r() - 0.5 : (r() * 1.5) / n,
  );
  return { n, mu, w, edge, cq, R };
}

export function fuzzCase(seed: number, photons = 300): Case {
  const r = mulberry(seed);
  const chance = (p: number) => r() < p;
  const pick = <T>(a: readonly T[]): T => a[(r() * a.length) | 0];
  const range = (lo: number, hi: number) => lo + (hi - lo) * r();

  const mode = pick([
    'face',
    'face',
    'face',
    'top',
    'top',
    'transmit',
  ] as const);
  const theta =
    mode === 'top' && chance(0.7)
      ? 0
      : pick([90, 90, 90, 89.9999, 75, 45, 45, 20, 8, 0, range(3, 89)]);
  const layer = pick([0.08, 0.12, 0.2, 0.28]);
  const depth = pick([0.1, 0.2, 0.42, 0.84, 1.26]);
  const nm = 2 + ((r() * 6) | 0);
  const materials = {
    mut: Float64Array.from({ length: nm }, () => {
      const u = r();
      return 0.3 + u * u * u * (chance(0.15) ? 120 : 30);
    }),
    alb: Float64Array.from({ length: nm }, () =>
      chance(0.04) ? 0 : chance(0.3) ? range(0.95, 0.999) : range(0.05, 0.95),
    ),
    g: Float64Array.from({ length: nm }, () =>
      chance(0.6) ? 0 : chance(0.1) ? 5e-4 : range(-0.8, 0.8),
    ),
  };
  const mat = () => (r() * nm) | 0;
  const stack = () => {
    const n = 1 + ((r() * 4) | 0);
    // sometimes the stack ends below the layer height: the top sub-layer then covers the rest
    const top = chance(0.1) ? layer * 0.7 : layer;
    return {
      mat: Int32Array.from({ length: n }, mat),
      zend: Float64Array.from({ length: n }, (_, k) => (top * (k + 1)) / n),
    };
  };
  const recipe = { comps: [0], ratios: [1] };
  const end = (): Backing => {
    const u = r();
    if (u < 0.25)
      return chance(0.5)
        ? { kind: 'mirror' }
        : { kind: 'mirror', r: pick([0, 0.5, 1]) };
    if (u < 0.6) return { kind: 'escape' };
    return { kind: 'lambert', r: pick([0, 0.3, 0.9, 1]) };
  };
  const chain = (links: number): Backing => {
    if (links <= 0) return end();
    const then = chain(links - 1);
    const u = r();
    if (u < 0.45)
      return {
        kind: 'solid',
        material: mat(),
        thickness: pick([0.02, 0.4, 1.2, 7.6]),
        then,
      };
    if (u < 0.8)
      return {
        kind: 'cavity',
        gap: pick([0.05, 0.5, 3]),
        farWall: { recipe, depth: pick([0.1, 0.42, 0.84]) },
        then,
      };
    return {
      kind: 'infill',
      density: pick([0.05, 0.3, 1]),
      recipe,
      thickness: pick([0.3, 2]),
      then,
    };
  };
  const backing = (): Backing => chain(pick([0, 1, 1, 2, 2, 3]));

  let back: Backing | ZCore = backing();
  if (chance(0.15))
    back = {
      zSplit: range(0.2, 3),
      below: backing(),
      above: backing(),
    };
  const w = r();
  const window =
    w < 0.15
      ? {
          x0: range(-4, 0),
          x1: range(0, 4),
          xEdge: range(-1, 1),
          left: backing(),
          right: backing(),
        }
      : w < 0.25
        ? { z0: range(0, 1), z1: range(1, 3) }
        : undefined;

  const planes = chance(0.35);
  const rPlane = () => (chance(0.3) ? 0 : chance(0.1) ? 0.7 : range(0.01, 0.2));
  const interfaces = planes
    ? {
        rLayer: rPlane(),
        rLoop: rPlane(),
        ...(chance(0.3) ? { loopWidth: pick([0.2, 0.5]) } : {}),
      }
    : undefined;
  const ri = chance(0.08) ? 0 : chance(0.08) ? 0.95 : range(0.3, 0.8);
  const anchored = chance(0.25);
  const anchor = anchored
    ? {
        mut: materials.mut.map((v) => v * range(0.8, 1.2)),
        ri: range(0.3, 0.8),
        rLayer: planes || chance(0.2) ? range(0.01, 0.2) : 0,
        rLoop: planes || chance(0.2) ? range(0.01, 0.2) : 0,
      }
    : undefined;
  // the majorant must cover every true and anchored mu_t
  let top = 0;
  for (const v of materials.mut) top = Math.max(top, v);
  for (const v of anchor?.mut ?? []) top = Math.max(top, v);
  const mumax = !anchored && chance(0.2) ? undefined : Math.max(20, 1.3 * top);

  const flag = () => chance(0.6);
  const grad: KernelGradFlags | undefined = chance(0.2)
    ? undefined
    : chance(0.4)
      ? ALL_GRADS
      : {
          mut: flag(),
          alb: flag(),
          g: flag(),
          ri: flag(),
          rback: flag(),
          lambert: flag(),
          rLayer: flag(),
          rLoop: flag(),
        };

  let tail: KernelInput['tail'];
  if (chance(0.3)) {
    const u = r();
    tail =
      u < 0.4
        ? { a: fuzzTail(r) }
        : u < 0.8
          ? { a: fuzzTail(r), b: fuzzTail(r) }
          : u < 0.9
            ? { a: fuzzTail(r), b: undefined }
            : { a: undefined, b: fuzzTail(r) };
  }

  return {
    id: `fuzz ${seed}`,
    input: {
      geometry: {
        mode,
        theta,
        psi: chance(0.1) ? pick([-75, 75]) : range(-35, 35),
        depth,
        layer,
        backing: back,
        ...(window ? { window } : {}),
      },
      stack: stack(),
      ...(chance(0.3) ? { farStack: stack() } : {}),
      materials,
      ri,
      photons,
      seed: (r() * 1e9) | 0,
      mumax,
      ...(grad ? { grad } : {}),
      ...(chance(0.4) ? { rback: range(0.5, 1) } : {}),
      ...(chance(0.5) ? { lambertWeight: true } : {}),
      ...(chance(0.15) ? { baseline: false } : {}),
      ...(interfaces ? { interfaces } : {}),
      ...(anchor ? { anchor } : {}),
      ...(tail ? { tail } : {}),
    },
  };
}

/** Hand-made inputs for limits the random ones do not reach. */
export function edgeCases(): Case[] {
  const base: KernelInput = {
    geometry: {
      mode: 'face',
      theta: 90,
      psi: 0,
      depth: 0.42,
      layer: 0.2,
      backing: { kind: 'mirror', r: 1 },
    },
    stack: { mat: Int32Array.of(0), zend: Float64Array.of(0.2) },
    materials: {
      mut: Float64Array.of(10),
      alb: Float64Array.of(1),
      g: Float64Array.of(0),
    },
    ri: 1,
    photons: 2,
    seed: 4,
    grad: ALL_GRADS,
  };
  const dark: KernelInput = { ...base, ri: 0.6, photons: 400 };
  return [
    // trapped for ever: the step limit ends the photon
    { id: 'edge step-limit', input: base },
    { id: 'edge no-photons', input: { ...base, photons: 0 } },
    {
      id: 'edge no-photons-anchored',
      input: {
        ...base,
        photons: 0,
        anchor: { mut: Float64Array.of(10), ri: 0.5, rLayer: 0, rLoop: 0 },
      },
    },
    ...[0.999999999, -0.999999999].map((g) => ({
      id: `edge anisotropy ${g}`,
      input: {
        ...dark,
        materials: { ...base.materials, g: Float64Array.of(g) },
      },
    })),
    {
      id: 'edge grazing-camera',
      input: {
        ...dark,
        geometry: { ...base.geometry, psi: 89 },
      },
    },
    {
      id: 'edge grazing-camera-top',
      input: {
        ...dark,
        geometry: { ...base.geometry, mode: 'top', theta: 0, psi: 89 },
      },
    },
  ];
}

export const FUZZ_CASES = 1200;

export function fuzzCases(): Case[] {
  return Array.from({ length: FUZZ_CASES }, (_, i) => fuzzCase(i + 1));
}
