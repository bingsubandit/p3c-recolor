// Stage 3B tops print: the photo readout and its scores, frozen before any photo exists
// (project/test-prints/s3b-tops/READOUT-FREEZE.md). Design: project/research/s3b-tops-design-2026-12-17.md §5.
//
// Per photo (capture) and per measured face the user clicks the face's four corners twice. One homography per face
// (cardHomography: the face's in-plane mm rectangle to the mean of the two clicks) maps the windows of topsGeometry.ts
// into the photo. There is no edge registration. A window is read (mean linear RGB), guarded, and normalised by the
// K and W pin windows of the same face angle beside its unit ((raw - K) / (W - K), relativeToRefs 'kw'). The k captures
// are averaged and D1-D3 are scored as in design §5.
import {
  deltaE00,
  linToLab,
  srgbToLinear,
  type Lab,
  type RGB,
} from '../../color';
import {
  GUARD_ALPHA,
  PIX_CORR,
  SIGMA_B_PRIOR,
  backGlareLimits,
  chi2Upper,
  containment,
  containmentZ,
  logReading,
  maxSemiAxis,
  normalUpper,
  propagate2,
  readingZ,
  insetPx,
  type Containment,
} from '../guards';
import { cardHomography, project, type Corners } from '../cardMeasure';
import {
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
  diagnoseBands,
  normalizeLin,
  relativeToRefs,
  type ImageLike,
  type Pt,
} from '../measure';
import { median } from '../stats';
import { quadPixels } from '../v3/sample';
import { windowGuards, type WindowGuards } from '../v3/windowGuards';
import { faceFromCamera, resectionU, type Resection } from './topsResection';
import {
  FACE_KINDS,
  pinWindow,
  unitWindows,
  type FaceGeom,
  type FaceKind,
  type TopsGeometry,
  type UnitGeom,
  type WinRect,
} from './topsGeometry';

/** The three views of the plan (design §5, "Manual minutes"): which faces each photo carries. */
export type ViewId = 'overhead' | 'frontal' | 'perp45';
export const VIEW_FACES: Record<ViewId, FaceKind[]> = {
  overhead: ['top', 'slope20'],
  frontal: ['wall'],
  perp45: ['slope45'],
};

/** Captures per face and window: design §5 ("each captured k = 3 times after repositioning"). */
export const K_CAPTURES = 3;

/** The four corners of a face, clicked twice, in the face's corner order (topsGeometry.ts FaceGeom). */
export interface FaceClicks {
  first: Corners;
  repeat: Corners;
}
export interface Capture {
  id: string;
  view: ViewId;
  image: ImageLike;
  /** keyed `${element id}/${face}`, for the units and the pins of the faces of this view */
  clicks: Record<string, FaceClicks>;
  /** AMENDMENT4: the fitted camera per piece; a capture has clicks or a resection, never both */
  resection?: Resection[];
}

export interface WindowRead {
  id: string;
  element: string;
  face: FaceKind;
  half: WinRect['half'];
  ok: boolean;
  /** why the window must be reshot (empty when ok) */
  reasons: string[];
  raw?: RGB;
  /** pixel standard error of the mean, linear */
  se?: RGB;
  nPixels?: number;
  g3?: Containment;
  guards?: WindowGuards;
  /** unit windows only, after normalisation by the pins of the same face */
  rel?: RGB;
  lin?: RGB;
  /** standard error of `lin`: the pixel error over the reference span, scaled to the model scale (reference noise not carried) */
  seLin?: RGB;
}
export interface CaptureReading {
  captureId: string;
  view: ViewId;
  windows: WindowRead[];
  /** `${element}/${face}` of every face that must be reshot, with the first reason */
  reshoot: Record<string, string>;
}

// ---- one face: the repeated click and the homography ------------------------------------------------------------

const flat = (c: Corners): number[] => c.flatMap((p) => [p.x, p.y]);
const unflat = (v: number[]): Corners =>
  [0, 1, 2, 3].map((i) => ({ x: v[2 * i], y: v[2 * i + 1] })) as Corners;

/**
 * Click noise (px) of one click set, from the repeat: 8 coordinate differences, each of variance 2 sigma^2, so
 * sigma^2 = sum d^2 / 16. The face uses the mean of the two clicks, whose noise is sigma / sqrt(2).
 */
export function clickSigma(c: FaceClicks): {
  sigma: number;
  sigmaMean: number;
} {
  const a = flat(c.first),
    b = flat(c.repeat);
  const s2 = a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / (2 * a.length);
  return { sigma: Math.sqrt(s2), sigmaMean: Math.sqrt(s2 / 2) };
}

