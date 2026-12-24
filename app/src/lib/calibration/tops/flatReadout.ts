// The flat top print: photo readout and F1 to F3, built as project/test-prints/s3b-flat-tops/PREREGISTRATION-2026-12-23.md
// sections 5 and 7 say, before any photo exists. The per-window rules (inset, G3 to G5, mean, reference tests,
// normalisation, across-photo tests) are the frozen ones of topsReadout.ts; only the geometry and the decisions are new.
//
// Readings of the registered text where it is silent (READOUT-FREEZE.md):
//  - a window's "face" (G3 and the AMENDMENT1 inset) is its own patch: the tile, the white strip, the black line;
//  - the two tiles beside one white strip in one row share that strip's window;
//  - the window count of the multiple-test limits is the number of distinct windows read per photo;
//  - an orientation window is a tile window (3 mm from every edge, AMENDMENT1 inset); only its mean is read, no guard.
import { deltaE00, linToLab, type RGB } from '../../color';
import { GUARD_ALPHA, containmentZ } from '../guards';
import { project, type Corners } from '../cardMeasure';
import { MAX_NUB_BLACK, type ImageLike } from '../measure';
import { median } from '../stats';
import { quadPixels } from '../v3/sample';
import { BED_REFLECTANCE } from '../../lightmodel/v2/backing';
import type { Backing, ModelV2, RecipeRef } from '../../lightmodel/v2/types';
import { solveTopAlbedo, topColour } from './flatOptics';
import {
  D1_ACCURACY_GATE,
  K_CAPTURES,
  amendWindow,
  applyReferences,
  combineCaptures,
  fitFace,
  meanLin,
  readWindow,
  repeatability,
  wilcoxonOneSided,
  windowCornerU,
  windowG3,
  windowQuad,
  type CaptureReading,
  type FaceClicks,
  type FaceFit,
  type WindowMeasure,
  type WindowRead,
  type WindowU,
} from './topsReadout';
import { K_TRANSPORT_MM, type WinRect } from './topsGeometry';
import layoutJson from './flatLayout.json';

// ---- geometry ---------------------------------------------------------------------------------------------------

export interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
export interface FlatTile extends Rect {
  id: string;
  row: number;
  col: number;
  label: string;
  half: 'R' | 'S' | 'solo';
  /** [1-based slot, ratio] */
  recipe: [number, number][];
  white: string;
  black: Rect;
}
/** project/research/s3b-flat-tops/layout.json (byte copy, checked by a test): plate mm, y towards the back. */
export interface FlatLayout {
  size: [number, number];
  floor: number;
  thickness: number;
  top: number;
  /** the outer corners of the outer white strips, in click order */
  clicks: [number, number][];
  tiles: FlatTile[];
  white: (Rect & { id: string })[];
}
export const FLAT_LAYOUT = layoutJson as unknown as FlatLayout;

/** A window keeps 3 mm from the tile's edges and the strip's sides (pre-registration section 5, "Windows"). */
export const FLAT_INSET_MM = 3;
export const BLACK_SLOT = 4;

/** Plate coordinates of the fit: the rectangle of the clicks, u to the right, v towards the front, from click 1. */
export function plateSize(l: FlatLayout): { u: number; v: number } {
  return {
    u: l.clicks[1][0] - l.clicks[0][0],
    v: l.clicks[0][1] - l.clicks[3][1],
  };
}
export const toPlate = (
  l: FlatLayout,
  x: number,
  y: number,
): [number, number] => [x - l.clicks[0][0], l.clicks[0][1] - y];

export interface Patch {
  /** tile id, `<strip>:r<row>`, `K:<tile id>` or `cell:r<row>c<col>` */
  id: string;
  kind: 'tile' | 'white' | 'black' | 'cell';
  /** the part the window lies on, plate (u, v) */
  face: { u0: number; u1: number; v0: number; v1: number };
  /** design window in the face's own (u, v) */
  window: WinRect;
}

