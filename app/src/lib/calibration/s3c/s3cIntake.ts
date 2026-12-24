// Stage 3C job 1: coupon intake (design `project/research/s3c-transparency-design-2026-12-17.md` sections 2 and 3,
// pre-registration DRAFT `project/research/s3c-prereg-draft-2026-12-18.md` sections 2, 4.1 and 5). Photos plus per-photo
// clicks in, `measurements.json` out. Predictor-free: no light-model, set or filament module is imported, so what is read
// here can never depend on a prediction.
//
// Reads, per coupon: the reflected value over K and over W (each from two placements), the backlit transmittance T per
// channel (two placements), and the empty-window diffuser reflectance r_d (frame 4), with the duplicate pairs' repeat
// scatter. Per photo the user clicks, twice, the four corners of each face (a coupon's top face, the mask, a bare K and W
// reference region, the optional grey card); one homography per face (the clicked mean) places the windows, as in the tops
// readout (`tops/topsReadout.ts`, reused: `fitFace`, `windowQuad`, `windowCornerU`). Every window passes the card
// pipeline's guards (G3 containment with the click uncertainty, G4 homogeneity, G5 clipping, `v3/windowGuards.ts`); a window
// that fails is RESHOT, never substituted. Reserved coupons are not read unless the intake is unlocked with the commit of
// their frozen predictions.
import { BACK_K } from '../../lightmodel/v2/opacity';
import { deltaE00, linToLab, srgbToLinear, type RGB } from '../../color';
import { PIX_CORR, containment, containmentZ, insetPx } from '../guards';
import {
  diagnoseBands,
  normalizeLin,
  relativeToRefs,
  type ImageLike,
} from '../measure';
import { quadPixels } from '../v3/sample';
import { windowGuards } from '../v3/windowGuards';
import {
  fitFace,
  windowCornerU,
  windowQuad,
  type FaceClicks,
} from '../tops/topsReadout';
import type { WinRect } from '../tops/topsGeometry';

export const INTAKE_VERSION = 's3c-intake-v1';
export const MANIFEST_SCHEMA = 's3c-intake-manifest-v1';
export const MEASUREMENTS_SCHEMA = 's3c-job1-measurements-v1';

/** Side of the measured window of a coupon and of a mask window, mm (design section 2: the central 8 x 8 mm). */
export const MEASURE_MM = 8;
/** The W board's recorded reflectance (opacity.ts BACK_W, a convention, prereg section 2); not imported (predictor-free). */
export const R_W_CONVENTION = 0.85;
/** The K board's recorded reflectance (opacity.ts BACK_K, a convention); the stray-light check is the excess above it. */
export const R_K_CONVENTION = BACK_K;
/** Reflectance of the neutral grey card's field. */
export const GREY_CARD = 0.18;

/** Capture requirements of the design (section 3 table and frame 4). */
export const LIMITS = {
  openMin: 0.5,
  openMax: 0.85,
  drift: 0.03,
  ambient: 0.05,
  blocked: 0.005,
  nonUniform: 0.02,
  /** the floor of T: this many standard errors of the dark window mean, over the open span */
  floorSd: 3,
} as const;

/**
 * Frame 4 stray-light limit, derived (amendment of Dec 21 2026; prereg draft section 4.1 and 5.4, design frame 4).
 * Veiling glare is an additive offset V on every reading of the frame (ISO 18844 model). With v = V / (k r_W), k the
 * lighting gain, the K board's excess over its own reflectance is e = kRatio - rho_K = v (1 - rho_K) / (1 + v), and the
 * one-point r_d = ratio r_W is biased by d_rd = e (r_W - r_d) / (1 - rho_K). Predictor-free sensitivity bound of the
 * backlit transmittance: dT/dr_d <= 1 / (4 (1 - r_d)). The bias budget is b_max = Delta_T - MDE_T (the project MDE rule,
 * z0.95 + z0.80), so the limit on the excess, per channel, is
 *   e_max(r_d,c) = 4 b_max (1 - rho_K) (1 - r_d,c) / |r_W - r_d,c|,   rho_K = r_K / r_W.
 * Assumptions: glare at the window equals glare at the K board (checked by the mask's solid patch, same black, which
 * counts through e = max(e_Kboard, e_mask)); the true r_K is at least the recorded 0.022 (a lighter board would hide
 * glare, so e is a lower bound only when r_K is under-recorded); r_d is interpolated inside the fit ranges.
 * PROVISIONAL inputs: DELTA_T_MIN is the smallest between-cell separation of the cancel check (B0/BF,
 * `project/research/pre-freeze-cancel-check.md`) and MDE_T_PRIOR a prior on the T repeat MDE; the freeze replaces Delta_T
 * with the H2 reserved-tile prediction separation (predictions only, no data).
 */
export const DELTA_T_MIN = 0.067;
export const MDE_T_PRIOR = 0.025;
export const B_MAX = DELTA_T_MIN - MDE_T_PRIOR;

/** The limit on the K board's excess for a diffuser reflectance r_d (one channel); Infinity when r_d = r_W. */
export function kStrayLimit(rd: number, bMax: number = B_MAX): number {
  const dr = Math.abs(R_W_CONVENTION - rd);
  if (dr === 0) return Infinity;
  const rhoK = R_K_CONVENTION / R_W_CONVENTION;
  return (4 * bMax * (1 - rhoK) * (1 - rd)) / dr;
}

// ---- layout (from assignment.json) -------------------------------------------------------------------------------------

export interface LayoutCoupon {
  name: string;
  material: string;
  kind: 'tile' | 'fin';
  role: 'fit' | 'reserved' | 'diagnostic';
  thicknessMm: number;
  /** the tile's side in the photo plane, mm */
  sideMm: number;
}
export interface Layout {
  coupons: LayoutCoupon[];
  mask: {
    sizeMm: [number, number];
    windowMm: number;
    centresX: number[];
    centresY: number[];
  };
}

