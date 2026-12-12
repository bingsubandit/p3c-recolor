// Deterministic test-set generator for the one-step palette evaluation
// (project/research/onestep-palette-2026-12.md, "Evaluation protocol").
//
// Six mesh classes, each a weighted list of sRGB colours (the colour histogram of a surface):
//   1 reachable flats (candidate predictions plus noise-size perturbations), 2 out-of-gamut vivid blues/purples/greens, 3 neutrals and pastels (including colours
//   lighter than white and darker than black), 4 Lambert-shaded ramps, 5 anti-aliased edge blends,
//   6 noise textures with thousands of colours.
// A colour list stands for a mesh: the palette solvers only ever see the area-weighted colour histogram, so no
// triangles are generated in step 1 (the textured and painted paths, plan steps 5 and 6, use real meshes).
//
// Gamut membership never depends on a gamut model: class 1 is built from candidate predictions of the shipped
// table, class 2 colours are farther than REPEAT_NOISE_DE00 from every candidate (revision 1, see the design note).
// The generator therefore reads the shipped table (the manifest freezes its sha256).
//
// Seed sets are fixed constants. A is the dev set (pre-registered choices only); B is the locked test set,
// scored once. The sets depend on the shipped table only through class 1 and 2 (hash frozen in the manifest).
import { createHash } from 'node:crypto';
import {
  deltaE00,
  labToLin,
  linToLab,
  linearToSrgb,
  srgbToLinear,
  type Lab,
} from '../color';
import { candidateRecipes, isDefaultTable } from '../optimizer';

export type SeedSetName = 'A' | 'B';
export const SEED_SETS: Record<SeedSetName, readonly number[]> = {
  A: [1101, 1102, 1103, 1104, 1105, 1106, 1107, 1108],
  B: [2201, 2202, 2203, 2204, 2205, 2206, 2207, 2208],
};
/** Repeat-photo agreement (1.3 ΔE00, see optimizer.ts MIN_SUBLAYER_MM): the noise figure of the protocol. */
export const REPEAT_NOISE_DE00 = 1.3;
export const CLASS_NAMES = [
  '',
  'reachable flats',
  'out-of-gamut vivid',
  'neutrals and pastels',
  'Lambert ramps',
  'edge blends',
  'noise textures',
] as const;
export type ClassId = 1 | 2 | 3 | 4 | 5 | 6;
export const CLASS_IDS: readonly ClassId[] = [1, 2, 3, 4, 5, 6];

export interface WeightedColor {
  /** sRGB bytes as 0xRRGGBB */
  packed: number;
  /** integer area weight (>= 1) */
  w: number;
}
export interface TestCase {
  id: string;
  cls: ClassId;
  set: SeedSetName;
  seed: number;
  /** true when the list is in input order (ramps), false when sorted by colour */
  ordered: boolean;
  colors: WeightedColor[];
}

// ---- small deterministic helpers -------------------------------------------------------------------

/** mulberry32: integer arithmetic only, identical on every JS engine. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const caseSeed = (seed: number, cls: number): number =>
  Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(cls + 1, 0xc2b2ae35);

const pack = (r: number, g: number, b: number): number =>
  (r << 16) | (g << 8) | b;
const unpack = (p: number): [number, number, number] => [
  (p >> 16) & 255,
  (p >> 8) & 255,
  p & 255,
];
const SRGB_LIN = Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255));

export function packedToLin(p: number): [number, number, number] {
  const [r, g, b] = unpack(p);
  return [SRGB_LIN[r], SRGB_LIN[g], SRGB_LIN[b]];
}
export const packedToLab = (p: number): Lab => linToLab(packedToLin(p));
const linToPacked = (lin: ArrayLike<number>): number =>
  pack(
    Math.round(linearToSrgb(lin[0]) * 255),
    Math.round(linearToSrgb(lin[1]) * 255),
    Math.round(linearToSrgb(lin[2]) * 255),
  );

/** sRGB colour of a Lab value, or null when it falls outside the sRGB gamut. */
function labToPacked(lab: Lab): number | null {
  const lin = labToLin(lab);
  for (const c of lin) if (c < -1e-9 || c > 1 + 1e-9) return null;
  return linToPacked(lin);
}
const hueDeg = (lab: Lab): number => {
  const h = (Math.atan2(lab[2], lab[1]) * 180) / Math.PI;
  return h < 0 ? h + 360 : h;
};
const chroma = (lab: Lab): number => Math.hypot(lab[1], lab[2]);

class Acc {
  private m = new Map<number, number>();
  add(p: number, w: number): void {
    this.m.set(p, (this.m.get(p) ?? 0) + w);
  }
  sorted(): WeightedColor[] {
    return [...this.m.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([packed, w]) => ({ packed, w }));
  }
}

