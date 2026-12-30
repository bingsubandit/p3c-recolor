// One-step palette solve (project/research/onestep-palette-2026-12.md, step 3): the model's colours go straight
// to the closest printable recipes. Gamut map Π = HPMINDE in CAM16-UCS hue planes on the convex hull of the
// predictions (frozen config project/research/onestep/step2-frozen-config.json, version 2), then a p-median
// over the feasible recipes (lazy greedy, FasterPAM swaps, distorted greedy when a per-component cost is set).
import {
  deltaE00,
  hexToLab,
  labToHex,
  labToXyz,
  xyzToLab,
  type Lab,
  type RGB,
} from '../color';
import { buildBoundary, makeGamutMap } from '../gamut';
import {
  candidateRecipes,
  recipeKey,
  recipeLab,
  seeCandidates,
  usesHandOnly,
} from '../optimizer';
import type { Recipe } from '../types';
import { rowMedoids } from './medoid';
import {
  assign,
  lazyGreedy,
  objective,
  solvePMedian,
  type PMedianInput,
} from './pmedian';
import { seeRow, type SeeWish, type SheetOf } from './seeMatch';

/** Cost of one component of a mixed recipe, in mean-ΔE00 units, at the "Simpler mixes" end of the slider.
 * The step 2 sweep (seed A) at N = 16: lambda 2 leaves about one distinct mix. */
export const LAMBDA_MAX = 2;
/** A target farther than this from its mapped colour counts as mapped (the 1.3 ΔE00 repeat-photo figure). */
export const MAPPED_DE00 = 1.3;
/** Distance-matrix budget n * m; above it colours are coarsened into Lab cells. */
export const MATRIX_BUDGET = 10_000_000;

export interface Client {
  lab: Lab;
  w: number;
  /** a transparent part: matched by colour and transparency (seeMatch.ts), its colour not moved into range */
  see?: SeeWish & { lin: RGB };
}

/** Distance of an opaque colour to a mix with colourless clear: never taken while another mix is open. */
export const BARRED = 1e6;

/**
 * How a target is moved into the printable range before the nearest recipe is chosen.
 * - 'baseline': the hue-keeping hull map alone (HPMINDE, CAM16-UCS); the neutral axis ends where the hull's
 *   axis interval ends, so a pure black lands at the lowest grey the predictions enclose.
 * - 'bpc': black-point compensation (ICC v4 media-relative with BPC, ISO 18619): a linear map in XYZ taking
 *   the source black to the darkest and the source white to the lightest predicted mix, then the hull map.
 * - 'lightness': the lightness range 0..100 is mapped linearly onto the darkest..lightest predicted L*
 *   (the lightness remap of CIE 156 SGCK, chroma and hue kept), then the hull map.
 * - 'none': no move; the nearest recipe to the original target (what "nearest to the original" reduces to).
 */
export type MappingMode = 'baseline' | 'bpc' | 'lightness' | 'none';
let mappingMode: MappingMode = 'baseline';
/** Internal option: choose the move into the printable range (the evaluation sim switches it). */
export function setMappingMode(m: MappingMode): void {
  mappingMode = m;
}
export const getMappingMode = (): MappingMode => mappingMode;

interface Gamut {
  cands: { recipe: Recipe; lab: Lab }[];
  /** the hull map alone */
  hull: (l: Lab) => Lab;
  /** the move of the active mapping mode (Π of a colour) */
  readonly map: (l: Lab) => Lab;
  /** the range's black and white points: the darkest and the lightest predicted mix */
  black: Lab;
  white: Lab;
  maps: Partial<Record<MappingMode, (l: Lab) => Lab>>;
  cache: Map<string, Lab>;
}
let gamut: { key: string; g: Gamut } | null = null;