interface AssignmentItem {
  name: string;
  material: string;
  kind: string;
  role: string;
  thickness_mm: number;
  size_mm: number[];
  windows_mm?: number;
  windowCentresX?: number[];
  windowCentresY?: number[];
}
export function layoutFromAssignment(json: {
  plates: { plate: string; items: AssignmentItem[] }[];
}): Layout {
  const items = json.plates.flatMap((p) => p.items);
  const mask = items.find((i) => i.kind === 'mask');
  if (!mask?.windowCentresX || !mask.windowCentresY || !mask.windows_mm)
    throw new Error('layout: assignment has no mask with windows');
  return {
    coupons: items
      .filter((i) => i.kind === 'tile' || i.kind === 'fin')
      .map((i) => ({
        name: i.name,
        material: i.material,
        kind: i.kind as 'tile' | 'fin',
        role: i.role as LayoutCoupon['role'],
        thicknessMm: i.thickness_mm,
        sideMm: i.size_mm[0],
      })),
    mask: {
      sizeMm: [mask.size_mm[0], mask.size_mm[1]],
      windowMm: mask.windows_mm,
      centresX: mask.windowCentresX,
      centresY: mask.windowCentresY,
    },
  };
}

/** Window i (row-major over the 3 x 3 pitch grid) of the mask: its centre, mm in the mask's frame. */
export function maskWindowCentre(l: Layout, i: number): [number, number] {
  const nx = l.mask.centresX.length;
  return [l.mask.centresX[i % nx], l.mask.centresY[Math.floor(i / nx)]];
}
/** The blocked patch: the middle of the gap between the first two windows in x and y (solid mask, flare check). */
export function blockedCentre(l: Layout): [number, number] {
  return [
    (l.mask.centresX[0] + l.mask.centresX[1]) / 2,
    (l.mask.centresY[0] + l.mask.centresY[1]) / 2,
  ];
}

// ---- manifest ------------------------------------------------------------------------------------------------------

export type FrameKind =
  'reflected' | 'open' | 'dark' | 'samples' | 'rdFront' | 'rdDark';

export interface PhotoSpec {
  id: string;
  /** file name inside the photo folder (the intake of a folder reads it; a rehearsal supplies images directly) */
  file: string;
  frame: FrameKind;
  /** sample group and placement repeat (1 or 2): reflected, samples and dark frames */
  group?: string;
  repeat?: number;
  /** rdFront: 1 for the first shooting, 2 after a stray-light reshoot (a second failure is flagged, not blocked) */
  attempt?: number;
  /** reflected frames: the board the coupons lie on */
  over?: 'K' | 'W';
  /** samples and dark frames: mask window index (0..8, row-major) to coupon name, or 'open' for the control */
  placement?: Record<string, string>;
  /** face key to the two click sets: `coupon:<name>`, `mask`, `ref:K`, `ref:W`, `grey` */
  clicks: Record<string, FaceClicks>;
}
export interface Manifest {
  schema: typeof MANIFEST_SCHEMA;
  /** true only for a synthetic rehearsal: the real path refuses it */
  rehearsal: boolean;
  /** linear black level of the camera, per channel (default 0: the decoded RAW is black-subtracted) */
  blackLevel?: RGB;
  /** mask window used for frame 4 (default 4, the centre) */
  rdWindow?: number;
  photos: PhotoSpec[];
}

// ---- guarded window reads ------------------------------------------------------------------------------------------

export interface Rect {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}
const asWin = (r: Rect): WinRect => ({
  id: 's3c',
  element: 's3c',
  face: 'top',
  half: 'AB',
  ...r,
});

export interface WinRead {
  key: string;
  ok: boolean;
  /** why the window must be reshot (empty when ok) */
  reasons: string[];
  raw?: RGB;
  /** pixel standard error of the mean, linear */
  se?: RGB;
  n?: number;
  /** the window's four quadrant means (u0v0, u1v0, u1v1, u0v1 order), when asked */
  quadrants?: RGB[];
}

function meanLin(px: ReturnType<typeof quadPixels>): { mean: RGB; se: RGB } {
  const n = px.n;
  const mean: RGB = [0, 0, 0];
  const se: RGB = [0, 0, 0];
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
    se[c] = Math.sqrt(
      Math.max(0, q / n - mean[c] ** 2) / Math.max(1, n / PIX_CORR),
    );
  }
  return { mean, se };
}

/**
 * Read the windows of one face. `mode` 'full' applies G3, G4 and G5; 'light' (a dark frame, where homogeneity of noise is
 * not a question) applies G3 and G5. A missing or degenerate click set fails every window of the face.
 */
export function readFaceWindows(
  image: ImageLike,
  clicks: FaceClicks | undefined,
  uLen: number,
  vLen: number,
  wins: { key: string; rect: Rect }[],
  nWin: number,
  mode: 'full' | 'light' = 'full',
  quadrants = false,
): WinRead[] {
  const fail = (key: string, why: string): WinRead => ({
    key,
    ok: false,
    reasons: [why],
  });
  if (!clicks) return wins.map((w) => fail(w.key, 'face not clicked'));
  const fit = fitFace(uLen, vLen, clicks);
  if (!fit) return wins.map((w) => fail(w.key, 'degenerate corners'));
  const z = containmentZ(nWin);
  return wins.map(({ key, rect }) => {
    const r: WinRead = { key, ok: false, reasons: [] };
    const w = asWin(rect);
    const quad = windowQuad(fit, w);
    const inset = Math.min(...quad.map((p) => insetPx(fit.mean, p)));
    const g3 = containment(inset, windowCornerU(fit, w, clicks), z);
    if (!g3.pass)
      r.reasons.push('G3: window plus click uncertainty leaves the face');
    const px = quadPixels(image, quad, true);
    if (px.n === 0) {
      r.reasons.push('window has no pixels');
    } else {
      const g = windowGuards(px, quad, nWin);
      if (mode === 'full' && !g.g4.pass)
        r.reasons.push(
          'G4: window not homogeneous (glare, shadow edge or straddle)',
        );
      if (!g.g5.pass) r.reasons.push('G5: window clipped');
      const s = meanLin(px);
      r.raw = s.mean;
      r.se = s.se;
      r.n = px.n;
      if (quadrants) {
        const um = (rect.u0 + rect.u1) / 2,
          vm = (rect.v0 + rect.v1) / 2;
        r.quadrants = [
          { u0: rect.u0, u1: um, v0: rect.v0, v1: vm },
          { u0: um, u1: rect.u1, v0: rect.v0, v1: vm },
          { u0: um, u1: rect.u1, v0: vm, v1: rect.v1 },
          { u0: rect.u0, u1: um, v0: vm, v1: rect.v1 },
        ].map(
          (q) =>
            meanLin(quadPixels(image, windowQuad(fit, asWin(q)), true)).mean,
        );
      }
    }
    r.ok = r.reasons.length === 0;
    return r;
  });
}