export interface FaceFit {
  uLen: number;
  vLen: number;
  H: number[];
  mean: Corners;
  sigmaMean: number;
}

export function fitFace(
  uLen: number,
  vLen: number,
  c: FaceClicks,
): FaceFit | null {
  const m = flat(c.first).map((v, i) => (v + flat(c.repeat)[i]) / 2);
  const mean = unflat(m);
  const H = cardHomography(uLen, vLen, mean);
  return H ? { uLen, vLen, H, mean, sigmaMean: clickSigma(c).sigmaMean } : null;
}

/** The window's corners in the photo (u0,v0), (u1,v0), (u1,v1), (u0,v1). */
export const windowQuad = (f: FaceFit, w: WinRect): Pt[] =>
  [
    [w.u0, w.v0],
    [w.u1, w.v0],
    [w.u1, w.v1],
    [w.u0, w.v1],
  ].map(([u, v]) => project(f.H, u, v));

/**
 * Largest 1-sigma semi-axis (px) of a window corner's position error caused by the click noise of the face: central
 * differences of the homography over the 8 corner coordinates, J sigma^2 J^T, worst corner (guards.ts G3 `u`).
 */
export function windowCornerU(f: FaceFit, w: WinRect, c: FaceClicks): number {
  const m = flat(c.first).map((v, i) => (v + flat(c.repeat)[i]) / 2);
  const corners: [number, number][] = [
    [w.u0, w.v0],
    [w.u1, w.v0],
    [w.u1, w.v1],
    [w.u0, w.v1],
  ];
  const at = (p: number[], u: number, v: number): Pt | null => {
    const H = cardHomography(f.uLen, f.vLen, unflat(p));
    return H ? project(H, u, v) : null;
  };
  const h = 1e-3;
  let worst = 0;
  for (const [u, v] of corners) {
    const J: number[][] = [[], []];
    for (let k = 0; k < 8; k++) {
      const hi = m.slice(),
        lo = m.slice();
      hi[k] += h;
      lo[k] -= h;
      const a = at(hi, u, v),
        b = at(lo, u, v);
      if (!a || !b) return Infinity;
      J[0].push((a.x - b.x) / (2 * h));
      J[1].push((a.y - b.y) / (2 * h));
    }
    const S = Array.from({ length: 8 }, (_, i) =>
      Array.from({ length: 8 }, (_, j) => (i === j ? f.sigmaMean ** 2 : 0)),
    );
    worst = Math.max(worst, maxSemiAxis(propagate2(J, S)));
  }
  return worst;
}

/** `u` of a window (px): from the repeated click, or from a camera resection. */
export type WindowU = (w: WinRect) => number;

/**
 * AMENDMENT1 (READOUT-FREEZE.md): every window edge that lies on a face edge sits at least max(design inset, G3 need in
 * mm) inside the face, where the G3 need is `z u + CONTAIN_MARGIN_PX` (guards.ts `containment`) converted to mm with the
 * smallest singular value of the face homography's Jacobian at the window's corners (px per mm in the worst direction,
 * so the mm are the conservative ones). `u` is that of the window being adjusted; the fixed point is found by iterating
 * (u kept at its running maximum so the window only shrinks). The A|B split edge is not a face edge and is not moved.
 * Returns null when the window has no width or height left: the face is reshot.
 */
