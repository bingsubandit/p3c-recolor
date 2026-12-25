// Stage 3C see-through test: which way round each face was marked (registration, Amendment 1). Pass or fail only; no
// reading of the test comes from here. Every face: the corners run clockwise in the picture (a mirrored order does
// not). Lit faces (the boards in photos 1 to 4 and 9, the mask in photo 9): the printed marks fit the given start
// corner better than the three others. Mask photos with pieces (6, 7): the window taken as number 6 lets through more
// blue than red (blue-4, a fit piece; a half turn puts orange-2 there). Photos 5, 7 and 8: the mask did not move, so
// their corners lie where those of photo 6 lie.
import {
  BOARD_SIZE,
  MASK_SIZE,
  MEASURE_MM,
  OUTLINE_GAP,
  OUTLINE_W,
  PLACE_ORIGINS,
  TILE_MM,
  WINDOWS,
  WINDOW_MM,
} from '../../benchmark/s3cPlate';
import {
  DIGIT,
  boardInlay,
  maskInlay,
  numberBoxes,
  numberWidth,
  type Box2,
} from '../../benchmark/s3cPlateMesh';
import { project } from '../cardMeasure';
import type { ImageLike } from '../measure';
import { GUARD_ALPHA, normalUpper } from '../guards';
import { fitFace, type Corners, type FaceClicks } from '../tops/topsReadout';
import { readFaceWindows } from './s3cIntake';
import type { PlateManifest } from './s3cPlateReadout';

/** Grid step of the mark comparison, and the margins around what it leaves out, mm. */
const STEP = 0.4;
const EDGE_MM = 1;
const KEEP_OUT_MM = 0.7;
const BLUE_WINDOW = 6;

export interface OrientationCheck {
  photo: string;
  face: string;
  pass: boolean;
  /** the numbers behind the verdict */
  detail: string;
}

/** Twice the signed area in picture coordinates (y down): positive for top left, top right, bottom right, bottom left. */
const area = (c: Corners) =>
  c.reduce((s, p, i) => {
    const q = c[(i + 1) % 4];
    return s + p.x * q.y - q.x * p.y;
  }, 0);
export const isClockwise = (clicks: FaceClicks) =>
  area(clicks.first) > 0 && area(clicks.repeat) > 0;

/** The same four points, started k corners later. */
export function turned(clicks: FaceClicks, k: number): FaceClicks {
  const r = (c: Corners) => [0, 1, 2, 3].map((i) => c[(i + k) % 4]) as Corners;
  return { first: r(clicks.first), repeat: r(clicks.repeat) };
}

const inBox = (b: Box2, x: number, y: number, grow = 0) =>
  x > b.x0 - grow && x < b.x1 + grow && y > b.y0 - grow && y < b.y1 + grow;

const pixel = (img: ImageLike, x: number, y: number, c: number) => {
  const i =
    4 *
    (Math.min(img.height - 1, Math.max(0, Math.floor(y))) * img.width +
      Math.min(img.width - 1, Math.max(0, Math.floor(x))));
  return img.dataF32 ? img.dataF32[i + c] : img.data[i + c] / 255;
};

/** Correlation of the printed marks (where they are) with the picture's green channel, over the face but `out`. */
function markFit(
  img: ImageLike,
  clicks: FaceClicks,
  size: [number, number],
  ink: Box2[],
  out: Box2[],
): number {
  const fit = fitFace(size[0], size[1], clicks);
  if (!fit) return Number.NaN;
  let n = 0;
  let sa = 0;
  let sb = 0;
  let saa = 0;
  let sbb = 0;
  let sab = 0;
  for (let x = EDGE_MM; x <= size[0] - EDGE_MM; x += STEP)
    for (let y = EDGE_MM; y <= size[1] - EDGE_MM; y += STEP) {
      if (out.some((b) => inBox(b, x, y, KEEP_OUT_MM))) continue;
      const p = project(fit.H, x, size[1] - y);
      const a = ink.some((b) => inBox(b, x, y)) ? 1 : 0;
      const b = pixel(img, p.x, p.y, 1);
      n++;
      sa += a;
      sb += b;
      saa += a * a;
      sbb += b * b;
      sab += a * b;
    }
  return (
    (sab - (sa * sb) / n) /
    Math.sqrt((saa - (sa * sa) / n) * (sbb - (sb * sb) / n))
  );
}