function patch(
  l: FlatLayout,
  id: string,
  kind: Patch['kind'],
  face: Rect,
  win: Rect,
): Patch {
  const [u0, v0] = toPlate(l, face.x0, face.y1);
  const [u1, v1] = toPlate(l, face.x1, face.y0);
  const [a, c] = toPlate(l, win.x0, win.y1);
  const [b, d] = toPlate(l, win.x1, win.y0);
  return {
    id,
    kind,
    face: { u0, u1, v0, v1 },
    window: {
      id,
      element: id,
      face: 'top',
      half: 'P',
      u0: a - u0,
      u1: b - u0,
      v0: c - v0,
      v1: d - v0,
    },
  };
}

const inset = (r: Rect, mm: number): Rect => ({
  x0: r.x0 + mm,
  x1: r.x1 - mm,
  y0: r.y0 + mm,
  y1: r.y1 - mm,
});

/** The free cells of the tile grid: black, and only there with the plate the right way round. */
export function orientationCells(
  l: FlatLayout,
): (Rect & { row: number; col: number })[] {
  const span = (key: 'row' | 'col') =>
    [...new Set(l.tiles.map((t) => t[key]))].sort((a, b) => a - b);
  return span('row').flatMap((row) =>
    span('col').flatMap((col) => {
      if (l.tiles.some((t) => t.row === row && t.col === col)) return [];
      const x = l.tiles.find((t) => t.col === col)!,
        y = l.tiles.find((t) => t.row === row)!;
      return [{ row, col, x0: x.x0, x1: x.x1, y0: y.y0, y1: y.y1 }];
    }),
  );
}

export const whiteId = (t: FlatTile) => `${t.white}:r${t.row}`;
export const blackId = (t: FlatTile) => `K:${t.id}`;

/** Every window that is read and guarded in one photo (tiles, white strips, black lines). */
export function flatPatches(l: FlatLayout = FLAT_LAYOUT): Patch[] {
  const out = new Map<string, Patch>();
  for (const t of l.tiles) {
    const win = inset(t, FLAT_INSET_MM);
    out.set(t.id, patch(l, t.id, 'tile', t, win));
    const s = l.white.find((w) => w.id === t.white)!;
    out.set(
      whiteId(t),
      patch(l, whiteId(t), 'white', s, {
        x0: s.x0 + FLAT_INSET_MM,
        x1: s.x1 - FLAT_INSET_MM,
        y0: win.y0,
        y1: win.y1,
      }),
    );
    // inset as the K pin was: black's lateral transport length across the line
    out.set(
      blackId(t),
      patch(l, blackId(t), 'black', t.black, {
        x0: t.black.x0 + K_TRANSPORT_MM,
        x1: t.black.x1 - K_TRANSPORT_MM,
        y0: win.y0,
        y1: win.y1,
      }),
    );
  }
  return [...out.values()];
}
export const cellPatches = (l: FlatLayout = FLAT_LAYOUT): Patch[] =>
  orientationCells(l).map((c) =>
    patch(l, `cell:r${c.row}c${c.col}`, 'cell', c, inset(c, FLAT_INSET_MM)),
  );

// ---- the click file ----------------------------------------------------------------------------------------------

/** `plate` of a click file of this print. */
export const FLAT_PLATE_NAME = 'Stage 3B flat tops print';
export const FLAT_SLOT = 'flat';

/** The eight points of a click file in order: the four corners of the layout, then the same four again. */
export const flatClickWorlds = (
  l: FlatLayout = FLAT_LAYOUT,
): [number, number, number][] =>
  [...l.clicks, ...l.clicks].map(([x, y]) => [x, y, l.top]);

/** The eight points as the two rounds of the four corners. */
export function roundsOf(p: { x: number; y: number }[]): FaceClicks {
  if (p.length !== 8) throw new Error(`${p.length} clicks, 8 expected`);
  return {
    first: [p[0], p[1], p[2], p[3]],
    repeat: [p[4], p[5], p[6], p[7]],
  };
}

// ---- one photo ---------------------------------------------------------------------------------------------------

export interface FlatCapture {
  id: string;
  image: ImageLike;
  /** the four corners of `FlatLayout.clicks`, clicked twice */
  clicks: FaceClicks;
}

export const plateFit = (l: FlatLayout, clicks: FaceClicks): FaceFit | null => {
  const s = plateSize(l);
  return fitFace(s.u, s.v, clicks);
};