export function amendWindow(
  f: FaceFit,
  w: WinRect,
  c: FaceClicks | WindowU,
  z: number,
  /** AMENDMENT4, camera resection: go on until the window meets G3 itself */
  meetG3 = false,
): WinRect | null {
  const uOf: WindowU =
    typeof c === 'function' ? c : (x) => windowCornerU(f, x, c);
  let cur = w;
  let uMax = 0;
  for (let it = 0; it < 25; it++) {
    const u = uOf(cur);
    if (!Number.isFinite(u)) return null;
    uMax = Math.max(uMax, u);
    const needPx = containment(Infinity, uMax, z).need;
    const s = cornerScale(f, cur);
    if (!(s > 0)) return null;
    const need = needPx / s;
    const next: WinRect = {
      ...w,
      u0: w.half === 'B' ? w.u0 : Math.max(w.u0, need),
      u1: w.half === 'A' ? w.u1 : Math.min(w.u1, f.uLen - need),
      v0: Math.max(w.v0, need),
      v1: Math.min(w.v1, f.vLen - need),
    };
    if (!(next.u1 > next.u0) || !(next.v1 > next.v0)) return null;
    const same =
      Math.abs(next.u0 - cur.u0) +
        Math.abs(next.u1 - cur.u1) +
        Math.abs(next.v0 - cur.v0) +
        Math.abs(next.v1 - cur.v1) <
      1e-9;
    cur = next;
    if (same) break;
  }
  if (!meetG3) return cur;
  // The conversion to mm above takes `s` at the window's corners. On a foreshortened face the scale between an edge and the
  // window can be a little under it, so the window can end short of G3 (AMENDMENT4). G3's own condition decides: while it
  // fails, the face edges move further in, by twice the missing length (once is exact only at a constant scale and can
  // approach the limit from below for ever). A window that already meets G3 is returned as it is. The repeated-click
  // marking keeps AMENDMENT1 unchanged: a window short of G3 there is reshot, as its frozen readout does.
  for (let it = 0; it < 25; it++) {
    const g = windowG3(f, cur, uOf, z);
    if (g.pass) return cur;
    const more = (2 * (g.need - g.inset)) / cornerScale(f, cur);
    if (!(more > 0 && Number.isFinite(more))) return null;
    cur = {
      ...cur,
      u0: w.half === 'B' ? cur.u0 : cur.u0 + more,
      u1: w.half === 'A' ? cur.u1 : cur.u1 - more,
      v0: cur.v0 + more,
      v1: cur.v1 - more,
    };
    if (!(cur.u1 > cur.u0) || !(cur.v1 > cur.v0)) return null;
  }
  return null;
}

/** G3 of a window: the smallest distance (px) of a corner inside the face against `z u + 2 px` (guards.ts). */
export function windowG3(
  f: FaceFit,
  w: WinRect,
  uOf: WindowU,
  z: number,
): Containment {
  const inset = Math.min(...windowQuad(f, w).map((p) => insetPx(f.mean, p)));
  return containment(inset, uOf(w), z);
}

/** Smallest `minScale` over the window's corners. */
function cornerScale(f: FaceFit, w: WinRect): number {
  return Math.min(
    ...[
      [w.u0, w.v0],
      [w.u1, w.v0],
      [w.u1, w.v1],
      [w.u0, w.v1],
    ].map(([u, v]) => minScale(f.H, u, v)),
  );
}

/** Smallest singular value (px per mm) of the Jacobian of the face homography at in-plane (u, v). */
function minScale(H: number[], u: number, v: number): number {
  const h = 1e-4;
  const d = (du: number, dv: number): [number, number] => {
    const a = project(H, u + du, v + dv),
      b = project(H, u - du, v - dv);
    return [(a.x - b.x) / (2 * h), (a.y - b.y) / (2 * h)];
  };
  const [a, c] = d(h, 0),
    [b, e] = d(0, h);
  // J = [[a, b], [c, e]]; singular values from the eigenvalues of J^T J
  const p = a * a + c * c,
    q = a * b + c * e,
    r = b * b + e * e;
  const tr = p + r,
    det = p * r - q * q;
  const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  return Math.sqrt(Math.max(0, tr / 2 - disc));
}

/** The superseded freeze rule (design insets only; every K pin fails G3 at practical scales). Documented by a test. */
export const readCaptureSuperseded = (
  geom: TopsGeometry,
  cap: Capture,
  pinLateral?: { K: number; W: number },
): CaptureReading => readCapture(geom, cap, pinLateral, false);

// ---- one capture ------------------------------------------------------------------------------------------------

/** Every window of a view (units and pins of both pieces), with its face and `${element}/${face}` key. */
function viewWindows(
  geom: TopsGeometry,
  view: ViewId,
  pinLateral?: { K: number; W: number },
): { w: WinRect; face: FaceGeom; key: string }[] {
  const wins: { w: WinRect; face: FaceGeom; key: string }[] = [];
  for (const face of VIEW_FACES[view]) {
    for (const u of geom.units)
      for (const w of unitWindows(u, face))
        wins.push({ w, face: u.faces[face], key: `${u.id}/${face}` });
    for (const p of geom.pins)
      wins.push({
        w: pinWindow(p, face, pinLateral),
        face: p.faces[face],
        key: `${p.id}/${face}`,
      });
  }
  return wins;
}

/** A face's homography and the `u` of its windows. */
interface FaceSource {
  fit: FaceFit;
  uOf: WindowU;
}
function clickSource(face: FaceGeom, c: FaceClicks): FaceSource | null {
  const fit = fitFace(face.uLen, face.vLen, c);
  return fit ? { fit, uOf: (w) => windowCornerU(fit, w, c) } : null;
}
function cameraSource(r: Resection, face: FaceGeom): FaceSource | null {
  const fit = faceFromCamera(r, face);
  return fit ? { fit, uOf: (w) => resectionU(r, face, w) } : null;
}