// On the boards only the numbers are compared: the outlines of the places nearly fall on each other after a half turn.
// The places are left out up to their outlines.
const numbers = (first: number) =>
  boardInlay(first).filter(
    (b) => b.x1 - b.x0 <= DIGIT.w && b.y1 - b.y0 <= DIGIT.h,
  );
const OUTLINED = OUTLINE_GAP + OUTLINE_W - 0.4;
const tiles = PLACE_ORIGINS.map(([x, y]) => ({
  x0: x - OUTLINED,
  y0: y - OUTLINED,
  x1: x + TILE_MM + OUTLINED,
  y1: y + TILE_MM + OUTLINED,
}));
const holes = WINDOWS.map(([x, y]) => ({
  x0: x - WINDOW_MM / 2,
  y0: y - WINDOW_MM / 2,
  x1: x + WINDOW_MM / 2,
  y1: y + WINDOW_MM / 2,
}));

export const FACES = {
  'board:K': {
    size: BOARD_SIZE,
    ink: numbers(1),
    out: tiles,
    sign: 1,
  },
  'board:W': { size: BOARD_SIZE, ink: numbers(7), out: tiles, sign: -1 },
  mask: { size: MASK_SIZE, ink: maskInlay(), out: holes, sign: 1 },
};

/** A lit face: the given start corner must fit the printed marks best (white marks on black, black marks on white). */
export function checkMarks(
  img: ImageLike,
  face: keyof typeof FACES,
  clicks: FaceClicks,
): { pass: boolean; fits: number[] } {
  const f = FACES[face];
  const fits = [0, 1, 2, 3].map(
    (k) => f.sign * markFit(img, turned(clicks, k), f.size, f.ink, f.out),
  );
  return {
    pass: fits[0] > 0 && fits.slice(1).every((v) => fits[0] > v),
    fits,
  };
}

/** Linear blue and red of one mask window, with their pixel errors. */
function windowRead(img: ImageLike, clicks: FaceClicks, n: number) {
  const [x, y] = WINDOWS[n - 1];
  const h = MEASURE_MM / 2;
  const v = MASK_SIZE[1] - y;
  const [r] = readFaceWindows(
    img,
    clicks,
    MASK_SIZE[0],
    MASK_SIZE[1],
    [{ key: 'w', rect: { u0: x - h, u1: x + h, v0: v - h, v1: v + h } }],
    1,
    'light',
  );
  return r.ok ? { raw: r.raw!, se: r.se! } : undefined;
}

/** A mask frame with pieces: (frame - off) / (empty - off) at window 6 is larger in blue than in red. */
export function checkBlueWindow(
  on: { image: ImageLike; clicks: FaceClicks },
  empty: { image: ImageLike; clicks: FaceClicks },
  off: { image: ImageLike; clicks: FaceClicks },
): { pass: boolean; margin: number } {
  const [s, e, d] = [on, empty, off].map((f) =>
    windowRead(f.image, f.clicks, BLUE_WINDOW),
  );
  if (!s || !e || !d) return { pass: false, margin: Number.NaN };
  const ratio = (c: number) => {
    const den = e.raw[c] - d.raw[c];
    const t = (s.raw[c] - d.raw[c]) / den;
    return {
      t,
      var:
        (s.se[c] ** 2 + (1 - t) ** 2 * d.se[c] ** 2 + t ** 2 * e.se[c] ** 2) /
        den ** 2,
    };
  };
  const r = ratio(0);
  const b = ratio(2);
  const margin =
    b.t - r.t - normalUpper(GUARD_ALPHA) * Math.sqrt(r.var + b.var);
  return { pass: margin > 0, margin };
}

const centre = (c: Corners) => ({
  x: c.reduce((s, p) => s + p.x, 0) / 4,
  y: c.reduce((s, p) => s + p.y, 0) / 4,
});

/** Each corner lies nearer the same corner of the reference than any other one. */
export function sameCorners(a: FaceClicks, ref: FaceClicks): boolean {
  return a.first.every((p, i) =>
    ref.first.every(
      (q, j) =>
        j === i ||
        Math.hypot(p.x - ref.first[i].x, p.y - ref.first[i].y) <
          Math.hypot(p.x - q.x, p.y - q.y),
    ),
  );
}

