// Measuring a photo of the calibration card (card.ts). The user marks the card's four outer corners; a
// homography from the card face (mm) to the photo places every sample window from the layout. Each cell is
// normalised two-point ('kw', normalizeLin) with the black and the white strip beside it, read over the same
// rows of the card (same height, so a vertical lighting gradient cancels). The strips' full-height readings
// give the K and W nubs and the card-wide references, used when a cell's own strips are unusable (glare,
// clipped, not brighter than black, uneven light) or the set has none (paper).
import { srgbToLinear, type RGB } from '../color';
import {
  CLIP_LIN,
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
  MAX_NUB_BLACK,
  NORM_LABEL,
  W_BLEED,
  chooseNorm,
  diagnoseBands,
  normalizeLin,
  paperHalf,
  samplePatch,
  type Anchors,
  type BandFlaw,
  type ImageLike,
  type MeasuredNub,
  type Pt,
  type RowMeasurement,
} from './measure';
import { median } from './stats';
import { encodedToLinearSrgb } from './photoDecode';
import { CARD, type CardPlan } from './card';
import type { QualityIssue } from './photoQuality';
import { LOW_CONTRAST_MESSAGE } from './referenceContrast';

/** Corners in click order: top left, top right, bottom right, bottom left (as seen in the photo). */
export type Corners = [Pt, Pt, Pt, Pt];

export interface CardShot {
  image: ImageLike;
  corners: Corners;
  paper?: Pt;
  /** the user marked a reference as unusable */
  missing?: { black?: boolean; white?: boolean };
}

// ---- homography -----------------------------------------------------------------------------------

/** 3x3 projective map as 8 numbers (h33 = 1): (u, v) card mm to photo px. */
export type Homography = number[];

/** Solve the 4-point DLT for the card rectangle [0,w] x [0,h] -> the four clicked corners. */
export function cardHomography(
  w: number,
  h: number,
  c: Corners,
): Homography | null {
  const src: [number, number][] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  const A: number[][] = [];
  src.forEach(([u, v], i) => {
    const { x, y } = c[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
  });
  // Gaussian elimination with partial pivoting
  const n = 8;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++)
      if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (Math.abs(A[p][i]) < 1e-12) return null;
    [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r][i] / A[i][i];
      for (let k = i; k <= n; k++) A[r][k] -= f * A[i][k];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}

export function project(H: Homography, u: number, v: number): Pt {
  const d = H[6] * u + H[7] * v + 1;
  return {
    x: (H[0] * u + H[1] * v + H[2]) / d,
    y: (H[3] * u + H[4] * v + H[5]) / d,
  };
}

/** A window on the card face, mm. */
export interface Win {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/** Linear sRGB of one pixel (nearest), honouring RAW floats and the colour space like samplePatch. */
function pixelLin(img: ImageLike, x: number, y: number): RGB {
  const px = Math.min(img.width - 1, Math.max(0, Math.round(x)));
  const py = Math.min(img.height - 1, Math.max(0, Math.round(y)));
  const i = (py * img.width + px) * 4;
  const f32 = img.linear ? img.dataF32 : undefined;
  if (f32) return [f32[i], f32[i + 1], f32[i + 2]];
  if (img.colorSpace && img.colorSpace !== 'srgb')
    return encodedToLinearSrgb(
      img.data[i],
      img.data[i + 1],
      img.data[i + 2],
      img.colorSpace,
    );
  return [
    srgbToLinear(img.data[i] / 255),
    srgbToLinear(img.data[i + 1] / 255),
    srgbToLinear(img.data[i + 2] / 255),
  ];
}

/** Median linear colour of the photo pixels of a card window (a grid of points through the homography). */
export function sampleWin(img: ImageLike, H: Homography, w: Win): RGB {
  const a = project(H, w.u0, w.v0),
    b = project(H, w.u1, w.v0),
    c = project(H, w.u1, w.v1),
    d = project(H, w.u0, w.v1);
  const side = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
  const nu = Math.min(
    48,
    Math.max(3, Math.ceil(Math.max(side(a, b), side(d, c)) / 1.5)),
  );
  const nv = Math.min(
    48,
    Math.max(3, Math.ceil(Math.max(side(a, d), side(b, c)) / 1.5)),
  );
  const ch: number[][] = [[], [], []];
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const p = project(
        H,
        w.u0 + ((i + 0.5) / nu) * (w.u1 - w.u0),
        w.v0 + ((j + 0.5) / nv) * (w.v1 - w.v0),
      );
      const l = pixelLin(img, p.x, p.y);
      for (let k = 0; k < 3; k++) ch[k].push(l[k]);
    }
  return ch.map((v) => median(v)) as RGB;
}