const centred = (cx: number, cy: number, w: number): Rect => ({
  u0: cx - w / 2,
  u1: cx + w / 2,
  v0: cy - w / 2,
  v1: cy + w / 2,
});
/** A clicked reference region (bare K, bare W, grey card) is a unit face; its measured window is the inner 60 % (the inset must cover the click uncertainty, G3). */
const REF_RECT: Rect = { u0: 0.2, u1: 0.8, v0: 0.2, v1: 0.8 };

// ---- reflected photos ----------------------------------------------------------------------------------------------

export interface CouponReflected {
  name: string;
  /** raw window mean, reference-relative value and its model-scale linear value */
  raw: RGB;
  rel: RGB;
  lin: RGB;
  seLin: RGB;
}
export interface ReflectedRead {
  photoId: string;
  over: 'K' | 'W';
  group: string;
  repeat: number;
  coupons: Record<string, CouponReflected>;
  /** `${photo}/${face}` to the first reason: faces to reshoot */
  reshoot: Record<string, string>;
  /** the bare K, W and grey readings of this frame (linear raw) */
  refs?: { K: RGB; W: RGB; grey?: RGB };
}

const couponByName = (l: Layout, name: string): LayoutCoupon => {
  const c = l.coupons.find((x) => x.name === name);
  if (!c) throw new Error(`manifest names an unknown coupon: ${name}`);
  return c;
};

export function readReflected(
  spec: PhotoSpec,
  image: ImageLike,
  layout: Layout,
  extract: (c: LayoutCoupon) => boolean,
): ReflectedRead {
  if (!spec.over || !spec.group || spec.repeat === undefined)
    throw new Error(
      `${spec.id}: a reflected photo needs over, group and repeat`,
    );
  const out: ReflectedRead = {
    photoId: spec.id,
    over: spec.over,
    group: spec.group,
    repeat: spec.repeat,
    coupons: {},
    reshoot: {},
  };
  const keys = Object.keys(spec.clicks);
  const coupons = keys
    .filter((k) => k.startsWith('coupon:'))
    .map((k) => ({ key: k, c: couponByName(layout, k.slice(7)) }))
    .filter(({ c }) => c.kind === 'tile' && extract(c));
  const refKeys = ['ref:K', 'ref:W', ...(spec.clicks.grey ? ['grey'] : [])];
  const nWin = coupons.length + refKeys.length;
  const fail = (key: string, why: string) => {
    out.reshoot[`${spec.id}/${key}`] ??= why;
  };
  const refRead = new Map<string, WinRead>();
  for (const k of refKeys) {
    const r = readFaceWindows(
      image,
      spec.clicks[k],
      1,
      1,
      [{ key: k, rect: REF_RECT }],
      nWin,
    )[0];
    refRead.set(k, r);
    if (!r.ok) fail(k, r.reasons[0]);
  }
  const K = refRead.get('ref:K')!,
    W = refRead.get('ref:W')!;
  let anchors: { white: RGB; black: RGB } | undefined;
  if (K.ok && W.ok) {
    const flaw = diagnoseBands(K.raw!, W.raw!);
    if (flaw) {
      fail('ref:K', `reference regions: ${flaw.text}`);
      fail('ref:W', `reference regions: ${flaw.text}`);
    } else anchors = { white: W.raw!, black: K.raw! };
  }
  if (K.ok && W.ok)
    out.refs = {
      K: K.raw!,
      W: W.raw!,
      ...(refRead.get('grey')?.ok ? { grey: refRead.get('grey')!.raw! } : {}),
    };
  for (const { key, c } of coupons) {
    const r = readFaceWindows(
      image,
      spec.clicks[key],
      c.sideMm,
      c.sideMm,
      [{ key, rect: centred(c.sideMm / 2, c.sideMm / 2, MEASURE_MM) }],
      nWin,
    )[0];
    if (!r.ok) {
      fail(key, r.reasons[0]);
      continue;
    }
    if (!anchors) {
      fail(key, 'reference regions unreadable (K or W)');
      continue;
    }
    out.coupons[c.name] = {
      name: c.name,
      raw: r.raw!,
      rel: relativeToRefs(r.raw!, 'kw', anchors),
      lin: normalizeLin(r.raw!, 'kw', anchors),
      seLin: r.se!.map(
        (s, k) => s / (anchors.white[k] - anchors.black[k]),
      ) as RGB,
    };
  }
  return out;
}

// ---- mask photos (open, dark, samples, frame 4) ----------------------------------------------------------------------

export interface MaskRead {
  photoId: string;
  frame: FrameKind;
  group?: string;
  repeat?: number;
  /** window index to its read (the windows asked for) */
  windows: Record<number, WinRead>;
  blocked?: WinRead;
  reshoot: Record<string, string>;
}

/** Read the listed mask windows (and the blocked patch) of one photo. */
export function readMask(
  spec: PhotoSpec,
  image: ImageLike,
  layout: Layout,
  windows: number[],
  opts: { blocked: boolean; mode: 'full' | 'light'; quadrants: boolean },
): MaskRead {
  const wins = windows.map((i) => {
    const [cx, cy] = maskWindowCentre(layout, i);
    return { key: `w${i}`, rect: centred(cx, cy, MEASURE_MM) };
  });
  if (opts.blocked) {
    const [bx, by] = blockedCentre(layout);
    wins.push({ key: 'blocked', rect: centred(bx, by, MEASURE_MM) });
  }
  const reads = readFaceWindows(
    image,
    spec.clicks.mask,
    layout.mask.sizeMm[0],
    layout.mask.sizeMm[1],
    wins,
    wins.length,
    opts.mode,
    opts.quadrants,
  );
  const out: MaskRead = {
    photoId: spec.id,
    frame: spec.frame,
    group: spec.group,
    repeat: spec.repeat,
    windows: {},
    reshoot: {},
  };
  reads.forEach((r) => {
    if (r.key === 'blocked') out.blocked = r;
    else out.windows[Number(r.key.slice(1))] = r;
    if (!r.ok) out.reshoot[`${spec.id}/${r.key}`] = r.reasons[0];
  });
  return out;
}