/** The move of a mode: a range remap of the target followed by the hull map. */
function modeMap(g: Gamut, mode: MappingMode): (l: Lab) => Lab {
  if (mode === 'baseline') return g.hull;
  if (mode === 'none') return (l) => l;
  if (mode === 'lightness') {
    const k = g.black[0],
      w = g.white[0];
    return (l) => g.hull([k + (l[0] * (w - k)) / 100, l[1], l[2]]);
  }
  // bpc: XYZ' = XYZ_k + XYZ * (XYZ_w - XYZ_k) / XYZ_white(source), per channel
  const xk = labToXyz(g.black),
    xw = labToXyz(g.white),
    xs = labToXyz([100, 0, 0]);
  return (l) => {
    const x = labToXyz(l);
    return g.hull(
      xyzToLab(
        [0, 1, 2].map((i) => xk[i] + (x[i] * (xw[i] - xk[i])) / xs[i]) as [
          number,
          number,
          number,
        ],
      ),
    );
  };
}
let candidateSource: (() => ReturnType<typeof candidateRecipes>) | null = null;
/** Where the candidates come from: null is the optimizer's table, else the list a worker was sent. */
export function setCandidateSource(
  source: (() => ReturnType<typeof candidateRecipes>) | null,
): void {
  candidateSource = source;
}
/** The candidate recipes of the active table and the frozen gamut map built from their predictions. */
export function activeGamut(): Gamut {
  const cands = (candidateSource ?? candidateRecipes)();
  let s = 0;
  for (const c of cands) s += c.lab[0] * 1.3 + c.lab[1] * 1.7 + c.lab[2] * 2.3;
  const key = `${cands.length}:${s.toFixed(6)}`;
  if (gamut?.key === key) return gamut.g;
  // A set whose predictions do not enclose the gamut centre (no neutral in reach, a partly baked table) has no
  // usable hull map: the targets then go to the nearest recipe unmapped, as without a gamut map.
  let map: (l: Lab) => Lab;
  try {
    map = makeGamutMap(
      buildBoundary(
        cands.map((c) => c.lab),
        'cam16ucs',
        'hull',
      ),
      'hpminde',
    );
  } catch {
    map = (l) => l;
  }
  let black = cands[0].lab,
    white = cands[0].lab;
  for (const c of cands) {
    if (c.lab[0] < black[0]) black = c.lab;
    if (c.lab[0] > white[0]) white = c.lab;
  }
  const g: Gamut = {
    cands,
    hull: map,
    get map() {
      return (l: Lab) => mapLab(l);
    },
    black,
    white,
    maps: {},
    cache: new Map<string, Lab>(),
  };
  gamut = { key, g };
  return g;
}

/** Π of a Lab colour (cached per mode and Lab value); `mode` defaults to the one set by `setMappingMode`. */
export function mapLab(
  lab: Lab,
  mode: MappingMode = mappingMode,
  g: Gamut = activeGamut(),
): Lab {
  const k = `${mode}:${lab[0].toFixed(4)},${lab[1].toFixed(4)},${lab[2].toFixed(4)}`;
  let v = g.cache.get(k);
  if (!v) {
    const f = (g.maps[mode] ??= modeMap(g, mode));
    v = f(lab);
    g.cache.set(k, v);
  }
  return v;
}
/** ΔE00 from a hex target to its mapped colour: 0 for a printable colour. */
export const mappingDe = (
  hex: string,
  mode?: MappingMode,
  g?: Gamut,
): number => {
  const l = hexToLab(hex);
  return deltaE00(l, mapLab(l, mode, g));
};

export interface OneStepOptions {
  /** most free mixed recipes to open (null = as many as there are clients) */
  N: number | null;
  /** per-component cost in mean-ΔE00 units (0 = closest colour) */
  lambda: number;
  /** recipes that are already open (locked, custom and kept rows): clients may use them at no cost */
  pinned?: readonly Recipe[];
  /** pure filaments are free open facilities (default); false = N counts every palette entry */
  pureFree?: boolean;
  /** the move into the printable range (default: the mode set by `setMappingMode`) */
  mode?: MappingMode;
  /** the colours of transparent parts; required when a client has `see` */
  sheet?: SheetOf;
}

export interface OneStepResult {
  /** recipe of each client */
  recipes: Recipe[];
  /** facility index of each client in `facilities` */
  assign: Int32Array;
  facilities: { recipe: Recipe; lab: Lab }[];
  /** Π(t) of each client and ΔE00(t, Π(t)) */
  mapped: Lab[];
  mapDe: number[];
  /** mean ΔE00(Π(t), print) with k free recipes opened (greedy, nested), k = 0..curve.length - 1 */
  curve: number[];
  /** mean ΔE00(Π(t), print) of the solution */
  cost: number;
  /** distinct free mixed recipes opened */
  free: number;
}

/** Solve for the closest printable recipes of weighted target colours. */
export interface Problem {
  inp: PMedianInput;
  facilities: { recipe: Recipe; lab: Lab }[];
  mapped: Lab[];
  mapDe: number[];
  w: Float64Array;
}