/** Size in photo px of a window (the smaller side, from its centre lines). */
export function winPx(H: Homography, w: Win): number {
  const um = (w.u0 + w.u1) / 2,
    vm = (w.v0 + w.v1) / 2;
  const wd = Math.hypot(
    project(H, w.u1, vm).x - project(H, w.u0, vm).x,
    project(H, w.u1, vm).y - project(H, w.u0, vm).y,
  );
  const ht = Math.hypot(
    project(H, um, w.v1).x - project(H, um, w.v0).x,
    project(H, um, w.v1).y - project(H, um, w.v0).y,
  );
  return Math.min(wd, ht);
}

// ---- windows --------------------------------------------------------------------------------------

/** Window of a strip at the rows [v0, v1]: centred, `CARD.kWindowW` (1.2 mm) wide for black, `CARD.wWindowW` (2 mm) for white. */
export function stripWin(
  s: { kind: 'black' | 'white'; u0: number; u1: number },
  v0: number,
  v1: number,
): Win {
  const half = (s.kind === 'black' ? CARD.kWindowW : CARD.wWindowW) / 2;
  const m = (s.u0 + s.u1) / 2;
  return { u0: m - half, u1: m + half, v0, v1 };
}

/** The measured patch of a cell: the CARD.patch square at its centre. */
export function cellWin(c: {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}): Win {
  const um = (c.u0 + c.u1) / 2,
    vm = (c.v0 + c.v1) / 2,
    h = CARD.patch / 2;
  return { u0: um - h, u1: um + h, v0: vm - h, v1: vm + h };
}

/** The strips beside a cell (plan.strips index = column, column + 1): its black one and its white one. */
export function cellStrips(plan: CardPlan, col: number) {
  const a = plan.strips[col],
    b = plan.strips[col + 1];
  return a.kind === 'black' ? { k: a, w: b } : { k: b, w: a };
}

/**
 * Ordinary least-squares straight line through (u, y) points, evaluated at `at`. One point: its value; none: NaN.
 * The flat-field of a row: the white strips read the light along the row, a straight line in u is the standard
 * first-order model of its gradient (lamp falloff, vignetting over a card this narrow), and the cell at u sees the
 * line's value there instead of the reading of one strip beside it.
 */
export function lineAt(pts: { u: number; y: number }[], at: number): number {
  const n = pts.length;
  if (!n) return NaN;
  const mu = pts.reduce((a, p) => a + p.u, 0) / n;
  const my = pts.reduce((a, p) => a + p.y, 0) / n;
  let suu = 0,
    suy = 0;
  for (const p of pts) {
    suu += (p.u - mu) * (p.u - mu);
    suy += (p.u - mu) * (p.y - my);
  }
  return suu > 0 ? my + (suy / suu) * (at - mu) : my;
}

// ---- measurement ----------------------------------------------------------------------------------

export interface CardMeasurement extends RowMeasurement {
  /** cells (plan indices) that fell back to the card-wide references */
  fallback: number[];
  /** per cell: why (flaw of its own strips) */
  flaws: Map<number, BandFlaw>;
  /** window sizes (px, smaller side) of the patch and of the narrowest strip window */
  patchPx: number;
  stripPx: number;
  /** a corner lies outside the photo */
  cutOff: boolean;
  /** white strips read at or above the clip level (indices of plan.strips) */
  clippedStrips: number[];
}