// ---- transmission --------------------------------------------------------------------------------------------------

export interface CheckResult {
  id: string;
  photo: string;
  pass: boolean;
  value: number;
  limit: string;
  /** what the owner does when it fails */
  otherwise: string;
}
export interface TransmissionRead {
  coupon: string;
  group: string;
  repeat: number;
  window: number;
  /** T per channel; null: below the floor (reported as such, never as a value) */
  T: (number | null)[];
  /** the drift factor of the frame, per channel */
  drift: RGB;
  floor: RGB;
}

const mean3 = (v: RGB[]): RGB =>
  [0, 1, 2].map((c) => v.reduce((a, x) => a + x[c], 0) / v.length) as RGB;
const rgbMax = (v: RGB) => Math.max(v[0], v[1], v[2]);

export interface TransmissionInput {
  open: MaskRead[];
  /** by `${group}#${repeat}` */
  samples: Map<string, MaskRead>;
  darks: Map<string, MaskRead>;
  placements: Map<string, Record<string, string>>;
  blackLevel: RGB;
}

/**
 * T_ic = (S_ic - D_ic) / (O_ic - D_ic) / d_c (design section 3), d_c the drift of the frame's open control. Every capture
 * requirement of the design table is evaluated; a failed one makes that frame's coupons a reshoot (no T), never a
 * substitution. An unreadable window of the open flat field, the dark or the sample frame is a reshoot of the frame.
 */
export function transmission(
  inp: TransmissionInput,
  layout: Layout,
  extract: (c: LayoutCoupon) => boolean,
): {
  reads: TransmissionRead[];
  checks: CheckResult[];
  reshoot: Record<string, string>;
} {
  const reads: TransmissionRead[] = [];
  const checks: CheckResult[] = [];
  const reshoot: Record<string, string> = {};
  // open flat field: the mean over the open photos, per window
  const oOf = (
    i: number,
  ): { O: RGB; nonUniform: number; photo: string } | undefined => {
    const rs = inp.open
      .map((m) => ({ m, w: m.windows[i] }))
      .filter((x) => x.w?.ok);
    if (rs.length === 0) return undefined;
    const quads = rs.flatMap((x) => x.w.quadrants ?? []);
    const nu = quads.length
      ? Math.max(
          ...[0, 1, 2].map((c) => {
            const q = quads.map((v) => v[c]);
            const m = q.reduce((a, b) => a + b, 0) / q.length;
            return (Math.max(...q) - Math.min(...q)) / m;
          }),
        )
      : 0;
    return {
      O: mean3(rs.map((x) => x.w.raw!)),
      nonUniform: nu,
      photo: rs[0].m.photoId,
    };
  };
  for (const [key, S] of inp.samples) {
    const D = inp.darks.get(key);
    const placement = inp.placements.get(key) ?? {};
    const fail = (k: string, why: string) => {
      reshoot[`${S.photoId}/${k}`] ??= why;
    };
    for (const [k, why] of Object.entries(S.reshoot)) reshoot[k] ??= why;
    if (!D) {
      fail(
        'dark',
        `no dark frame for ${key}: shoot it with the coupons in place`,
      );
      continue;
    }
    for (const [k, why] of Object.entries(D.reshoot)) reshoot[k] ??= why;
    const entries = Object.entries(placement).map(([w, name]) => ({
      i: Number(w),
      name,
    }));
    const controls = entries.filter((e) => e.name === 'open').map((e) => e.i);
    if (controls.length === 0) {
      fail('control', 'no open control window in this frame');
      continue;
    }
    const ratio = (
      i: number,
    ): { t: RGB; O: RGB; Dk: RGB; se: RGB } | undefined => {
      const s = S.windows[i],
        d = D.windows[i],
        o = oOf(i);
      if (!s?.ok || !d?.ok || !o) return undefined;
      const t = [0, 1, 2].map(
        (c) => (s.raw![c] - d.raw![c]) / (o.O[c] - d.raw![c]),
      ) as RGB;
      return { t, O: o.O, Dk: d.raw!, se: d.se! };
    };
    // drift of the frame: mean over the open controls
    const ctrl = controls.map(ratio);
    if (ctrl.some((x) => !x)) {
      fail('control', 'open control unreadable (guard or missing flat field)');
      continue;
    }
    const drift = mean3(ctrl.map((x) => x!.t));
    const driftErr = Math.max(...drift.map((d) => Math.abs(d - 1)));
    const driftPass = driftErr <= LIMITS.drift;
    checks.push({
      id: 'drift',
      photo: S.photoId,
      pass: driftPass,
      value: driftErr,
      limit: `<= ${LIMITS.drift}`,
      otherwise: 'reshoot',
    });
    if (!driftPass)
      fail(
        'drift',
        `drift |d - 1| = ${driftErr.toFixed(3)} above ${LIMITS.drift}`,
      );
    // blocked region (flare), against the mean open of the control windows
    if (S.blocked?.ok && D.blocked?.ok && controls.length) {
      const o = ctrl[0]!.O;
      const blk = Math.max(
        ...[0, 1, 2].map(
          (c) =>
            (S.blocked!.raw![c] - D.blocked!.raw![c]) /
            (o[c] - D.blocked!.raw![c]),
        ),
      );
      const pass = blk <= LIMITS.blocked;
      checks.push({
        id: 'blocked',
        photo: S.photoId,
        pass,
        value: blk,
        limit: `<= ${LIMITS.blocked}`,
        otherwise: 'flare too high: shield and reshoot',
      });
      if (!pass) fail('blocked', 'flare: blocked region above 0.5 % of open');
    } else fail('blocked', 'blocked patch unreadable');
    for (const { i, name } of entries) {
      if (name === 'open') continue;
      const c = couponByName(layout, name);
      if (c.kind !== 'tile' || !extract(c)) continue;
      const wkey = `w${i}`;
      const r = ratio(i);
      if (!r) {
        fail(wkey, `window ${i}: unreadable (guard or missing flat field)`);
        continue;
      }
      const o = oOf(i)!;
      const span = [0, 1, 2].map((k) => r.O[k] - r.Dk[k]) as RGB;
      // capture requirements of this window
      const req: CheckResult[] = [
        {
          id: 'open-level',
          photo: o.photo,
          pass: rgbMax(r.O) >= LIMITS.openMin && rgbMax(r.O) <= LIMITS.openMax,
          value: rgbMax(r.O),
          limit: `${LIMITS.openMin} to ${LIMITS.openMax} of full scale`,
          otherwise: 'reshoot',
        },
        {
          id: 'ambient',
          photo: S.photoId,
          pass:
            Math.max(
              ...[0, 1, 2].map(
                (k) => (r.Dk[k] - inp.blackLevel[k]) / Math.max(1e-12, span[k]),
              ),
            ) <= LIMITS.ambient,
          value: Math.max(
            ...[0, 1, 2].map(
              (k) => (r.Dk[k] - inp.blackLevel[k]) / Math.max(1e-12, span[k]),
            ),
          ),
          limit: `<= ${LIMITS.ambient} of the open span`,
          otherwise: 'darken the room',
        },
        {
          id: 'non-uniformity',
          photo: o.photo,
          pass: o.nonUniform <= LIMITS.nonUniform,
          value: o.nonUniform,
          limit: `<= ${LIMITS.nonUniform}`,
          otherwise: 'use a more diffuse backlight',
        },
      ];
      checks.push(...req.map((x) => ({ ...x, photo: `${x.photo}/w${i}` })));
      const bad = req.find((x) => !x.pass);
      if (bad) {
        fail(
          wkey,
          `${bad.id}: ${bad.value.toFixed(3)} (${bad.limit}); ${bad.otherwise}`,
        );
        continue;
      }
      if (!driftPass) continue;
      const floor = [0, 1, 2].map(
        (k) => (LIMITS.floorSd * r.se[k]) / span[k],
      ) as RGB;
      const T = [0, 1, 2].map((k) => {
        const t = r.t[k] / drift[k];
        return t < floor[k] ? null : t;
      });
      reads.push({
        coupon: name,
        group: S.group!,
        repeat: S.repeat!,
        window: i,
        T,
        drift,
        floor,
      });
    }
  }
  return { reads, checks, reshoot };
}