/**
 * AMENDMENT4: the geometry check of a photo marked by resection, from the clicks alone (no pixel is read): every window
 * of the photo's piece must have area left under the AMENDMENT1 rule. `narrow` lists the windows that do not.
 */
export function checkResection(
  geom: TopsGeometry,
  view: ViewId,
  r: Resection,
): {
  pass: boolean;
  narrow: string[];
  windows: {
    window: WinRect;
    amended: WinRect | null;
    fit: FaceFit | null;
    /** the amended window meets G3 */
    g3: boolean;
  }[];
} {
  const wins = viewWindows(geom, view);
  const z3 = containmentZ(wins.length);
  const mine = new Set(
    [...geom.units, ...geom.pins]
      .filter((e) => e.piece === r.piece)
      .map((e) => e.id),
  );
  const windows = wins
    .filter(({ w }) => mine.has(w.element))
    .map(({ w, face }) => {
      const src = cameraSource(r, face);
      const amended = src ? amendWindow(src.fit, w, src.uOf, z3, true) : null;
      return {
        window: w,
        amended,
        fit: src?.fit ?? null,
        g3: !!src && !!amended && windowG3(src.fit, amended, src.uOf, z3).pass,
      };
    });
  const narrow = windows.filter((x) => !x.amended).map((x) => x.window.id);
  return {
    pass: windows.length > 0 && windows.every((x) => x.g3),
    narrow,
    windows,
  };
}

/** Mean linear RGB of the pixels (RAW input is already linear) and its standard error (sd / sqrt(n / PIX_CORR)). */
export function meanLin(px: ReturnType<typeof quadPixels>): {
  mean: RGB;
  se: RGB;
} {
  const n = px.n;
  const mean: RGB = [0, 0, 0],
    m2: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    let s = 0,
      q = 0;
    for (let i = 0; i < n; i++) {
      const v = px.linear
        ? px.rgb[3 * i + c]
        : srgbToLinear(px.rgb[3 * i + c] / 255);
      s += v;
      q += v * v;
    }
    mean[c] = s / n;
    m2[c] = Math.max(0, q / n - mean[c] ** 2);
  }
  const se = m2.map((v) => Math.sqrt(v / Math.max(1, n / PIX_CORR))) as RGB;
  return { mean, se };
}

/**
 * One window of one capture: the AMENDMENT1 inset, G3, the pixels, G4, G5 and the mean (READOUT-FREEZE.md). `f` is the
 * homography of the face the window lies on and `uOf` the position error of its corners. Fills `r`.
 */
export function readWindow(
  r: WindowRead,
  image: ImageLike,
  f: FaceFit,
  w: WinRect,
  uOf: WindowU,
  /** containmentZ of the photo's window count */
  z: number,
  nWindows: number,
  {
    amended = true,
    meetG3 = false,
  }: { amended?: boolean; meetG3?: boolean } = {},
): void {
  let win = w;
  if (amended) {
    const a = amendWindow(f, w, uOf, z, meetG3);
    if (!a) {
      r.reasons.push(
        'narrow: window width is zero or less once its positioning uncertainty is covered (reshoot)',
      );
      return;
    }
    win = a;
  }
  const quad = windowQuad(f, win);
  r.g3 = windowG3(f, win, uOf, z);
  if (!r.g3.pass)
    r.reasons.push('G3: window plus click uncertainty leaves the face');
  const px = quadPixels(image, quad, true);
  if (px.n === 0) {
    r.reasons.push('window has no pixels');
  } else {
    r.guards = windowGuards(px, quad, nWindows);
    if (!r.guards.g4.pass)
      r.reasons.push(
        'G4: window not homogeneous (glare, shadow edge or straddle)',
      );
    if (!r.guards.g5.pass) r.reasons.push('G5: window clipped');
    const s = meanLin(px);
    r.raw = s.mean;
    r.se = s.se;
    r.nPixels = px.n;
  }
  r.ok = r.reasons.length === 0;
}

/**
 * The reference step of one readable window: the black and white windows that belong to it must be readable and pass the
 * reference tests; then (raw - K) / (W - K), mapped to the model scale of `bases`. Returns why it failed, if it did.
 */