export function measureCard(
  shot: CardShot,
  plan: CardPlan,
  bases?: { whiteBase?: RGB; blackBase?: RGB },
): CardMeasurement {
  const img = shot.image;
  const H = cardHomography(plan.width, plan.height, shot.corners);
  if (!H)
    throw new Error('The four corners do not form a card; mark them again.');
  const vAll = { v0: CARD.patch / 2, v1: plan.height - CARD.patch / 2 };
  // card-wide references: every usable strip over its full height
  const fullK: RGB[] = [],
    fullW: RGB[] = [];
  const clippedStrips: number[] = [];
  plan.strips.forEach((s, i) => {
    if (s.nub < 0) return;
    const r = sampleWin(img, H, stripWin(s, vAll.v0, vAll.v1));
    if (s.kind === 'black') {
      if (
        r.reduce((x, y) => x + y, 0) / 3 <= MAX_NUB_BLACK &&
        !shot.missing?.black
      )
        fullK.push(r);
    } else if (r.some((v) => v >= CLIP_LIN)) clippedStrips.push(i);
    else if (!shot.missing?.white) fullW.push(r);
  });
  const med = (l: RGB[]): RGB | undefined =>
    l.length
      ? ([0, 1, 2].map((c) => median(l.map((r) => r[c]))) as RGB)
      : undefined;
  const anchors: Anchors = {
    ...bases,
    white: med(fullW),
    black: med(fullK),
  };
  if (shot.paper)
    anchors.paper = samplePatch(
      img,
      shot.paper.x,
      shot.paper.y,
      paperHalf(img),
    );
  const whiteBase = anchors.whiteBase ?? DEFAULT_WHITE_BASE;
  const blackBase = anchors.blackBase ?? DEFAULT_BLACK_BASE;
  const strict = chooseNorm({ ...anchors });
  const choice = strict.refusal
    ? chooseNorm({ ...anchors, keepLowContrast: true })
    : strict;
  if (!choice.method)
    throw new Error(
      `No usable reference${choice.reasons.length ? ` (${choice.reasons.join('; ')})` : ''}. Mark the white paper or fix the reference strips.`,
    );
  const twoPoint = choice.method === 'kw';
  const fallback: number[] = [];
  const flaws = new Map<number, BandFlaw>();
  const nubs: MeasuredNub[] = [];
  // flat-field of each row: the white strips' readings at the row's measuring band, usable ones only
  const rowWhites = new Map<number, { u: number; rgb: RGB }[]>();
  const bandOf = (n: { v0: number; v1: number }) => ({
    v0: n.v0 + (CARD.cellH - CARD.patch) / 2,
    v1: n.v1 - (CARD.cellH - CARD.patch) / 2,
  });
  const whitesOfRow = (row: number) => {
    let l = rowWhites.get(row);
    if (!l) {
      l = [];
      const b = bandOf({ v0: row * CARD.cellH, v1: (row + 1) * CARD.cellH });
      for (const s of plan.strips) {
        if (s.kind !== 'white' || s.nub < 0) continue;
        const r = sampleWin(img, H, stripWin(s, b.v0, b.v1));
        if (!r.some((v) => v >= CLIP_LIN))
          l.push({ u: (s.u0 + s.u1) / 2, rgb: r });
      }
      rowWhites.set(row, l);
    }
    return l;
  };
  let patchPx = Infinity,
    stripPx = Infinity;
  for (const n of plan.nubs) {
    let raw: RGB;
    if (n.kind === 'recipe') {
      const cw = cellWin(n);
      raw = sampleWin(img, H, cw);
      patchPx = Math.min(patchPx, winPx(H, cw));
    } else
      raw =
        (n.kind === 'black' ? anchors.black : anchors.white) ??
        ([0, 0, 0] as RGB);
    const row = (warning?: string): MeasuredNub => ({
      index: n.index,
      raw,
      lin: normalizeLin(raw, choice.method!, anchors),
      norm: choice.method!,
      whiteBase,
      blackBase,
      perNub: false,
      ...(warning ? { warning } : {}),
    });
    if (n.kind !== 'recipe') {
      // reference strips: measured against the card-wide references (they have nothing of their own)
      if (
        raw.every((v) => v === 0) &&
        !anchors[n.kind === 'black' ? 'black' : 'white']
      )
        continue;
      nubs.push(row());
      continue;
    }
    if (!twoPoint) {
      nubs.push(row());
      continue;
    }
    const { k, w } = cellStrips(plan, n.col);
    if (k.nub < 0 || w.nub < 0) {
      nubs.push(row());
      continue;
    }
    const band = bandOf(n);
    const kw = stripWin(k, band.v0, band.v1);
    const ww = stripWin(w, kw.v0, kw.v1);
    stripPx = Math.min(stripPx, winPx(H, kw), winPx(H, ww));
    const mid = (kw.v0 + kw.v1) / 2;
    const K = sampleWin(img, H, kw);
    const Wr = sampleWin(img, H, ww);
    const top = sampleWin(img, H, { ...ww, v1: mid });
    const bot = sampleWin(img, H, { ...ww, v0: mid });
    const flaw = diagnoseBands(K, Wr, top, bot);
    if (flaw || shot.missing?.black || shot.missing?.white) {
      if (flaw) flaws.set(n.index, flaw);
      fallback.push(n.index);
      nubs.push(
        row(
          `${flaw?.text ?? 'a reference marked missing'}; using the card's other strips`,
        ),
      );
      continue;
    }
    // white at the cell's centre: the straight line through the row's white strips (the strip beside the cell
    // when fewer than two are usable, which is also the single-strip case of lineAt)
    const rowW = whitesOfRow(n.row);
    const uc = (n.u0 + n.u1) / 2;
    const Wc: RGB =
      rowW.length >= 2
        ? ([0, 1, 2].map((c) =>
            lineAt(
              rowW.map((p) => ({ u: p.u, y: p.rgb[c] })),
              uc,
            ),
          ) as RGB)
        : Wr;
    const W = Wc.map((v) => v * W_BLEED) as RGB;
    nubs.push({
      index: n.index,
      raw,
      lin: normalizeLin(raw, 'kw', {
        white: W,
        black: K,
        whiteBase,
        blackBase,
      }),
      norm: 'kw',
      whiteBase,
      blackBase,
      perNub: true,
      bands: { k: K, w: Wr },
    });
  }
  const inFrame = (p: Pt) =>
    p.x >= 0 && p.y >= 0 && p.x <= img.width - 1 && p.y <= img.height - 1;
  return {
    nubs,
    method: choice.method,
    reasons: choice.reasons,
    ...(strict.refusal ? { refusal: strict.refusal } : {}),
    fallback,
    flaws,
    patchPx: Number.isFinite(patchPx) ? patchPx : 0,
    stripPx: Number.isFinite(stripPx) ? stripPx : 0,
    cutOff: !shot.corners.every(inFrame),
    clippedStrips,
  };
}