/** The homography of a patch: the plate's, shifted to the patch's own origin; its corners are projections of the plate. */
export function patchFit(plate: FaceFit, p: Patch): FaceFit {
  const { u0, u1, v0, v1 } = p.face;
  const h = plate.H;
  const w = h[6] * u0 + h[7] * v0 + 1;
  const H = [
    h[0],
    h[1],
    h[0] * u0 + h[1] * v0 + h[2],
    h[3],
    h[4],
    h[3] * u0 + h[4] * v0 + h[5],
    h[6],
    h[7],
  ].map((x) => x / w);
  const mean = [
    [u0, v0],
    [u1, v0],
    [u1, v1],
    [u0, v1],
  ].map(([u, v]) => project(plate.H, u, v)) as Corners;
  return {
    uLen: u1 - u0,
    vLen: v1 - v0,
    H,
    mean,
    sigmaMean: plate.sigmaMean,
  };
}

/** `u` of a window of a patch: windowCornerU of the plate fit at the window's place on the plate. */
const patchU =
  (plate: FaceFit, p: Patch, clicks: FaceClicks): WindowU =>
  (w) => {
    const { u0, v0 } = p.face;
    return windowCornerU(
      plate,
      { ...w, u0: w.u0 + u0, u1: w.u1 + u0, v0: w.v0 + v0, v1: w.v1 + v0 },
      clicks,
    );
  };

function readPatch(
  cap: FlatCapture,
  plate: FaceFit | null,
  p: Patch,
  z: number,
  nWindows: number,
): WindowRead {
  const r: WindowRead = {
    id: p.id,
    element: p.id,
    face: 'top',
    half: 'P',
    ok: false,
    reasons: [],
  };
  if (!plate) {
    r.reasons.push('degenerate corners');
    return r;
  }
  readWindow(
    r,
    cap.image,
    patchFit(plate, p),
    p.window,
    patchU(plate, p, cap.clicks),
    z,
    nWindows,
  );
  return r;
}

/**
 * The places the free cells take under a half turn (point symmetry about the plate centre): tiles, when the print is
 * marked the right way round.
 */
export const oppositePatches = (l: FlatLayout = FLAT_LAYOUT): Patch[] =>
  orientationCells(l).map((c) => {
    const [w, h] = l.size;
    const r = { x0: w - c.x1, x1: w - c.x0, y0: h - c.y1, y1: h - c.y0 };
    return patch(
      l,
      `opposite:r${c.row}c${c.col}`,
      'cell',
      r,
      inset(r, FLAT_INSET_MM),
    );
  });

export interface Orientation {
  pass: boolean;
  /** the corners run clockwise in the photo */
  clockwise: boolean;
  /** `ok`: the free cell passes the black reference test */
  cells: { id: string; ok: boolean }[];
  /** the free cells are darker together than the places opposite to them */
  darker: boolean;
}

/**
 * The orientation check (READOUT-FREEZE.md, AMENDMENT1): the corners run clockwise in the photo (a top view cannot be
 * mirrored, and corners clicked the other way mirror the plate, which the two tests below can miss), every free cell passes the black reference test, and the raw
 * mean linear light summed over the free cells is lower than that over the opposite places. The free cells are black
 * filament alone; the opposite tiles hold the same black diluted with 65 to 85 % of lighter filaments, so with the
 * print the right way round the free cells are the darker group, and a start at the opposite corner swaps the groups.
 * A comparison, no threshold. Only means are read (cheap enough for the marking page); no value leaves this function.
 */