export function applyReferences(
  r: WindowRead,
  k: WindowRead,
  wh: WindowRead,
  names = { black: 'K pin', white: 'W pin', pair: 'reference pins' },
  bases: { white: RGB; black: RGB } = {
    white: DEFAULT_WHITE_BASE,
    black: DEFAULT_BLACK_BASE,
  },
): string | undefined {
  const why: string[] = [];
  if (!k.ok) why.push(`${names.black}: ${k.reasons[0] ?? 'unreadable'}`);
  if (!wh.ok) why.push(`${names.white}: ${wh.reasons[0] ?? 'unreadable'}`);
  if (!why.length) {
    const flaw = diagnoseBands(k.raw!, wh.raw!);
    if (flaw) why.push(`${names.pair}: ${flaw.text}`);
  }
  if (why.length) {
    r.ok = false;
    r.reasons.push(...why);
    return why[0];
  }
  const anchors = {
    white: wh.raw!,
    black: k.raw!,
    whiteBase: bases.white,
    blackBase: bases.black,
  };
  r.rel = relativeToRefs(r.raw!, 'kw', anchors);
  r.lin = normalizeLin(r.raw!, 'kw', anchors);
  r.seLin = r.se!.map(
    (s, c) =>
      (s / (anchors.white[c] - anchors.black[c])) *
      (bases.white[c] - bases.black[c]),
  ) as RGB;
  return undefined;
}

/**
 * Read every window of one capture and apply the window guard (see READOUT-FREEZE.md): G3 containment with the click
 * uncertainty of the repeated click, G4 homogeneity (glare, shadow edges, straddle) and G5 clipping on every window;
 * the K pin black test and the W pin clipping and contrast test (measure.ts diagnoseBands) on the references. A window
 * that fails is reshot, never replaced; a missing pin window fails every window it normalises.
 */
export function readCapture(
  geom: TopsGeometry,
  cap: Capture,
  /** pin lateral insets in mm; the frozen values (topsGeometry.ts) unless a test overrides them */
  pinLateral?: { K: number; W: number },
  /** false: the superseded freeze rule (design insets only, no AMENDMENT1 max()); kept for `readCaptureSuperseded` */
  amended = true,
): CaptureReading {
  if (cap.resection && Object.keys(cap.clicks).length)
    throw new Error('a capture has clicks or a resection, never both');
  const wins = viewWindows(geom, cap.view, pinLateral);
  const unitsById = new Map<string, UnitGeom>(geom.units.map((u) => [u.id, u]));
  const pieceOf = new Map(
    [...geom.units, ...geom.pins].map((e) => [e.id, e.piece]),
  );
  const nWin = wins.length;
  const z3 = containmentZ(nWin);
  const fits = new Map<string, FaceSource | null>();
  const reads = new Map<string, WindowRead>();
  const reshoot: Record<string, string> = {};
  const fail = (key: string, why: string) => {
    reshoot[key] ??= why;
  };
  for (const { w, face, key } of wins) {
    const r: WindowRead = {
      id: w.id,
      element: w.element,
      face: w.face,
      half: w.half,
      ok: false,
      reasons: [],
    };
    reads.set(w.id, r);
    const clicks = cap.clicks[key];
    const camera = cap.resection?.find(
      (x) => x.piece === pieceOf.get(w.element),
    );
    if (!clicks && !camera) {
      r.reasons.push('face not clicked');
      fail(key, r.reasons[0]);
      continue;
    }
    if (!fits.has(key))
      fits.set(
        key,
        camera ? cameraSource(camera, face) : clickSource(face, clicks),
      );
    const src = fits.get(key);
    if (!src) {
      r.reasons.push('degenerate corners');
      fail(key, r.reasons[0]);
      continue;
    }
    readWindow(r, cap.image, src.fit, w, src.uOf, z3, nWin, {
      amended,
      meetG3: !!camera,
    });
    if (!r.ok) fail(key, r.reasons[0]);
  }
  // references and normalisation, per unit window
  for (const { w, key } of wins) {
    const u = unitsById.get(w.element);
    if (!u) continue;
    const r = reads.get(w.id)!;
    if (!r.ok) continue;
    const k = reads.get(`${u.pinK}/${w.face}/P`)!,
      wh = reads.get(`${u.pinW}/${w.face}/P`)!;
    const why = applyReferences(r, k, wh);
    if (why) fail(key, why);
  }
  return {
    captureId: cap.id,
    view: cap.view,
    windows: [...reads.values()],
    reshoot,
  };
}

/** The windows of the ramp print that are averaged: those of the units. */
export const rampWindowIds = (geom: TopsGeometry): string[] =>
  geom.units.flatMap((u) =>
    FACE_KINDS.flatMap((f) => unitWindows(u, f).map((w) => w.id)),
  );