// ---- photo quality --------------------------------------------------------------------------------

/** Issues of a card photo (same shape as photoQuality's, so the dialog shows them the same way). */
export function cardQuality(
  m: CardMeasurement | string | null,
  plan: CardPlan,
): QualityIssue[] {
  const issues: QualityIssue[] = [];
  if (m === null) return issues;
  if (typeof m === 'string') {
    issues.push({
      code: 'no-reference',
      severity: 'block',
      nubs: [],
      message: m,
      retake:
        'Retake with the whole card in frame and its black and white strips lit like the cells, or put a white sheet of paper in the photo and click it.',
    });
    return issues;
  }
  if (m.cutOff)
    issues.push({
      code: 'cut-off',
      severity: 'block',
      nubs: [],
      message: 'A corner of the card is outside the photo.',
      retake: 'Retake with the whole card in frame, or mark the corners again.',
    });
  if (m.refusal)
    issues.push({
      code: 'no-reference',
      severity: 'block',
      nubs: [],
      message: LOW_CONTRAST_MESSAGE,
      retake:
        'Retake with the card strips in frame and lit like the cells, or put a white sheet of paper in the photo and click it.',
    });
  else if (m.method === 'paper')
    issues.push({
      code: 'reference-fallback',
      severity: 'warn',
      nubs: [],
      message: `The card's black and white strips cannot both be used (${m.reasons.join('; ')}); it is normalized by ${NORM_LABEL[m.method]} instead, which is less accurate.`,
      retake:
        'Retake with all strips in frame, lit like the cells and not glared.',
    });
  else if (m.method !== 'kw')
    issues.push({
      code: 'no-reference',
      severity: 'block',
      nubs: [],
      message: `The card's black and white strips cannot both be used (${m.reasons.join('; ')}) and no paper is marked, so the colours cannot be scaled.`,
      retake:
        'Retake with all strips in frame, lit like the cells and not glared, or put a white sheet of paper in the photo and click it.',
    });
  const cells = plan.cells;
  if (m.fallback.length)
    issues.push({
      code: 'reference-fallback',
      severity: m.fallback.length / cells >= 0.5 ? 'block' : 'warn',
      nubs: m.fallback,
      message: `${m.fallback.length} cell${m.fallback.length === 1 ? '' : 's'} could not use ${m.fallback.length === 1 ? 'its' : 'their'} own black and white strips (${[...new Set([...m.flaws.values()].map((f) => f.text))].join('; ') || 'marked missing'}); the card-wide strips are used instead.`,
      retake:
        'Use diffuse light with no lamp at the mirror angle, no hard shadow across the card, and exposure set so the white strips are light grey.',
    });
  if (m.clippedStrips.length)
    issues.push({
      code: 'clipped-highlights',
      severity: 'warn',
      nubs: [],
      message: 'A white strip is clipped (pure white in the photo).',
      retake: 'Lower the exposure so the white strips read light grey.',
    });
  if (m.patchPx > 0 && m.patchPx < 12)
    issues.push({
      code: 'low-resolution',
      severity: m.patchPx < 6 ? 'block' : 'warn',
      nubs: [],
      message: `The card is small in the photo (a cell patch is ${m.patchPx.toFixed(0)} px across).`,
      retake: 'Move closer so the card fills most of the frame.',
    });
  return issues;
}