export function checkOrientation(
  image: ImageLike,
  clicks: FaceClicks,
  l: FlatLayout = FLAT_LAYOUT,
): Orientation {
  const z = containmentZ(flatPatches(l).length);
  const plate = plateFit(l, clicks);
  /** mean over the three channels; NaN when the window cannot be read */
  const level = (p: Patch): number => {
    if (!plate) return NaN;
    const f = patchFit(plate, p);
    const w = amendWindow(f, p.window, patchU(plate, p, clicks), z);
    if (!w) return NaN;
    const px = quadPixels(image, windowQuad(f, w));
    if (!px.n) return NaN;
    const [r, g, b] = meanLin(px).mean;
    return (r + g + b) / 3;
  };
  // shoelace sum, positive for clockwise on screen (y down)
  const clockwise =
    !!plate &&
    plate.mean.reduce((s, a, i) => {
      const b = plate.mean[(i + 1) % 4];
      return s + a.x * b.y - b.x * a.y;
    }, 0) > 0;
  const free = cellPatches(l).map((p) => ({ id: p.id, value: level(p) }));
  const sum = (x: number[]) => x.reduce((s, v) => s + v, 0);
  const darker =
    sum(free.map((c) => c.value)) < sum(oppositePatches(l).map(level));
  const cells = free.map((c) => ({ id: c.id, ok: c.value <= MAX_NUB_BLACK }));
  return {
    pass: clockwise && cells.length > 0 && cells.every((c) => c.ok) && darker,
    clockwise,
    cells,
    darker,
  };
}

/**
 * The geometry guard of one marking, from the clicks alone (no pixel is read): the windows with no area left under
 * AMENDMENT1 or short of G3. The marking page asks for the photo to be marked again when there is one.
 */
export function narrowWindows(
  clicks: FaceClicks,
  l: FlatLayout = FLAT_LAYOUT,
): string[] {
  const patches = flatPatches(l);
  const z = containmentZ(patches.length);
  const plate = plateFit(l, clicks);
  return patches
    .filter((p) => {
      if (!plate) return true;
      const f = patchFit(plate, p);
      const uOf = patchU(plate, p, clicks);
      const w = amendWindow(f, p.window, uOf, z);
      return !w || !windowG3(f, w, uOf, z).pass;
    })
    .map((p) => p.id);
}

export interface Bases {
  white: RGB;
  black: RGB;
}
export interface FlatReading extends CaptureReading {
  orientation: Orientation;
}

/** Every window of one photo with its guards, and the orientation check: all that does not depend on an arm. */
export function readFlatWindows(
  cap: FlatCapture,
  l: FlatLayout = FLAT_LAYOUT,
): { id: string; windows: WindowRead[]; orientation: Orientation } {
  const patches = flatPatches(l);
  const n = patches.length;
  const z = containmentZ(n);
  const plate = plateFit(l, cap.clicks);
  return {
    id: cap.id,
    windows: patches.map((p) => readPatch(cap, plate, p, z, n)),
    orientation: checkOrientation(cap.image, cap.clicks, l),
  };
}

/**
 * Each tile normalised by its own black line and white strip window on the model scale of `bases` (one per arm). A
 * photo that fails the orientation check gives no window: it is marked again.
 */
export function normaliseFlat(
  read: ReturnType<typeof readFlatWindows>,
  bases: Bases,
  l: FlatLayout = FLAT_LAYOUT,
): FlatReading {
  const reads = new Map<string, WindowRead>(
    read.windows.map((w) => [w.id, { ...w, reasons: [...w.reasons] }]),
  );
  for (const t of l.tiles) {
    const r = reads.get(t.id)!;
    if (!r.ok) continue;
    applyReferences(
      r,
      reads.get(blackId(t))!,
      reads.get(whiteId(t))!,
      { black: 'black line', white: 'white strip', pair: 'references' },
      bases,
    );
  }
  const { orientation } = read;
  if (!orientation.pass)
    for (const r of reads.values()) {
      r.ok = false;
      r.reasons.unshift(
        'orientation: corners not clockwise, or the free cells not black and darker than the opposite places (marked the wrong way round; mark again)',
      );
    }
  const windows = [...reads.values()];
  return {
    captureId: read.id,
    view: 'overhead',
    windows,
    reshoot: Object.fromEntries(
      windows.filter((w) => !w.ok).map((w) => [w.id, w.reasons[0]]),
    ),
    orientation,
  };
}

export const readFlatCapture = (
  cap: FlatCapture,
  bases: Bases,
  l: FlatLayout = FLAT_LAYOUT,
): FlatReading => normaliseFlat(readFlatWindows(cap, l), bases, l);