/** Random in-gamut colour with Lab lightness and chroma ranges (rejection on the sRGB gamut). */
function randomLabColor(
  r: () => number,
  l0: number,
  l1: number,
  c0: number,
  c1: number,
): number {
  for (;;) {
    const L = l0 + r() * (l1 - l0),
      C = c0 + r() * (c1 - c0),
      h = r() * 2 * Math.PI;
    const p = labToPacked([L, C * Math.cos(h), C * Math.sin(h)]);
    if (p !== null) return p;
  }
}
const intBetween = (r: () => number, lo: number, hi: number): number =>
  lo + Math.floor(r() * (hi - lo + 1));
const logWeight = (r: () => number): number =>
  500 + Math.floor(r() * r() * 20000);

// ---- the six classes ------------------------------------------------------------------------------

let candCache: Lab[] | null = null;
/** Candidate predictions (effLab90 of the feasible recipes) of the shipped table, in table order. */
export function shippedCandidateLabs(): Lab[] {
  if (!isDefaultTable())
    throw new Error('test sets are defined on the shipped table');
  return (candCache ??= candidateRecipes().map((c) => c.lab));
}
const reachOf = (lab: Lab, cands: readonly Lab[]): number => {
  let m = Infinity;
  for (const c of cands) {
    const d = deltaE00(lab, c);
    if (d < m) m = d;
  }
  return m;
};
const gauss = (r: () => number): number =>
  Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

/**
 * 3 to 12 colours, each a candidate prediction plus a random Lab offset; kept when the sRGB byte colour is within
 * REPEAT_NOISE_DE00 of the candidate (so every colour is reachable to within the photo noise by construction).
 */
function genFlats(r: () => number): WeightedColor[] {
  const cands = shippedCandidateLabs();
  const acc = new Acc();
  const k = intBetween(r, 3, 12);
  for (let i = 0; i < k; i++)
    for (;;) {
      const c = cands[Math.floor(r() * cands.length)];
      const mag = (REPEAT_NOISE_DE00 * Math.cbrt(r())) / Math.sqrt(3);
      const lab: Lab = [
        c[0] + mag * gauss(r),
        c[1] + mag * gauss(r),
        c[2] + mag * gauss(r),
      ];
      const p = labToPacked(lab);
      if (p !== null && deltaE00(packedToLab(p), c) <= REPEAT_NOISE_DE00) {
        acc.add(p, logWeight(r));
        break;
      }
    }
  return acc.sorted();
}

/** CIELAB hue ranges of the vivid families: blues, purples, greens. */
const VIVID_FAMILIES: readonly [number, number][] = [
  [250, 310],
  [310, 345],
  [125, 165],
];
function genVivid(r: () => number): WeightedColor[] {
  const acc = new Acc();
  const k = intBetween(r, 6, 10);
  for (let i = 0; i < k; i++) {
    const [h0, h1] = VIVID_FAMILIES[i % 3];
    for (;;) {
      const R = Math.floor(r() * 256),
        G = Math.floor(r() * 256),
        B = Math.floor(r() * 256);
      if (Math.max(R, G, B) < 190 || Math.min(R, G, B) > 70) continue;
      const lab = packedToLab(pack(R, G, B));
      const h = hueDeg(lab);
      if (
        chroma(lab) >= 55 &&
        h >= h0 &&
        h <= h1 &&
        reachOf(lab, shippedCandidateLabs()) > REPEAT_NOISE_DE00
      ) {
        acc.add(pack(R, G, B), logWeight(r));
        break;
      }
    }
  }
  return acc.sorted();
}

function genNeutralsPastels(r: () => number): WeightedColor[] {
  const acc = new Acc();
  acc.add(0x000000, logWeight(r)); // darker than any black filament
  acc.add(0xffffff, logWeight(r)); // lighter than any white filament
  const nGray = intBetween(r, 2, 6);
  for (let i = 0; i < nGray; i++) {
    const g = Math.floor(r() * 256);
    acc.add(pack(g, g, g), logWeight(r));
  }
  const nPastel = intBetween(r, 3, 6);
  for (let i = 0; i < nPastel; i++)
    acc.add(randomLabColor(r, 80, 96, 5, 25), logWeight(r));
  return acc.sorted();
}

const RAMP_STEPS = 48;
const RAMP_AMBIENT = 0.15;
const RAMP_MAX_ANGLE_DEG = 85;
function genRamp(r: () => number): WeightedColor[] {
  const base = packedToLin(randomLabColor(r, 45, 75, 20, 90));
  const out: WeightedColor[] = [];
  for (let k = 0; k < RAMP_STEPS; k++) {
    const th = ((k / (RAMP_STEPS - 1)) * RAMP_MAX_ANGLE_DEG * Math.PI) / 180;
    const shade = RAMP_AMBIENT + (1 - RAMP_AMBIENT) * Math.cos(th);
    out.push({
      packed: linToPacked([base[0] * shade, base[1] * shade, base[2] * shade]),
      w: Math.round(1000 * (0.05 + Math.sin(th))),
    });
  }
  return out;
}

