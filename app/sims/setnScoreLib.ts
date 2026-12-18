// Scoring core of the set N stage 3B pre-registration (project/research/s3b-setN-prereg-2026-12-18.md section 4,
// Amendment 7). Pure functions, no photo: the per-cell readings come in as raw window values and the cell's assigned K
// and W pin values, and a cell with a missing or failed pin is FAILED (never given a substitute reference).
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import {
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
} from '../src/lib/calibration/measure';

export interface Triple {
  Rx: number[];
  RK: number[];
  RW: number[];
}
export interface PredCell {
  id: string;
  unit: number;
  piece: number;
  feature: 'top' | 'roofF' | 'roofT';
  scorable: boolean;
  arms: Record<string, Triple>;
}
/** A cell's measurement: its window value and the values of its assigned same-geometry K and W pins in the same photo. */
export interface CellReading {
  id: string;
  /**
   * one entry per accepted photo of the cell's view and piece in which the cell's window passed G3 to G5; a photo whose
   * window failed G3 (per cell, Amendment 8) is not listed for that cell only, and is listed for its other cells
   */
  photos: { raw: RGB; rawK: RGB; rawW: RGB }[];
}

/** q per channel from the cell's own assigned pins (the pin-pair value of the app); undefined when the pair is degenerate. */
export function pairQ(raw: RGB, rawK: RGB, rawW: RGB): RGB | undefined {
  const q = [0, 1, 2].map((c) => (raw[c] - rawK[c]) / (rawW[c] - rawK[c]));
  return q.every(Number.isFinite) && [0, 1, 2].every((c) => rawW[c] > rawK[c])
    ? (q as RGB)
    : undefined;
}

const median = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Median over the accepted photos of q per channel (one photo: its q). Undefined when no photo gives a valid pair. */
export function cellQ(r: CellReading | undefined): RGB | undefined {
  const qs = (r?.photos ?? []).map((p) => pairQ(p.raw, p.rawK, p.rawW));
  if (!r || !r.photos.length || qs.some((q) => !q)) return undefined; // one broken pair fails the cell
  return [0, 1, 2].map((c) => median(qs.map((q) => q![c]))) as RGB;
}

const FLOOR = 1e-4;
/** dE00 (D65, Lab from linear sRGB, channels floored at 1e-4). */
export const de00 = (a: ArrayLike<number>, b: ArrayLike<number>): number =>
  deltaE00(
    linToLab([0, 1, 2].map((c) => Math.max(FLOOR, a[c])) as RGB),
    linToLab([0, 1, 2].map((c) => Math.max(FLOOR, b[c])) as RGB),
  );

/** The arm's value of the cell on its own footing, or on the project's fixed footing. */
export function onFooting(t: Triple, q: RGB, footing: 'own' | 'fixed'): RGB {
  const K = footing === 'own' ? t.RK : DEFAULT_BLACK_BASE;
  const W = footing === 'own' ? t.RW : DEFAULT_WHITE_BASE;
  return [0, 1, 2].map((c) => K[c] + q[c] * (W[c] - K[c])) as RGB;
}

/** Hodges-Lehmann estimate: the median of the Walsh averages (d_i + d_j) / 2, i <= j. */
export function hodgesLehmann(d: number[]): number {
  const w: number[] = [];
  for (let i = 0; i < d.length; i++)
    for (let j = i; j < d.length; j++) w.push((d[i] + d[j]) / 2);
  return median(w);
}

/**
 * One-sided exact Wilcoxon signed-rank p value for "the differences are positive": zero differences dropped, tied |d|
 * get mid-ranks, p = the exact share of the 2^n sign assignments whose positive rank sum is at least the observed one
 * (counted by dynamic programming over the doubled mid-ranks). 1 when nothing is left.
 */
export function wilcoxonOneSided(d: number[]): number {
  const v = d.filter((x) => x !== 0);
  const n = v.length;
  if (!n) return 1;
  const order = v
    .map((x, i) => [Math.abs(x), i] as const)
    .sort((a, b) => a[0] - b[0]);
  const rank = new Array<number>(n);
  for (let i = 0; i < n;) {
    let j = i;
    while (
      j + 1 < n &&
      Math.abs(order[j + 1][0] - order[i][0]) <=
        1e-12 * Math.max(1, order[i][0])
    )
      j++;
    for (let k = i; k <= j; k++) rank[order[k][1]] = (i + j) / 2 + 1; // mid-rank
    i = j + 1;
  }
  const r2 = rank.map((r) => Math.round(2 * r));
  const total = r2.reduce((a, b) => a + b, 0);
  const obs = v.reduce((s, x, i) => (x > 0 ? s + r2[i] : s), 0);
  const counts = new Float64Array(total + 1);
  counts[0] = 1;
  for (const r of r2)
    for (let s = total; s >= r; s--) counts[s] += counts[s - r];
  let ge = 0;
  for (let s = obs; s <= total; s++) ge += counts[s];
  return ge / 2 ** n;
}

/** Holm-Bonferroni over two p values at alpha: the smaller against alpha / 2 and, if it passes, the other against alpha. */
export function holm2(p: [number, number], alpha = 0.05): [boolean, boolean] {
  const [a, b] = p[0] <= p[1] ? [0, 1] : [1, 0];
  const out: [boolean, boolean] = [false, false];
  if (p[a] <= alpha / 2) {
    out[a] = true;
    if (p[b] <= alpha) out[b] = true;
  }
  return out;
}