/** The k-capture mean of every tile (combineCaptures of the frozen readout, on the tiles' ids). */
export const combineFlat = (
  readings: CaptureReading[],
  k = K_CAPTURES,
  l: FlatLayout = FLAT_LAYOUT,
) =>
  combineCaptures(
    l.tiles.map((t) => t.id),
    readings,
    k,
  );

// ---- scores F1 to F3 (pre-registration section 5) ----------------------------------------------------------------

export const ARMS = ['estimate', 'card'] as const;
export type ArmName = (typeof ARMS)[number];
export interface FlatArmPrediction {
  bases: Bases;
  tiles: {
    id: string;
    label: string;
    half: 'R' | 'S' | 'solo';
    /** adding-doubling top, the 10 degree table entry and the wall entry of the target's R recipe */
    top_ad: RGB;
    top_app: RGB;
    wall_of_R: RGB;
  }[];
}
export type FlatPredictions = Record<ArmName, FlatArmPrediction>;

export type F3Verdict =
  /** median error of the wall-card optics is within the gate */
  | 'no-top-print'
  /** the C, M and Y tiles cure it */
  | 'cmy-tiles'
  /** they do not cure it: still no top print, stage 3B stays open */
  | 'not-cured';

export interface FlatScores {
  complete: boolean;
  /** `<arm>/<tile>` still without k passing captures */
  missing: string[];
  /** only after the reshoots are stopped: each decision left out, with its unreadable tiles */
  notScored?: Record<string, string[]>;
  pooledMDE?: number;
  arms?: Record<
    ArmName,
    {
      f1?: { medianError: number; pass: boolean };
      f2?: {
        ad: number;
        tenDeg: number;
        winner: 'ad' | 'tenDeg';
        tiedWithinMDE: boolean;
      };
      /** reported: each read tile's error against both previews */
      tiles: Record<string, { ad: number; tenDeg: number }>;
      /** reported: dE00(R tile, predicted wall) minus dE00(S tile, predicted wall), per target */
      wallSubstitute: Record<string, number>;
    }
  >;
  f3?: {
    medianError: number;
    verdict: F3Verdict;
    errors: Record<string, number>;
    /** after the single-filament tiles (only when the median error is above the gate) */
    solved?: {
      medianError: number;
      errors: Record<string, number>;
      gains: Record<string, number>;
      p: number;
    };
  };
}

export const flatUnder = (l: FlatLayout = FLAT_LAYOUT): Backing => ({
  kind: 'solid',
  material: BLACK_SLOT - 1,
  thickness: l.floor,
  then: { kind: 'lambert', r: BED_REFLECTANCE },
});
const ref = (p: [number, number][]): RecipeRef => ({
  comps: p.map(([s]) => s - 1),
  ratios: p.map(([, r]) => r),
});

/**
 * F1 and F2 per arm, F3 on the card arm. With a tile missing nothing is computed unless `reshootsStopped`; then every
 * decision whose own tiles are all read is scored (never on fewer). `cardModel` is the card arm's engine model, used
 * only by the albedo solve of F3.
 */
