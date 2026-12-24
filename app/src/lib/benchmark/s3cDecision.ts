// Stage 3C job 1: the 2 x 2 decision rule of the pre-registration DRAFT (`project/research/s3c-prereg-draft-2026-12-18.md`
// sections 4.1 to 4.3), as arithmetic over an injected predictor. DRAFT, NOT FROZEN: written so the rehearsal can run the
// rule end to end on synthetic data; nothing here is a scoring of real data and no constant is chosen from data.
//
// Cells B0, BF, A0, AF (init A or B, without or with the refracting surface). Per cell, fitted on the FIT observations only:
//   - clear filament: F cells take (n, s) from the joint fit `estimateClear` (cell-independent oracle fit, given in
//     `clearFit`); the non-F cells fit s alone (the index has no role);
//   - the tinted filament: the absorption scale s, with n fixed to the clear fit's n in the F cells.
// Every one-dimensional fit minimises the decision loss (mean dE00 over the fit observations of that material) by
// golden-section search in ln s, the objective deterministic (the predictor uses common random numbers). Then E_k = mean
// dE00 over the RESERVED observations; the cell with the lowest E_k wins, ties broken by the order B0, BF, A0, AF.
import { deltaE00, linToLab, type RGB } from '../color';
import { CELLS, type CellId } from './s3cCancel';

export const TIE_ORDER: CellId[] = ['B0', 'BF', 'A0', 'AF'];
export const cellInit = (c: CellId): 'A' | 'B' => (c[0] === 'A' ? 'A' : 'B');
export const cellHasSurface = (c: CellId): boolean => c[1] === 'F';

export interface DObs {
  id: string;
  material: 'clear' | 'teal';
  thicknessMm: number;
  /** over W, over K, or backlit (T per channel, the open window as white) */
  bg: 'W' | 'K' | 'T';
  role: 'fit' | 'reserved';
  /** linear colour (reflected) or T per channel (backlit) */
  value: RGB;
}

export interface CellParams {
  /** index of the refracting surface; null in a non-F cell */
  n: number | null;
  /** absorption scale of the material (clear: mu_a = s / DEFAULT_ATTENUATION_MM; teal: see the predictor) */
  s: number;
}
export type Predictor = (cell: CellId, params: CellParams, o: DObs) => RGB;

export const loss = (pred: RGB, o: DObs): number =>
  deltaE00(linToLab(pred), linToLab(o.value));

export interface Golden {
  x: number;
  fx: number;
  evals: number;
  /** the minimum sits at an end of the bracket: the bracket, not the data, limits it */
  atBound: boolean;
}
/** Golden-section search of a unimodal f over [lo, hi] to a bracket of width `tol`. */
export function golden(
  f: (x: number) => number,
  lo: number,
  hi: number,
  tol: number,
): Golden {
  const g = (Math.sqrt(5) - 1) / 2;
  let a = lo,
    b = hi;
  let c = b - g * (b - a),
    d = a + g * (b - a);
  let fc = f(c),
    fd = f(d);
  let evals = 2;
  while (b - a > tol) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - g * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + g * (b - a);
      fd = f(d);
    }
    evals++;
  }
  const x = (a + b) / 2;
  const fx = f(x);
  evals++;
  return { x, fx, evals, atBound: x - lo < 2 * tol || hi - x < 2 * tol };
}

export interface DecisionOptions {
  /** ln s bracket and tolerance of the 1-D fits */
  lnS: [number, number];
  tol: number;
}
export const DEFAULT_DECISION: DecisionOptions = {
  lnS: [Math.log(0.05), Math.log(20)],
  tol: 0.05,
};

export interface CellResult {
  cell: CellId;
  params: { clear: CellParams; teal: CellParams };
  /** fit-split loss of each material (mean dE00) */
  fitLoss: { clear: number; teal: number };
  atBound: { clear: boolean; teal: boolean };
  E: number;
  perObs: { id: string; e: number }[];
}
export interface Decision {
  /** observations dropped for every cell because the measurement is below the floor or not finite (prereg 4.1) */
  dropped: string[];
  cells: Record<CellId, CellResult>;
  chosen: CellId;
  /** the second best cell and its E minus the best's */
  second: { cell: CellId; gap: number };
}

const mean = (v: number[]) => v.reduce((a, x) => a + x, 0) / v.length;

export function decide(
  allObs: DObs[],
  clearFit: { n: number; s: number },
  predict: Predictor,
  opts: DecisionOptions = DEFAULT_DECISION,
): Decision {
  const readable = (o: DObs) => o.value.every((v) => Number.isFinite(v));
  const obs = allObs.filter(readable);
  const dropped = allObs.filter((o) => !readable(o)).map((o) => o.id);
  const fit = (m: DObs['material']) =>
    obs.filter((o) => o.role === 'fit' && o.material === m);
  const reserved = obs.filter((o) => o.role === 'reserved');
  if (
    fit('clear').length === 0 ||
    fit('teal').length === 0 ||
    reserved.length === 0
  )
    throw new Error(
      'decide: needs fit observations of both materials and reserved ones',
    );
  const cells = {} as Record<CellId, CellResult>;
  for (const cell of CELLS) {
    const F = cellHasSurface(cell);
    const lossOf = (m: DObs['material'], params: CellParams): number =>
      mean(fit(m).map((o) => loss(predict(cell, params, o), o)));
    // clear
    let clear: CellParams;
    let clearBound = false;
    if (F) clear = { n: clearFit.n, s: clearFit.s };
    else {
      const g = golden(
        (ls) => lossOf('clear', { n: null, s: Math.exp(ls) }),
        opts.lnS[0],
        opts.lnS[1],
        opts.tol,
      );
      clear = { n: null, s: Math.exp(g.x) };
      clearBound = g.atBound;
    }
    // tinted: n fixed to the clear fit's n in the F cells
    const gT = golden(
      (ls) => lossOf('teal', { n: F ? clearFit.n : null, s: Math.exp(ls) }),
      opts.lnS[0],
      opts.lnS[1],
      opts.tol,
    );
    const teal: CellParams = { n: F ? clearFit.n : null, s: Math.exp(gT.x) };
    const perObs = reserved.map((o) => ({
      id: o.id,
      e: loss(predict(cell, o.material === 'clear' ? clear : teal, o), o),
    }));
    cells[cell] = {
      cell,
      params: { clear, teal },
      fitLoss: {
        clear: lossOf('clear', clear),
        teal: lossOf('teal', teal),
      },
      atBound: { clear: clearBound, teal: gT.atBound },
      E: mean(perObs.map((p) => p.e)),
      perObs,
    };
  }
  const order = [...TIE_ORDER].sort(
    (a, b) =>
      cells[a].E - cells[b].E || TIE_ORDER.indexOf(a) - TIE_ORDER.indexOf(b),
  );
  return {
    dropped,
    cells,
    chosen: order[0],
    second: { cell: order[1], gap: cells[order[1]].E - cells[order[0]].E },
  };
}