// ---- frame 4: the diffuser's reflectance ----------------------------------------------------------------------------------

export interface DiffuserRead {
  /** r_d per channel: ratio x r_W */
  rd: RGB;
  ratio: RGB;
  /** the K board's reading above D4 over the W board's, and its excess over r_K / r_W (the stray light) */
  kRatio: number;
  kStray: number;
  /** the excess of the K board and of the mask's solid patch alone (mask: NaN when not read) */
  kStrayK: number;
  kStrayMask: number;
  /** the limit per channel at the measured r_d, the budget used, and whether kStray is within it in every channel */
  kStrayLimitC: RGB;
  bMax: number;
  kStrayPass: boolean;
  /** one-point r_d bias implied by kStray (d_rd = e (r_W - r_d) / (1 - rho_K)), per channel */
  rdBias: RGB;
  /** two-point r_d = r_K + (S_d - S_K) / (S_W - S_K) (r_W - r_K): glare-free under the additive model */
  rdTwoPoint: RGB;
  /** set (not blocking) when the limit was exceeded on the second try, or the budget b_max is not positive */
  kStrayFlag?: string;
  /** relative standard uncertainty of r_d per channel, when sigma_rel is given */
  sigmaRd?: RGB;
  /** r_W from the grey card (r_W^gc) and the Type B half-width, per channel; absent without a grey card */
  rWGrey?: RGB;
  uRW?: RGB;
  /** with no grey card r_d is unanchored (prereg section 8, item 8) */
  unanchored: boolean;
}

/** Frame 4: ratio_c = (S_win - D4) / (S_W - D4), r_d = ratio r_W (design :161-167, prereg section 2 and 5.4). */
export function diffuserReflectance(
  front: { win: RGB; W: RGB; K: RGB; mask?: RGB; grey?: RGB },
  dark: { win: RGB; W: RGB; K: RGB; mask?: RGB; grey?: RGB },
  sigmaRel: RGB | undefined,
  bMax: number = B_MAX,
): DiffuserRead {
  const ratio = [0, 1, 2].map(
    (c) => (front.win[c] - dark.win[c]) / (front.W[c] - dark.W[c]),
  ) as RGB;
  const ratioOf = (x: RGB, dx: RGB) =>
    Math.max(
      ...[0, 1, 2].map((c) => (x[c] - dx[c]) / (front.W[c] - dark.W[c])),
    );
  const rhoK = R_K_CONVENTION / R_W_CONVENTION;
  const kRatio = ratioOf(front.K, dark.K);
  const kStrayK = kRatio - rhoK;
  const kStrayMask =
    front.mask && dark.mask
      ? ratioOf(front.mask, dark.mask) - rhoK
      : Number.NaN;
  const kStray = Number.isNaN(kStrayMask)
    ? kStrayK
    : Math.max(kStrayK, kStrayMask);
  const rd = ratio.map((x) => x * R_W_CONVENTION) as RGB;
  const limit = rd.map((r) => kStrayLimit(r, bMax)) as RGB;
  const out: DiffuserRead = {
    rd,
    ratio,
    kRatio,
    kStray,
    kStrayK,
    kStrayMask,
    kStrayLimitC: limit,
    bMax,
    kStrayPass: limit.every((l) => kStray <= l),
    rdBias: rd.map((r) => (kStray * (R_W_CONVENTION - r)) / (1 - rhoK)) as RGB,
    rdTwoPoint: [0, 1, 2].map((c) => {
      const sW = front.W[c] - dark.W[c];
      const sK = front.K[c] - dark.K[c];
      const sd = front.win[c] - dark.win[c];
      return (
        R_K_CONVENTION +
        ((sd - sK) / (sW - sK)) * (R_W_CONVENTION - R_K_CONVENTION)
      );
    }) as RGB,
    unanchored: !front.grey,
  };
  let uRel: RGB = [0, 0, 0];
  if (front.grey && dark.grey) {
    const gc = [0, 1, 2].map(
      (c) =>
        (GREY_CARD * (front.W[c] - dark.W[c])) /
        (front.grey![c] - dark.grey![c]),
    ) as RGB;
    out.rWGrey = gc;
    // Type B, rectangular (JCGM 100:2008 4.3.7): half-width |r_W^gc - r_W|, u = a / sqrt 3
    out.uRW = gc.map((g) => Math.abs(g - R_W_CONVENTION) / Math.sqrt(3)) as RGB;
    uRel = out.uRW.map((u) => u / R_W_CONVENTION) as RGB;
  }
  if (sigmaRel)
    out.sigmaRd = rd.map(
      (r, c) => r * Math.hypot(Math.SQRT2 * sigmaRel[c], uRel[c]),
    ) as RGB;
  return out;
}