/** Every check of a session. A face that a check needs and that is not marked fails. */
export function checkOrientation(
  manifest: PlateManifest,
  imageOf: (p: PlateManifest['photos'][number]) => ImageLike,
): OrientationCheck[] {
  const out: OrientationCheck[] = [];
  const add = (photo: string, face: string, pass: boolean, detail: string) =>
    out.push({ photo, face, pass, detail });
  const of = (kind: string) => manifest.photos.filter((p) => p.kind === kind);
  for (const photo of manifest.photos) {
    const faces =
      photo.kind === 'front'
        ? (['board:K', 'board:W'] as const)
        : photo.kind === 'rd'
          ? (['board:K', 'board:W', 'mask'] as const)
          : (['mask'] as const);
    for (const face of faces) {
      const clicks = photo.clicks[face];
      if (!clicks) {
        add(photo.id, face, false, 'not marked');
        continue;
      }
      if (!isClockwise(clicks))
        add(photo.id, face, false, 'corners not clockwise (mirrored order)');
      else if (photo.kind === 'front' || photo.kind === 'rd') {
        const m = checkMarks(imageOf(photo), face, clicks);
        add(
          photo.id,
          face,
          m.pass,
          `marks fit, start corner given and the three others: ${m.fits.map((v) => v.toFixed(2)).join(' ')}`,
        );
      }
    }
  }
  const [empty] = of('empty');
  const [off] = of('off');
  const on = of('on');
  const ref = on[0]?.clicks.mask;
  const frame = (p: PlateManifest['photos'][number]) => ({
    image: imageOf(p),
    clicks: p.clicks.mask,
  });
  for (const p of on) {
    if (!p.clicks.mask || !empty?.clicks.mask || !off?.clicks.mask) continue;
    // a mirrored order has failed above already
    if (!isClockwise(p.clicks.mask)) continue;
    const m = checkBlueWindow(frame(p), frame(empty), frame(off));
    add(p.id, 'mask', m.pass, `window 6 blue above red: ${m.pass}`);
  }
  // the mask stays where it is from photo 5 to photo 8
  for (const p of [empty, ...on.slice(1), off]) {
    if (!p?.clicks.mask) continue;
    const pass = !!ref && sameCorners(p.clicks.mask, ref);
    add(p.id, 'mask', pass, `corners where those of photo 6 lie: ${pass}`);
  }
  return out;
}

// ---- overlay for the eye ------------------------------------------------------------------------------------------

const MARK = [255, 0, 255];
const DIGIT_SCALE = 2;

/** Draw what was believed onto an RGB buffer: the face outline, a square on corner 1, and place or window numbers. */
export function drawBelief(
  rgb: Uint8Array,
  width: number,
  height: number,
  face: keyof typeof FACES,
  clicks: FaceClicks,
): void {
  const [w, h] = FACES[face].size;
  const fit = fitFace(w, h, clicks);
  if (!fit) return;
  const dot = (x: number, y: number) => {
    const p = project(fit.H, x, h - y);
    const px = Math.floor(p.x);
    const py = Math.floor(p.y);
    if (px >= 0 && py >= 0 && px < width && py < height)
      rgb.set(MARK, 3 * (py * width + px));
  };
  const fill = (b: Box2) => {
    for (let x = b.x0; x <= b.x1; x += 0.03)
      for (let y = b.y0; y <= b.y1; y += 0.03) dot(x, y);
  };
  for (let t = 0; t <= 1; t += 0.0005) {
    dot(t * w, 0);
    dot(t * w, h);
    dot(0, t * h);
    dot(w, t * h);
  }
  fill({ x0: 1, y0: h - 3, x1: 3, y1: h - 1 });
  const first = face === 'board:W' ? 7 : 1;
  const at: [number, number][] =
    face === 'mask'
      ? WINDOWS
      : PLACE_ORIGINS.map(([x, y]) => [x + TILE_MM / 2, y + TILE_MM / 2]);
  at.forEach(([x, y], i) => {
    const n = first + i;
    const x0 = x - (DIGIT_SCALE * numberWidth(n)) / 2;
    const y0 = y - (DIGIT_SCALE * DIGIT.h) / 2;
    for (const b of numberBoxes(n, 0, 0))
      fill({
        x0: x0 + DIGIT_SCALE * b.x0,
        x1: x0 + DIGIT_SCALE * b.x1,
        y0: y0 + DIGIT_SCALE * b.y0,
        y1: y0 + DIGIT_SCALE * b.y1,
      });
  });
}