// ---- k captures -------------------------------------------------------------------------------------------------

export interface WindowMeasure {
  id: string;
  /** mean of the passing captures' normalised linear RGB (white-normalised model scale) */
  lin?: RGB;
  lab?: Lab;
  /** captures used, and why each other capture was set aside */
  used: string[];
  setAside: { capture: string; reason: string }[];
  /** ok when at least k captures passed every guard; otherwise the window is reshot */
  ok: boolean;
}

/**
 * Average the captures per unit window. Each passing reading is first tested against the others for glare (colourless
 * offset, two-sided) and back light (one-sided) with guards.ts readingZ at SIGMA_B_PRIOR (glare needs three readings); one
 * that fails is set aside for that window. Windows with fewer than k passing captures are not ok: reshoot.
 * Every attempt stays in `readings`.
 */
export function combineCaptures(
  windowIds: Iterable<string>,
  readings: CaptureReading[],
  k = K_CAPTURES,
): Record<string, WindowMeasure> {
  const ids = new Set(windowIds);
  const per = new Map<string, { cap: string; r: WindowRead }[]>();
  for (const cr of readings)
    for (const r of cr.windows)
      if (ids.has(r.id))
        per.set(r.id, [...(per.get(r.id) ?? []), { cap: cr.captureId, r }]);
  const nTests = [...per.values()].reduce(
    (s, v) => s + v.filter((x) => x.r.ok).length,
    0,
  );
  const lim = backGlareLimits(nTests);
  const out: Record<string, WindowMeasure> = {};
  for (const id of ids) {
    const all = per.get(id) ?? [];
    const setAside: WindowMeasure['setAside'] = [];
    let good = all.filter((x) => x.r.ok);
    for (const x of all)
      if (!x.r.ok)
        setAside.push({ capture: x.cap, reason: x.r.reasons[0] ?? 'failed' });
    // drop the most significant back-light or glare reading, retest the rest, until none fires (combine.ts, same rule);
    // with two readings a colourless difference cannot be attributed to either photo, so glare needs three
    const logs = new Map(
      good.map((x) => [x, logReading(x.r.lin!, x.r.seLin!)]),
    );
    while (good.length >= 2) {
      let worst:
        { x: (typeof good)[number]; kind: string; ratio: number } | undefined;
      for (const x of good) {
        const z = readingZ(
          logs.get(x)!,
          good.filter((o) => o !== x).map((o) => logs.get(o)!),
          SIGMA_B_PRIOR,
        );
        const cand =
          z.back > lim.back
            ? { kind: 'back light', ratio: z.back / lim.back }
            : good.length >= 3 && Math.abs(z.grey) > lim.grey
              ? { kind: 'glare', ratio: Math.abs(z.grey) / lim.grey }
              : undefined;
        if (cand && (!worst || cand.ratio > worst.ratio))
          worst = { x, ...cand };
      }
      if (!worst) break;
      setAside.push({ capture: worst.x.cap, reason: worst.kind });
      good = good.filter((o) => o !== worst!.x);
    }
    const ok = good.length >= k;
    const m: WindowMeasure = { id, used: good.map((x) => x.cap), setAside, ok };
    if (ok) {
      m.lin = [0, 1, 2].map(
        (c) => good.reduce((s, x) => s + x.r.lin![c], 0) / good.length,
      ) as RGB;
      m.lab = linToLab(m.lin);
    }
    out[id] = m;
  }
  return out;
}

// ---- scores D1-D3 (design §5) -----------------------------------------------------------------------------------

/** Frozen predictions of one unit (project/research/s3b-tops/job_predictions_draft.json keys), linear white-normalised RGB. */
export interface UnitPrediction {
  label: string;
  /** the app's wall (shipped 90 degree column) */
  wall_app: RGB;
  /** engine Monte Carlo prediction of the 45 degree face */
  R45_mc: RGB;
  /** half A top: adding-doubling top of R, and the app's current flat-face preview (10 degree entry) */
  Rtop_ad: RGB;
  Rtop_app: RGB;
  /** half B top: adding-doubling top of S */
  Stop_ad: RGB;
}