function genEdgeBlends(r: () => number): WeightedColor[] {
  const acc = new Acc();
  const regions: number[] = [];
  const n = intBetween(r, 2, 4);
  for (let i = 0; i < n; i++) {
    const p = randomLabColor(r, 25, 90, 0, 70);
    regions.push(p);
    acc.add(p, 20000 + Math.floor(r() * 60000));
  }
  for (let i = 0; i + 1 < n; i++) {
    const a = packedToLin(regions[i]),
      b = packedToLin(regions[i + 1]);
    for (let k = 1; k <= 7; k++) {
      const t = k / 8;
      acc.add(
        linToPacked([0, 1, 2].map((c) => a[c] * (1 - t) + b[c] * t)),
        40 + Math.floor(r() * 120),
      );
    }
  }
  return acc.sorted();
}

const TEX_SIZE = 96;
const TEX_LATTICE = 8;
const TEX_NOISE_SIGMA = 5; // bytes
function genNoiseTexture(r: () => number): WeightedColor[] {
  const lattice = (): number[][] =>
    Array.from({ length: TEX_LATTICE + 1 }, () =>
      Array.from({ length: TEX_LATTICE + 1 }, () => r()),
    );
  const nA = lattice(),
    nB = lattice();
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const sample = (g: number[][], x: number, y: number): number => {
    const fx = (x / TEX_SIZE) * TEX_LATTICE,
      fy = (y / TEX_SIZE) * TEX_LATTICE;
    const ix = Math.min(TEX_LATTICE - 1, Math.floor(fx)),
      iy = Math.min(TEX_LATTICE - 1, Math.floor(fy));
    const tx = smooth(fx - ix),
      ty = smooth(fy - iy);
    const top = g[iy][ix] * (1 - tx) + g[iy][ix + 1] * tx;
    const bot = g[iy + 1][ix] * (1 - tx) + g[iy + 1][ix + 1] * tx;
    return top * (1 - ty) + bot * ty;
  };
  const cols = [0, 1, 2].map(() =>
    packedToLin(randomLabColor(r, 25, 90, 0, 70)),
  );
  const acc = new Acc();
  for (let y = 0; y < TEX_SIZE; y++)
    for (let x = 0; x < TEX_SIZE; x++) {
      const t1 = sample(nA, x, y),
        t2 = sample(nB, x, y);
      const lin = [0, 1, 2].map((c) => {
        const ab = cols[0][c] * (1 - t1) + cols[1][c] * t1;
        return ab * (1 - 0.5 * t2) + cols[2][c] * 0.5 * t2;
      });
      const s = lin.map(
        (v) => linearToSrgb(v) * 255 + TEX_NOISE_SIGMA * gauss(r),
      );
      const [R, G, B] = s.map((v) => Math.min(255, Math.max(0, Math.round(v))));
      acc.add(pack(R, G, B), 1);
    }
  return acc.sorted();
}

const GENERATORS: Record<ClassId, (r: () => number) => WeightedColor[]> = {
  1: genFlats,
  2: genVivid,
  3: genNeutralsPastels,
  4: genRamp,
  5: genEdgeBlends,
  6: genNoiseTexture,
};

export function generateCase(
  set: SeedSetName,
  seed: number,
  cls: ClassId,
): TestCase {
  const colors = GENERATORS[cls](rng(caseSeed(seed, cls)));
  return {
    id: `${set}-${seed}-c${cls}`,
    cls,
    set,
    seed,
    ordered: cls === 4,
    colors,
  };
}

/** All cases of one seed set: every seed gives one case per class. */
export function generateSet(set: SeedSetName): TestCase[] {
  return SEED_SETS[set].flatMap((seed) =>
    CLASS_IDS.map((c) => generateCase(set, seed, c)),
  );
}

// ---- manifest ---------------------------------------------------------------------------------------

export const caseHash = (c: TestCase): string =>
  createHash('sha256')
    .update(
      `${c.id}|${c.ordered}|${c.colors.map((x) => `${x.packed}:${x.w}`).join(',')}`,
    )
    .digest('hex');
export const setHash = (cases: readonly TestCase[]): string =>
  createHash('sha256').update(cases.map(caseHash).join('\n')).digest('hex');

export interface Manifest {
  generatorVersion: number;
  seedSets: Record<SeedSetName, readonly number[]>;
  hashes: Record<SeedSetName, string>;
  cases: Record<
    SeedSetName,
    { id: string; cls: ClassId; colors: number; hash: string }[]
  >;
}
/** Bump when the generator changes (which changes every hash). */
export const GENERATOR_VERSION = 2;
export function buildManifest(): Manifest {
  const sets = { A: generateSet('A'), B: generateSet('B') };
  const cases = (s: TestCase[]) =>
    s.map((c) => ({
      id: c.id,
      cls: c.cls,
      colors: c.colors.length,
      hash: caseHash(c),
    }));
  return {
    generatorVersion: GENERATOR_VERSION,
    seedSets: SEED_SETS,
    hashes: { A: setHash(sets.A), B: setHash(sets.B) },
    cases: { A: cases(sets.A), B: cases(sets.B) },
  };
}