/** Distance matrix and facilities of a solve (the expensive part, shared by every palette size). */
export function buildProblem(
  clients: readonly Client[],
  opts: OneStepOptions,
): Problem {
  const g = activeGamut();
  const facilities = g.cands.slice();
  const index = new Map(facilities.map((c, j) => [recipeKey(c.recipe), j]));
  if (clients.some((c) => c.see))
    for (const c of seeCandidates()) {
      const k = recipeKey(c.recipe);
      if (index.has(k)) continue;
      index.set(k, facilities.length);
      facilities.push(c);
    }
  const open = new Set<number>();
  if (opts.pureFree !== false)
    facilities.forEach((c, j) => {
      if (c.recipe.slots.length === 1) open.add(j);
    });
  for (const r of opts.pinned ?? []) {
    const k = recipeKey(r);
    let j = index.get(k);
    if (j === undefined) {
      j = facilities.length;
      facilities.push({ recipe: r, lab: recipeLab(r) });
      index.set(k, j);
    }
    open.add(j);
  }
  const n = clients.length,
    m = facilities.length;
  const mapped = clients.map((c) => (c.see ? c.lab : mapLab(c.lab, opts.mode)));
  const mapDe = clients.map((c, i) => deltaE00(c.lab, mapped[i]));
  const total = clients.reduce((s, c) => s + c.w, 0) || 1;
  const w = Float64Array.from(clients, (c) => c.w / total);
  const d = new Float32Array(n * m);
  for (let j = 0; j < m; j++) {
    const barred = usesHandOnly(facilities[j].recipe);
    for (let i = 0; i < n; i++)
      d[j * n + i] = barred ? BARRED : deltaE00(mapped[i], facilities[j].lab);
  }
  clients.forEach((c, i) => {
    if (!c.see) return;
    const { percent, mm, chord, lin } = c.see;
    const row = seeRow(
      c.lab,
      lin,
      percent,
      facilities.map((f) => opts.sheet!(f.recipe, mm, chord)),
    );
    for (let j = 0; j < m; j++) d[j * n + i] = row.d[j];
  });
  const lambda = opts.lambda;
  const inp: PMedianInput = {
    n,
    m,
    d,
    w,
    open: [...open],
    cost:
      lambda > 0
        ? Float64Array.from(facilities, (c) =>
            c.recipe.slots.length > 1 ? lambda * c.recipe.slots.length : 0,
          )
        : undefined,
  };
  return { inp, facilities, mapped, mapDe, w };
}

/** Solve for up to N free recipes on a built problem (greedy, swaps); the facility of each client. */
export function solveSize(
  p: Problem,
  N: number,
): { free: number[]; assign: Int32Array } {
  const n = p.inp.n;
  const free =
    n > 0 ? solvePMedian(p.inp, Math.max(0, Math.min(N, n))).free : [];
  return { free, assign: n > 0 ? assign(p.inp, free) : new Int32Array(0) };
}

export function oneStepSolve(
  clients: readonly Client[],
  opts: OneStepOptions,
): OneStepResult {
  const pr = buildProblem(clients, opts);
  const { inp, facilities, mapped, mapDe, w } = pr;
  const { n, d } = inp;
  const N = Math.max(0, Math.min(opts.N ?? n, n));
  const sol = n > 0 ? solvePMedian(inp, N) : { free: [] as number[] };
  const a = n > 0 ? assign(inp, sol.free) : new Int32Array(0);
  const g0 = n > 0 ? lazyGreedy({ ...inp, cost: undefined }, n) : null;
  const curve = [n > 0 ? objective({ ...inp, cost: undefined }, []) : 0];
  g0?.costs.forEach((c) => curve.push(c));
  let cost = 0;
  for (let i = 0; i < n; i++) cost += w[i] * d[a[i] * n + i];
  return {
    recipes: Array.from(a, (j) => facilities[j].recipe),
    assign: a,
    facilities,
    mapped,
    mapDe,
    curve,
    cost,
    free: sol.free.length,
  };
}

/**
 * Coarsen weighted colours into Lab cells until n * m fits the matrix budget. Cell size doubles from 1 ΔE;
 * a cell is represented by its weighted mean. Returns the coarsened colours and the area-weighted mean ΔE00
 * of the coarsening.
 */
export function coarsen(
  clients: readonly Client[],
  m: number,
  budget = MATRIX_BUDGET,
): { clients: Client[]; of: Int32Array; meanDe: number } {
  const limit = Math.max(1, Math.floor(budget / m));
  let size = 0;
  for (;;) {
    const cells = new Map<string, number[]>();
    const keyOf = (l: Lab) =>
      size === 0
        ? `${l[0]},${l[1]},${l[2]}`
        : `${Math.floor(l[0] / size)},${Math.floor(l[1] / size)},${Math.floor(l[2] / size)}`;
    clients.forEach((c, i) => {
      const k = keyOf(c.lab);
      const a = cells.get(k);
      if (a) a.push(i);
      else cells.set(k, [i]);
    });
    if (cells.size <= limit) {
      const of = new Int32Array(clients.length);
      const out: Client[] = [];
      let err = 0,
        wt = 0;
      for (const idx of cells.values()) {
        const W = idx.reduce((s, i) => s + clients[i].w, 0);
        const lab: Lab = [0, 0, 0];
        for (const i of idx)
          for (let k = 0; k < 3; k++)
            lab[k] += (clients[i].lab[k] * clients[i].w) / W;
        for (const i of idx) {
          of[i] = out.length;
          err += clients[i].w * deltaE00(clients[i].lab, lab);
          wt += clients[i].w;
        }
        out.push({ lab, w: W });
      }
      return { clients: out, of, meanDe: wt > 0 ? err / wt : 0 };
    }
    size = size === 0 ? 1 : size * 2;
  }
}

export { rowMedoids, labToHex };