// ---- duplicates and repeat scatter ---------------------------------------------------------------------------------------

/** Pooled within-pair sd of duplicates: sqrt(sum (a - b)^2 / (2 N)), per channel; pairs with a missing side are skipped. */
export function pooledRepeatSd(pairs: [RGB, RGB][]): RGB {
  const n = pairs.length;
  if (n === 0) return [NaN, NaN, NaN];
  return [0, 1, 2].map((c) =>
    Math.sqrt(pairs.reduce((s, [a, b]) => s + (a[c] - b[c]) ** 2, 0) / (2 * n)),
  ) as RGB;
}
/** Pooled relative repeat scatter: sqrt(mean over pairs of ((a - b) / mean)^2 / 2), per channel. */
export function pooledRelativeSd(pairs: [RGB, RGB][]): RGB {
  const n = pairs.length;
  if (n === 0) return [NaN, NaN, NaN];
  return [0, 1, 2].map((c) =>
    Math.sqrt(
      pairs.reduce(
        (s, [a, b]) => s + ((a[c] - b[c]) / ((a[c] + b[c]) / 2)) ** 2 / 2,
        0,
      ) / n,
    ),
  ) as RGB;
}
/** sigma_rep of a colour: sqrt(sum dE00(a, b)^2 / (2 N)) of the linear colours (prereg section 5.1). */
export function pooledRepeatDE(pairs: [RGB, RGB][]): number {
  if (pairs.length === 0) return NaN;
  return Math.sqrt(
    pairs.reduce(
      (s, [a, b]) => s + deltaE00(linToLab(a), linToLab(b)) ** 2,
      0,
    ) /
      (2 * pairs.length),
  );
}

export const luma = (v: RGB): number =>
  0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];

// ---- the whole intake ------------------------------------------------------------------------------------------------

export interface IntakeOptions {
  /** sha256 hex of each photo file by id (recorded, not computed here) */
  photoSha256?: Record<string, string>;
  /** the commit of the frozen predictions of the reserved coupons: without it reserved coupons are never read */
  reservedUnlock?: string;
  /** frame 4 budget inputs (default: the provisional DELTA_T_MIN and MDE_T_PRIOR) */
  deltaTMin?: number;
  mdeT?: number;
}

export interface CouponMeasurement {
  name: string;
  material: string;
  thicknessMm: number;
  role: LayoutCoupon['role'];
  /** 'reserved: locked' when the reserved regions are not extracted yet */
  status: 'read' | 'incomplete' | 'reserved: locked';
  reflected?: {
    over: Record<
      'K' | 'W',
      {
        repeats: { rel: RGB; lin: RGB; seLin: RGB }[];
        lin: RGB;
        rel: RGB;
      } | null
    >;
    /** contrast ratio Y_overK / Y_overW of the mean readings, and per repeat */
    CR: number | null;
    CRRepeats: number[];
  };
  backlit?: {
    repeats: { T: (number | null)[] }[];
    /** mean over the repeats; null per channel when any repeat is below the floor */
    T: (number | null)[];
  };
}

export interface Measurements {
  schema: typeof MEASUREMENTS_SCHEMA;
  intake: typeof INTAKE_VERSION;
  rehearsal: boolean;
  /** the photos' file hashes as given, and the reserved-unlock commit when used */
  photoSha256: Record<string, string>;
  reservedUnlock: string | null;
  complete: boolean;
  /** `${photo}/${face}` to the reason: everything to reshoot (nothing was substituted) */
  reshoot: Record<string, string>;
  problems: string[];
  coupons: CouponMeasurement[];
  rd: (DiffuserRead & { window: number }) | null;
  sigmaRep: {
    pairsRefl: number;
    pairsT: number;
    /** per channel, linear reference-relative value */
    reflRel: RGB;
    reflRelRelative: RGB;
    /** dE00 of the reflected colour */
    reflDE: number;
    T: RGB;
    CR: number | null;
  };
  checks: CheckResult[];
}

const key = (g: string, r: number) => `${g}#${r}`;