/** Design §5, "Repeatability and MDE": T1's model-free capture spread of tops, median dE00 per unit (lighting_T1.md:5). */
export const T1_MEDIAN_SPREAD = 3.0;
/** Per axis per photo: the median of a 3-D isotropic error is the chi (3 dof) median times sigma. */
export const SIGMA_1 = T1_MEDIAN_SPREAD / Math.sqrt(chi2Upper(3, 0.5));
/** Wilcoxon asymptotic relative efficiency against the t test: 3 / pi (design §5). */
export const WILCOXON_ARE = 3 / Math.PI;
/** Design §5 D1 accuracy criterion: the plan's proposed gate (`release-plan-v2.md:418`). */
export const D1_ACCURACY_GATE = 5;

export function repeatability(k: number, n: number) {
  const sigmaK = SIGMA_1 / Math.sqrt(k);
  const sd = 2 * sigmaK;
  const zz = normalUpper(GUARD_ALPHA) + normalUpper(0.2);
  return {
    sigmaK,
    /** median |error| of an exact prediction from capture noise alone */
    noiseFloor: Math.sqrt(chi2Upper(3, 0.5)) * sigmaK,
    pooledMDE: (zz * sd) / Math.sqrt(WILCOXON_ARE * n),
    perTargetMDE: zz * sd,
    /** 95th percentile of the difference of two readings of one region */
    singleReadingLimit: Math.sqrt(chi2Upper(3, 0.05)) * Math.SQRT2 * sigmaK,
  };
}

/** Exact one-sided Wilcoxon signed-rank p of d > 0 (zeros dropped, midranks for ties), by enumerating all sign patterns. */
export function wilcoxonOneSided(d: number[]): {
  p: number;
  n: number;
  wPlus: number;
} {
  const x = d.filter((v) => v !== 0);
  const n = x.length;
  const a = x.map(Math.abs);
  const order = a.map((_, i) => i).sort((i, j) => a[i] - a[j]);
  const rank = new Array<number>(n);
  for (let s = 0; s < n;) {
    let e = s;
    while (e + 1 < n && Math.abs(a[order[e + 1]] - a[order[s]]) < 1e-12) e++;
    for (let t = s; t <= e; t++) rank[order[t]] = (s + e) / 2 + 1;
    s = e + 1;
  }
  const wPlus = x.reduce((s, v, i) => s + (v > 0 ? rank[i] : 0), 0);
  let ge = 0;
  for (let m = 0; m < 1 << n; m++) {
    let w = 0;
    for (let i = 0; i < n; i++) if (m & (1 << i)) w += rank[i];
    if (w >= wPlus - 1e-9) ge++;
  }
  return { p: n ? ge / (1 << n) : 1, n, wPlus };
}

export type Decision = 'd1' | 'd2' | 'd3';
/** The windows each decision needs, on every solid unit (READOUT-FREEZE.md, AMENDMENT2, "One unreadable face"). */
export const DECISION_WINDOWS: Record<Decision, string[]> = {
  d1: ['top/A', 'top/B', 'wall/AB'],
  d2: ['slope45/AB', 'wall/AB'],
  d3: ['top/A'],
};

export interface Scores {
  complete: boolean;
  /** units or windows still to reshoot */
  missing: string[];
  /** only in an incomplete run after the reshoots are stopped: each decision left out, with its unreadable windows */
  notScored?: Partial<Record<Decision, string[]>>;
  d1?: {
    errors: number[];
    medianError: number;
    accuracyPass: boolean;
    gains: number[];
    medianGain: number;
    p: number;
    continuityPass: boolean;
    perTargetClaims: boolean[];
  } & ReturnType<typeof repeatability>;
  d2?: {
    rule: number;
    engine: number;
    winner: 'rule' | 'engine';
    tiedWithinMDE: boolean;
  };
  d3?: {
    ad: number;
    tenDeg: number;
    winner: 'ad' | 'tenDeg';
    tiedWithinMDE: boolean;
  };
  /** D4, descriptive: dE00 of the thin roof's B top from the solid unit of the same recipe */
  d4?: number;
}

const labOf = (m: Record<string, WindowMeasure>, id: string): Lab | undefined =>
  m[id]?.lab;

/**
 * Score D1-D3 over the solid units (design §5). D1 accuracy: median dE00(frozen S top, measured B top) <= 5.
 * D1 continuity: one-sided Wilcoxon p <= 0.05 on d_i = dE(top A, wall) - dE(top B, wall). D2: the rule (45 degree face =
 * wall, predicted difference 0) against the engine's predicted 45-to-wall difference, each scored by the median
 * |predicted - measured| difference; D3: the AD top against the 10 degree entry on the half A tops, each by the median
 * dE00 to the measured A top. For D2 and D3 a difference between the medians under the pooled MDE keeps the incumbent
 * (the rule; the 10 degree entry, the app's current preview).
 * With a window missing, nothing is computed unless `reshootsStopped` (AMENDMENT2: the reshoots are stopped before any
 * error is computed); then each decision whose own windows are complete on all solid units is scored.
 */