/** Readability thresholds scaled from the registered 100 of 128. */
export const MIN_TOPS = 7; // ceil(100 / 128 * 8)
export const MIN_ROOF_UNITS = 13; // 100 / 128 scaled to 16 units, rounded up

export interface CellScore {
  id: string;
  /** undefined: the cell FAILED (unreadable); the reason is in `failed` */
  e?: Record<string, number>;
  eFixed?: Record<string, number>;
  failed?: string;
}

/** Per-cell errors of every arm that the cell's prediction carries, on both footings. */
export function scoreCell(p: PredCell, r: CellReading | undefined): CellScore {
  const q = cellQ(r);
  if (!q)
    return {
      id: p.id,
      failed:
        !r || !r.photos.length
          ? 'no accepted photo or a pin failed'
          : 'degenerate pin pair',
    };
  const e: Record<string, number> = {},
    eFixed: Record<string, number> = {};
  for (const [arm, t] of Object.entries(p.arms)) {
    e[arm] = de00(t.Rx, onFooting(t, q, 'own'));
    eFixed[arm] = de00(t.Rx, onFooting(t, q, 'fixed'));
  }
  return { id: p.id, e, eFixed };
}

export interface FamilyResult {
  readable: number;
  needed: number;
  status: 'INCONCLUSIVE' | 'DECIDED';
  d: number[];
  hl?: number;
  p?: number;
  hlFixed?: number;
  signDiffers?: boolean;
}

const family = (
  d: number[],
  dFixed: number[],
  needed: number,
): FamilyResult => {
  if (d.length < needed)
    return { readable: d.length, needed, status: 'INCONCLUSIVE', d };
  const hl = hodgesLehmann(d),
    hlFixed = hodgesLehmann(dFixed);
  return {
    readable: d.length,
    needed,
    status: 'DECIDED',
    d,
    hl,
    p: wilcoxonOneSided(d),
    hlFixed,
    signDiffers: Math.sign(hl) !== Math.sign(hlFixed),
  };
};

export interface SetScore {
  cells: CellScore[];
  tops: FamilyResult;
  roofs: FamilyResult;
  /** D3: the flat-face preview of the shipped table becomes top_lin when the Hodges-Lehmann estimate of d is above 0 */
  d3: 'TL' | 'T10' | 'INCONCLUSIVE';
  /** D2 input: the engine at 45 degrees replaces the 30 degree rule only if HL > 0 and the Holm-adjusted p passes */
  d2: 'E45' | 'R90' | 'INCONCLUSIVE';
  holm?: [boolean, boolean];
  /** reported only: TLg against TL (median dE00 of the descriptive arm against the shipped column) */
  tlgVsTl?: { medianTlg: number; medianTl: number };
}

/**
 * Section 4 of the registration, once: tops d_i = e_T10 - e_TL over the readable scorable tops (7 of 8 needed); roofs
 * d over the units (the two views of a unit averaged, 13 of 16 needed) d = e_R90 - e_E45.
 */
export function scoreSet(
  pred: PredCell[],
  readings: Map<string, CellReading>,
): SetScore {
  const cells = pred
    .filter((c) => c.scorable)
    .map((c) => scoreCell(c, readings.get(c.id)));
  const byId = new Map(cells.map((c) => [c.id, c]));
  const topsIds = pred
    .filter((c) => c.scorable && c.feature === 'top')
    .map((c) => c.id);
  const dTop: number[] = [],
    dTopFixed: number[] = [];
  for (const id of topsIds) {
    const s = byId.get(id)!;
    if (s.e) {
      dTop.push(s.e.T10 - s.e.TL);
      dTopFixed.push(s.eFixed!.T10 - s.eFixed!.TL);
    }
  }
  const units = new Map<number, { a: number[]; b: number[] }>();
  for (const c of pred.filter((c) => c.scorable && c.feature !== 'top')) {
    const s = byId.get(c.id)!;
    if (!s.e) continue;
    const u = units.get(c.unit) ?? { a: [], b: [] };
    u.a.push(s.e.R90 - s.e.E45);
    u.b.push(s.eFixed!.R90 - s.eFixed!.E45);
    units.set(c.unit, u);
  }
  const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const dRoof = [...units.values()].map((u) => avg(u.a)),
    dRoofFixed = [...units.values()].map((u) => avg(u.b));
  const tops = family(dTop, dTopFixed, MIN_TOPS);
  const roofs = family(dRoof, dRoofFixed, MIN_ROOF_UNITS);
  const d3 =
    tops.status === 'INCONCLUSIVE'
      ? 'INCONCLUSIVE'
      : tops.hl! > 0
        ? 'TL'
        : 'T10';
  let d2: SetScore['d2'] = 'INCONCLUSIVE';
  let holm: [boolean, boolean] | undefined;
  if (roofs.status === 'DECIDED') {
    // Holm over the two families at 0.05 (the tops family only when it was decided, else the roofs stand alone)
    holm =
      tops.status === 'DECIDED'
        ? holm2([tops.p!, roofs.p!])
        : [false, roofs.p! <= 0.05];
    d2 = roofs.hl! > 0 && holm[1] ? 'E45' : 'R90';
  }
  const tl = cells.filter((c) => c.e && topsIds.includes(c.id));
  const tlgVsTl = tl.length
    ? {
        medianTlg: median(tl.map((c) => c.e!.TLg)),
        medianTl: median(tl.map((c) => c.e!.TL)),
      }
    : undefined;
  return { cells, tops, roofs, d3, d2, holm, tlgVsTl };
}