export function runIntake(
  manifest: Manifest,
  images: (spec: PhotoSpec) => ImageLike,
  layout: Layout,
  opts: IntakeOptions = {},
): Measurements {
  if (manifest.schema !== MANIFEST_SCHEMA)
    throw new Error(
      `manifest schema ${manifest.schema} is not ${MANIFEST_SCHEMA}`,
    );
  const unlocked = !!opts.reservedUnlock;
  const extract = (c: LayoutCoupon) =>
    c.kind === 'tile' && (c.role !== 'reserved' || unlocked);
  const problems: string[] = [];
  const reshoot: Record<string, string> = {};
  const merge = (r: Record<string, string>) => {
    for (const [k, v] of Object.entries(r)) reshoot[k] ??= v;
  };
  const blackLevel = manifest.blackLevel ?? [0, 0, 0];
  const photos = manifest.photos;
  const ids = new Set<string>();
  for (const p of photos) {
    if (ids.has(p.id)) problems.push(`duplicate photo id ${p.id}`);
    ids.add(p.id);
  }

  // reflected
  const refl: ReflectedRead[] = [];
  for (const p of photos.filter((x) => x.frame === 'reflected')) {
    const r = readReflected(p, images(p), layout, extract);
    merge(r.reshoot);
    refl.push(r);
  }
  // mask frames
  const allWin = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  const open: MaskRead[] = [];
  for (const p of photos.filter((x) => x.frame === 'open')) {
    const m = readMask(p, images(p), layout, allWin, {
      blocked: true,
      mode: 'full',
      quadrants: true,
    });
    merge(m.reshoot);
    open.push(m);
  }
  const samples = new Map<string, MaskRead>();
  const darks = new Map<string, MaskRead>();
  const placements = new Map<string, Record<string, string>>();
  for (const p of photos.filter(
    (x) => x.frame === 'samples' || x.frame === 'dark',
  )) {
    if (!p.group || p.repeat === undefined || !p.placement) {
      problems.push(
        `${p.id}: a ${p.frame} photo needs group, repeat and placement`,
      );
      continue;
    }
    const k = key(p.group, p.repeat);
    const wins = Object.entries(p.placement)
      .filter(
        ([, name]) => name === 'open' || extract(couponByName(layout, name)),
      )
      .map(([w]) => Number(w));
    const m = readMask(p, images(p), layout, wins, {
      blocked: true,
      mode: p.frame === 'dark' ? 'light' : 'full',
      quadrants: false,
    });
    (p.frame === 'dark' ? darks : samples).set(k, {
      ...m,
      group: p.group,
      repeat: p.repeat,
    });
    if (p.frame === 'samples') placements.set(k, p.placement);
    else if (!placements.has(k)) placements.set(k, p.placement);
  }
  const tr = transmission(
    { open, samples, darks, placements, blackLevel },
    layout,
    extract,
  );
  merge(tr.reshoot);

  // frame 4
  let rdOut: Measurements['rd'] = null;
  const front = photos.find((x) => x.frame === 'rdFront');
  const rdark = photos.find((x) => x.frame === 'rdDark');
  const rdWindow = manifest.rdWindow ?? 4;
  const bMax = (opts.deltaTMin ?? DELTA_T_MIN) - (opts.mdeT ?? MDE_T_PRIOR);
  const rdReads = (p: PhotoSpec) => {
    const image = images(p);
    const m = readMask(p, image, layout, [rdWindow], {
      blocked: true,
      mode: p.frame === 'rdDark' ? 'light' : 'full',
      quadrants: false,
    });
    const refKeys = ['ref:K', 'ref:W', ...(p.clicks.grey ? ['grey'] : [])];
    const refs = refKeys.map(
      (k) =>
        readFaceWindows(
          image,
          p.clicks[k],
          1,
          1,
          [{ key: k, rect: REF_RECT }],
          refKeys.length + 1,
          p.frame === 'rdDark' ? 'light' : 'full',
        )[0],
    );
    return { m, refs };
  };
  if (front && rdark) {
    const f = rdReads(front);
    // the dark frame may reuse the front frame's clicks (a fixed stand); its own clicks win when given
    const dspec = Object.keys(rdark.clicks).length
      ? rdark
      : { ...rdark, clicks: front.clicks };
    const d = rdReads(dspec);
    merge(f.m.reshoot);
    merge(d.m.reshoot);
    // the solid patch is a second black reading (Overture, as the K board); its excess joins the K board's
    const mk = f.m.blocked?.ok && d.m.blocked?.ok;
    for (const r of [...f.refs, ...d.refs])
      if (!r.ok) reshoot[`${front.id}/${r.key}`] ??= r.reasons[0];
    const w = f.m.windows[rdWindow],
      wd = d.m.windows[rdWindow];
    const pick = (rs: WinRead[], k: string) => rs.find((x) => x.key === k);
    const ok =
      w?.ok &&
      wd?.ok &&
      pick(f.refs, 'ref:K')?.ok &&
      pick(f.refs, 'ref:W')?.ok &&
      pick(d.refs, 'ref:K')?.ok &&
      pick(d.refs, 'ref:W')?.ok;
    if (ok) {
      const g = pick(f.refs, 'grey'),
        gd = pick(d.refs, 'grey');
      const flaw = diagnoseBands(
        pick(f.refs, 'ref:K')!.raw!,
        pick(f.refs, 'ref:W')!.raw!,
      );
      if (flaw) reshoot[`${front.id}/ref`] = `reference regions: ${flaw.text}`;
      rdOut = {
        window: rdWindow,
        ...diffuserReflectance(
          {
            win: w.raw!,
            W: pick(f.refs, 'ref:W')!.raw!,
            K: pick(f.refs, 'ref:K')!.raw!,
            ...(mk ? { mask: f.m.blocked!.raw! } : {}),
            ...(g?.ok ? { grey: g.raw! } : {}),
          },
          {
            win: wd.raw!,
            W: pick(d.refs, 'ref:W')!.raw!,
            K: pick(d.refs, 'ref:K')!.raw!,
            ...(mk ? { mask: d.m.blocked!.raw! } : {}),
            ...(gd?.ok ? { grey: gd.raw! } : {}),
          },
          undefined,
          bMax,
        ),
      };
      if (!rdOut.kStrayPass) {
        const lim = Math.min(...rdOut.kStrayLimitC);
        const pct = (x: number) => `${(x * 100).toFixed(1)} %`;
        if (bMax > 0 && (front.attempt ?? 1) < 2)
          reshoot[
            `${front.id}/ref:K`
          ] = `stray light: the black reference reads ${pct(rdOut.kStray)} of the white one above its own level, more than the ${pct(lim)} this check allows. Reshoot frame 4: shade the lamp or move it away from the diffuser, and clean the lens. Nothing needs reprinting.`;
        else
          rdOut.kStrayFlag = `stray light ${pct(rdOut.kStray)} is above the limit ${pct(lim)}${bMax > 0 ? ' on the second try' : ' (no error budget: the freeze separation does not exceed the repeat MDE)'}; the result is flagged "r_d-sensitive" when the chosen cell changes between r_d and its two-point value`;
      }
    }
  } else problems.push('frame 4 needs an rdFront and an rdDark photo');

  // per-coupon measurements and duplicates
  const out: CouponMeasurement[] = [];
  const reflPairs: [RGB, RGB][] = [];
  const crPairs: [number, number][] = [];
  const tPairs: [RGB, RGB][] = [];
  for (const c of layout.coupons.filter((x) => x.kind === 'tile')) {
    const base = {
      name: c.name,
      material: c.material,
      thicknessMm: c.thicknessMm,
      role: c.role,
    };
    if (!extract(c)) {
      out.push({ ...base, status: 'reserved: locked' });
      continue;
    }
    const m: CouponMeasurement = { ...base, status: 'read' };
    const over = { K: null, W: null } as NonNullable<
      CouponMeasurement['reflected']
    >['over'];
    const crRep: number[] = [];
    for (const b of ['K', 'W'] as const) {
      const rs = refl
        .filter((r) => r.over === b && r.coupons[c.name])
        .sort((x, y) => x.repeat - y.repeat);
      if (rs.length === 0) continue;
      const reps = rs.map((r) => ({
        rel: r.coupons[c.name].rel,
        lin: r.coupons[c.name].lin,
        seLin: r.coupons[c.name].seLin,
      }));
      over[b] = {
        repeats: reps,
        lin: mean3(reps.map((x) => x.lin)),
        rel: mean3(reps.map((x) => x.rel)),
      };
      if (reps.length === 2) reflPairs.push([reps[0].rel, reps[1].rel]);
    }
    if (over.K && over.W) {
      const n = Math.min(over.K.repeats.length, over.W.repeats.length);
      for (let i = 0; i < n; i++)
        crRep.push(luma(over.K.repeats[i].lin) / luma(over.W.repeats[i].lin));
      if (crRep.length === 2) crPairs.push([crRep[0], crRep[1]]);
    }
    m.reflected = {
      over,
      CR: over.K && over.W ? luma(over.K.lin) / luma(over.W.lin) : null,
      CRRepeats: crRep,
    };
    const ts = tr.reads
      .filter((t) => t.coupon === c.name)
      .sort((a, b) => a.repeat - b.repeat);
    if (ts.length) {
      m.backlit = {
        repeats: ts.map((t) => ({ T: t.T })),
        T: [0, 1, 2].map((k) =>
          ts.some((t) => t.T[k] === null)
            ? null
            : ts.reduce((a, t) => a + (t.T[k] as number), 0) / ts.length,
        ),
      };
      if (ts.length === 2 && ts.every((t) => t.T.every((v) => v !== null)))
        tPairs.push([ts[0].T as unknown as RGB, ts[1].T as unknown as RGB]);
    }
    if (
      !over.K ||
      !over.W ||
      !m.backlit ||
      over.K.repeats.length < 2 ||
      over.W.repeats.length < 2 ||
      m.backlit.repeats.length < 2
    )
      m.status = 'incomplete';
    out.push(m);
  }
  const sdRel = pooledRelativeSd(reflPairs);
  // frame 4's sigma now that the reflected repeats exist (prereg section 5.4: sqrt 2 sigma_rel, pooled over channels' own)
  if (front && rdark && rdOut && Number.isFinite(sdRel[0])) {
    const redo = rdOut;
    redo.sigmaRd = redo.rd.map(
      (r, c) =>
        r *
        Math.hypot(
          Math.SQRT2 * sdRel[c],
          redo.uRW ? redo.uRW[c] / R_W_CONVENTION : 0,
        ),
    ) as RGB;
  }
  const crSd =
    crPairs.length === 0
      ? null
      : Math.sqrt(
          crPairs.reduce((s, [a, b]) => s + (a - b) ** 2, 0) /
            (2 * crPairs.length),
        );
  const complete =
    Object.keys(reshoot).length === 0 &&
    problems.length === 0 &&
    out.every((c) => c.status !== 'incomplete') &&
    rdOut !== null;
  return {
    schema: MEASUREMENTS_SCHEMA,
    intake: INTAKE_VERSION,
    rehearsal: manifest.rehearsal,
    photoSha256: opts.photoSha256 ?? {},
    reservedUnlock: opts.reservedUnlock ?? null,
    complete,
    reshoot,
    problems,
    coupons: out,
    rd: rdOut,
    sigmaRep: {
      pairsRefl: reflPairs.length,
      pairsT: tPairs.length,
      reflRel: pooledRepeatSd(reflPairs),
      reflRelRelative: sdRel,
      reflDE: pooledRepeatDE(
        reflPairs.map(([a, b]) =>
          [relToLinRef(a), relToLinRef(b)] as [RGB, RGB],
        ),
      ),
      T: pooledRepeatSd(tPairs),
      CR: crSd,
    },
    checks: tr.checks,
  };
}

/** Model-scale linear value of a reference-relative reading (the card convention, `normalizeLin` 'kw' with the default bases). */
const relToLinRef = (rel: RGB): RGB =>
  normalizeLin(rel, 'kw', { white: [1, 1, 1], black: [0, 0, 0] });

// ---- path guard ----------------------------------------------------------------------------------------------------------

/** The path `tools/release_status.py` reads; a rehearsal may never write here, a real run may write nowhere else. */
export const REAL_MEASUREMENTS_PATH =
  'project/test-prints/s3c-job1/measurements.json';

/**
 * Throws when a rehearsal manifest reaches the real measurements path, or when a real run does not write to it only if
 * complete. `isReal` is the resolved target equals the real path.
 */
export function assertWritable(
  m: Pick<Measurements, 'rehearsal' | 'complete'>,
  isReal: boolean,
): void {
  if (m.rehearsal && isReal)
    throw new Error(
      'refused: a rehearsal manifest never writes the real measurements path',
    );
  if (!m.rehearsal && isReal && !m.complete)
    throw new Error(
      'refused: an incomplete intake never writes the real measurements path (reshoot first)',
    );
}