export function scoreFlat(
  measures: Record<ArmName, Record<string, WindowMeasure>>,
  preds: FlatPredictions,
  cardModel: ModelV2,
  k = K_CAPTURES,
  reshootsStopped = false,
  l: FlatLayout = FLAT_LAYOUT,
): FlatScores {
  const lab = (a: ArmName, id: string) => measures[a][id]?.lab;
  const missing = ARMS.flatMap((a) =>
    l.tiles.filter((t) => !lab(a, t.id)).map((t) => `${a}/${t.id}`),
  );
  if (missing.length && !reshootsStopped) return { complete: false, missing };
  const notScored: Record<string, string[]> = {};
  const of = (half: FlatTile['half']) => l.tiles.filter((t) => t.half === half);
  const targets = of('R').map((r) => ({
    label: r.label,
    R: r,
    S: of('S').find((t) => t.label === r.label)!,
  }));
  const rep = repeatability(k, targets.length);
  /** true when every tile is read, else records the decision as not scored */
  const have = (name: string, a: ArmName, tiles: FlatTile[]) => {
    const lost = tiles.filter((t) => !lab(a, t.id)).map((t) => t.id);
    if (lost.length) notScored[name] = lost;
    return !lost.length;
  };
  const err = (a: ArmName, id: string, pred: RGB) =>
    deltaE00(linToLab(pred), lab(a, id)!);
  const predOf = (a: ArmName, id: string) => {
    const p = preds[a].tiles.find((t) => t.id === id);
    if (!p) throw new Error(`no frozen prediction for ${a}/${id}`);
    return p;
  };
  const arms = Object.fromEntries(
    ARMS.map((a) => {
      const tiles = Object.fromEntries(
        l.tiles
          .filter((t) => lab(a, t.id))
          .map((t) => [
            t.id,
            {
              ad: err(a, t.id, predOf(a, t.id).top_ad),
              tenDeg: err(a, t.id, predOf(a, t.id).top_app),
            },
          ]),
      );
      const out: NonNullable<FlatScores['arms']>[ArmName] = {
        tiles,
        wallSubstitute: Object.fromEntries(
          targets
            .filter(({ R, S }) => lab(a, R.id) && lab(a, S.id))
            .map(({ label, R, S }) => [
              label,
              err(a, R.id, predOf(a, R.id).wall_of_R) -
                err(a, S.id, predOf(a, S.id).wall_of_R),
            ]),
        ),
      };
      if (have(`${a}/f1`, a, of('S'))) {
        const m = median(of('S').map((t) => tiles[t.id].ad));
        out.f1 = { medianError: m, pass: m <= D1_ACCURACY_GATE };
      }
      if (have(`${a}/f2`, a, of('R'))) {
        const R = of('R');
        const separation = median(
          R.map((t) =>
            deltaE00(
              linToLab(predOf(a, t.id).top_ad),
              linToLab(predOf(a, t.id).top_app),
            ),
          ),
        );
        // stop rule: previews closer than the detectable difference are not scored
        if (separation < rep.pooledMDE) notScored[`${a}/f2`] = ['stop rule'];
        else {
          const ad = median(R.map((t) => tiles[t.id].ad)),
            tenDeg = median(R.map((t) => tiles[t.id].tenDeg));
          out.f2 = {
            ad,
            tenDeg,
            winner: tenDeg - ad >= rep.pooledMDE ? 'ad' : 'tenDeg',
            tiedWithinMDE: Math.abs(tenDeg - ad) < rep.pooledMDE,
          };
        }
      }
      return [a, out];
    }),
  ) as NonNullable<FlatScores['arms']>;

  const mixed = [...of('R'), ...of('S')];
  const f3 = (): FlatScores['f3'] => {
    if (!have('card/f3', 'card', mixed)) return undefined;
    const errors = Object.fromEntries(
      mixed.map((t) => [t.id, arms.card.tiles[t.id].ad]),
    );
    const medianError = median(Object.values(errors));
    if (medianError <= D1_ACCURACY_GATE)
      return { medianError, verdict: 'no-top-print', errors };
    if (!have('card/f3', 'card', of('solo'))) return undefined;
    const under = flatUnder(l);
    const solved = solveTopAlbedo(
      cardModel,
      of('solo').map((t) => ({
        filament: t.recipe[0][0] - 1,
        lin: measures.card[t.id].lin!,
      })),
      l.thickness,
      under,
    );
    const after = Object.fromEntries(
      mixed.map((t) => [
        t.id,
        err('card', t.id, topColour(solved, ref(t.recipe), l.thickness, under)),
      ]),
    );
    const gains = Object.fromEntries(
      targets.map(({ label, R, S }) => [
        label,
        (errors[R.id] - after[R.id] + (errors[S.id] - after[S.id])) / 2,
      ]),
    );
    const p = wilcoxonOneSided(Object.values(gains)).p;
    const m = median(Object.values(after));
    return {
      medianError,
      errors,
      verdict:
        m <= D1_ACCURACY_GATE && p <= GUARD_ALPHA ? 'cmy-tiles' : 'not-cured',
      solved: { medianError: m, errors: after, gains, p },
    };
  };
  const third = f3();
  return {
    complete: !missing.length,
    missing,
    ...(Object.keys(notScored).length ? { notScored } : {}),
    pooledMDE: rep.pooledMDE,
    arms,
    ...(third ? { f3: third } : {}),
  };
}