export function scoreTops(
  geom: TopsGeometry,
  m: Record<string, WindowMeasure>,
  preds: UnitPrediction[],
  k = K_CAPTURES,
  reshootsStopped = false,
): Scores {
  const solid = geom.units.filter((u) => !u.thin);
  const missing: string[] = [];
  for (const u of solid)
    for (const w of ['top/A', 'top/B', 'wall/AB', 'slope45/AB'])
      if (!labOf(m, `${u.id}/${w}`)) missing.push(`${u.id}/${w}`);
  const pred = (u: UnitGeom) => {
    const p = preds.find((q) => q.label === u.label);
    if (!p) throw new Error(`no frozen prediction for ${u.label}`);
    return p;
  };
  if (missing.length && !reshootsStopped) return { complete: false, missing };
  const notScored: Partial<Record<Decision, string[]>> = {};
  for (const [d, windows] of Object.entries(DECISION_WINDOWS)) {
    const lost = missing.filter((id) =>
      windows.includes(id.slice(id.indexOf('/') + 1)),
    );
    if (lost.length) notScored[d as Decision] = lost;
  }
  const rep = repeatability(k, solid.length);
  const L = (id: string) => labOf(m, id)!;
  const d1 = (): Scores['d1'] => {
    const errors = solid.map((u) =>
      deltaE00(linToLab(pred(u).Stop_ad), L(`${u.id}/top/B`)),
    );
    const gains = solid.map(
      (u) =>
        deltaE00(L(`${u.id}/top/A`), L(`${u.id}/wall/AB`)) -
        deltaE00(L(`${u.id}/top/B`), L(`${u.id}/wall/AB`)),
    );
    const w = wilcoxonOneSided(gains);
    const medianGain = median(gains);
    const medError = median(errors);
    return {
      ...rep,
      errors,
      medianError: medError,
      accuracyPass: medError <= D1_ACCURACY_GATE,
      gains,
      medianGain,
      p: w.p,
      continuityPass: w.p <= GUARD_ALPHA,
      perTargetClaims: gains.map((g) => g > rep.perTargetMDE),
    };
  };
  const d2 = (): Scores['d2'] => {
    const ruleErr = median(
      solid.map((u) =>
        Math.abs(0 - deltaE00(L(`${u.id}/slope45/AB`), L(`${u.id}/wall/AB`))),
      ),
    );
    const engErr = median(
      solid.map((u) =>
        Math.abs(
          deltaE00(linToLab(pred(u).R45_mc), linToLab(pred(u).wall_app)) -
            deltaE00(L(`${u.id}/slope45/AB`), L(`${u.id}/wall/AB`)),
        ),
      ),
    );
    const tie2 = Math.abs(ruleErr - engErr) < rep.pooledMDE;
    return {
      rule: ruleErr,
      engine: engErr,
      winner: !tie2 && engErr < ruleErr ? 'engine' : 'rule',
      tiedWithinMDE: tie2,
    };
  };
  const d3 = (): Scores['d3'] => {
    const adErr = median(
      solid.map((u) => deltaE00(linToLab(pred(u).Rtop_ad), L(`${u.id}/top/A`))),
    );
    const tenErr = median(
      solid.map((u) =>
        deltaE00(linToLab(pred(u).Rtop_app), L(`${u.id}/top/A`)),
      ),
    );
    const tie3 = Math.abs(adErr - tenErr) < rep.pooledMDE;
    return {
      ad: adErr,
      tenDeg: tenErr,
      winner: !tie3 && adErr < tenErr ? 'ad' : 'tenDeg',
      tiedWithinMDE: tie3,
    };
  };
  const thin = geom.units.find((u) => u.thin);
  const twin =
    thin && solid.find((u) => u.label === thin.label.replace(' thin', ''));
  return {
    complete: !missing.length,
    missing,
    ...(missing.length ? { notScored } : {}),
    ...(notScored.d1 ? {} : { d1: d1() }),
    ...(notScored.d2 ? {} : { d2: d2() }),
    ...(notScored.d3 ? {} : { d3: d3() }),
    d4:
      thin &&
      twin &&
      labOf(m, `${thin.id}/top/B`) &&
      labOf(m, `${twin.id}/top/B`)
        ? deltaE00(L(`${thin.id}/top/B`), L(`${twin.id}/top/B`))
        : undefined,
  };
}
