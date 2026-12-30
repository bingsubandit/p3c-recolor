// Stage 3C see-through test: photos plus clicked corners in, linear readings out (registration:
// project/test-prints/s3c-seethrough/REGISTRATION.md, section "Readout"). Predictor-free: no light model is imported.
//
// Front photos: the two boards with the pieces on their numbered places. A board's four corners (clicked twice) place its
// windows; the bare board windows give the illumination plane and the black/white ratio, and every piece is read as a
// two-point reflectance (black and white board, at the recorded conventions) under that plane.
// Mask photos: the backlit mask with its numbered windows. T = (S - dark - glare) / (open - dark - glare) / drift, with the
// glare from the solid mask patches and the drift from the empty window. The light error left after these corrections is
// bounded from the spread of the glare patches and the pixel errors, and converted to a colour difference per reading.
// Held-out pieces are not read unless the caller gives the commit of their frozen predictions.
import { BACK_K, BACK_W } from '../../lightmodel/v2/opacity';
import { deltaE00, linToLab, type RGB } from '../../color';
import {
  BLOCKED,
  BLOCKED_MM,
  BOARD_REFS,
  BOARD_SIZE,
  MASK_SIZE,
  MEASURE_MM,
  OPEN_WINDOW,
  PIECES,
  PLACE_ORIGINS,
  TILE_MM,
  WINDOWS,
  boardPlacement,
  type Piece,
} from '../../benchmark/s3cPlate';
import type { ImageLike } from '../measure';
import { project } from '../cardMeasure';
import { fitFace, type FaceClicks } from '../tops/topsReadout';
import { readFaceWindows, type Rect, type WinRead } from './s3cIntake';

export const MANIFEST = 's3c-plate-manifest-v1';
export const MEASUREMENTS = 's3c-plate-measurements-v1';
/** The grey card's patch 1E relative to white (maker's Lab 93.1, 0.3, 1.9). */
export const R_GREY: RGB = [0.85, 0.829, 0.803];

export type PhotoKind = 'front' | 'empty' | 'on' | 'off' | 'rd';
export interface Photo {
  id: string;
  file: string;
  kind: PhotoKind;
  /** front photos: which of the two placements */
  layout?: 'A' | 'B';
  /** front and on photos: 1, or 2 after lifting and replacing the pieces */
  repeat?: number;
  /** `board:K`, `board:W`, `mask`, `grey` (patch 1E of the card): the four corners (top left first, clockwise, numbers upright), twice */
  clicks: Record<string, FaceClicks>;
}
export interface PlateManifest {
  schema: typeof MANIFEST;
  rehearsal: boolean;
  photos: Photo[];
  /** deformed pieces, left out for every method, named */
  dropped?: { piece: number; reason: string }[];
}

/** The nine photos of one session. */
export const SESSION: Omit<Photo, 'file' | 'clicks'>[] = [
  { id: '1-front-A', kind: 'front', layout: 'A', repeat: 1 },
  { id: '2-front-B', kind: 'front', layout: 'B', repeat: 1 },
  { id: '3-front-A-again', kind: 'front', layout: 'A', repeat: 2 },
  { id: '4-front-B-again', kind: 'front', layout: 'B', repeat: 2 },
  { id: '5-empty', kind: 'empty' },
  { id: '6-on', kind: 'on', repeat: 1 },
  { id: '7-on-again', kind: 'on', repeat: 2 },
  { id: '8-off', kind: 'off' },
  { id: '9-lamp', kind: 'rd' },
];

export interface Unlock {
  /** commit of the frozen H2 predictions: the held-out pure pieces and the standing piece */
  pure?: string;
  /** commit of the frozen calibrated mixture predictions: the mixtures */
  mixtures?: string;
}
export const readable = (p: Piece, u: Unlock) =>
  p.role === 'fit' || !!(p.family === 'mixture' ? u.mixtures : u.pure);

// ---- windows ----------------------------------------------------------------------------------------------------------

/** A window of side w centred at (x, y) of a face of height h (layout frame, y up) as a face rectangle (v down). */
const rectAt = (x: number, y: number, h: number, w: number): Rect => ({
  u0: x - w / 2,
  u1: x + w / 2,
  v0: h - y - w / 2,
  v1: h - y + w / 2,
});

interface Want {
  key: string;
  face: string;
  size: [number, number];
  rect: Rect;
}
interface Got extends WinRead {
  at: [number, number];
}

function readWindows(
  photo: Photo,
  image: ImageLike,
  wants: Want[],
  problems: Record<string, string>,
  mode: 'full' | 'light',
): Map<string, Got> {
  const out = new Map<string, Got>();
  for (const face of new Set(wants.map((w) => w.face))) {
    const w = wants.filter((x) => x.face === face);
    const [uLen, vLen] = w[0].size;
    const clicks = photo.clicks[face];
    const reads = readFaceWindows(
      image,
      clicks,
      uLen,
      vLen,
      w.map((x) => ({ key: x.key, rect: x.rect })),
      wants.length,
      mode,
    );
    const fit = clicks ? fitFace(uLen, vLen, clicks) : null;
    reads.forEach((r, i) => {
      const { u0, u1, v0, v1 } = w[i].rect;
      const c = fit ? project(fit.H, (u0 + u1) / 2, (v0 + v1) / 2) : undefined;
      out.set(r.key, { ...r, at: c ? [c.x, c.y] : [0, 0] });
      if (!r.ok) problems[`${photo.id} ${r.key}`] = r.reasons[0];
    });
  }
  return out;
}

const boardWants = (board: 'K' | 'W'): Want[] =>
  BOARD_REFS.map(([x, y], i) => ({
    key: `ref:${board}${i}`,
    face: `board:${board}`,
    size: BOARD_SIZE,
    rect: rectAt(x, y, BOARD_SIZE[1], MEASURE_MM),
  }));
const greyWant: Want = {
  key: 'grey',
  face: 'grey',
  size: [1, 1],
  rect: { u0: 0.2, u1: 0.8, v0: 0.2, v1: 0.8 },
};

// ---- illumination plane -----------------------------------------------------------------------------------------------

/** Least squares of a symmetric positive system by Gaussian elimination. */
function solveSmall(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++)
    for (let k = i + 1; k < n; k++) {
      const f = m[k][i] / m[i][i];
      for (let j = i; j <= n; j++) m[k][j] -= f * m[i][j];
    }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--)
    x[i] =
      (m[i][n] - x.reduce((s, v, j) => (j > i ? s + m[i][j] * v : s), 0)) /
      m[i][i];
  return x;
}

export interface Plane {
  /** illumination at a pixel, as the reading of the white board there */
  white: (at: [number, number]) => number;
  /** reading of the black board as a share of the white board's */
  kShare: number;
}
/** ln S = a + b x + c y + [black] ln kShare, least squares over the bare-board windows of both boards. */
export function lightPlane(
  refs: { at: [number, number]; black: boolean; s: number }[],
): Plane {
  const rows = refs.map((r) => [1, r.at[0] / 1000, r.at[1] / 1000, +r.black]);
  const y = refs.map((r) => Math.log(Math.max(1e-6, r.s)));
  const A = [0, 1, 2, 3].map((i) =>
    [0, 1, 2, 3].map((j) => rows.reduce((s, r) => s + r[i] * r[j], 0)),
  );
  const b = [0, 1, 2, 3].map((i) =>
    rows.reduce((s, r, k) => s + r[i] * y[k], 0),
  );
  const [a, bx, cy, k] = solveSmall(A, b);
  return {
    white: (at) => Math.exp(a + (bx * at[0]) / 1000 + (cy * at[1]) / 1000),
    kShare: Math.exp(k),
  };
}

/** Two-point reflectance from a reading under the plane: black board to BACK_K, white board to BACK_W. */
export const reflectance = (s: number, white: number, kShare: number) =>
  BACK_K + ((s / white - kShare) / (1 - kShare)) * (BACK_W - BACK_K);

const C = [0, 1, 2] as const;
const rgb = (f: (c: 0 | 1 | 2) => number): RGB => [f(0), f(1), f(2)];

function planes(got: Map<string, Got>): Plane[] | undefined {
  const refs = [...got.values()].filter((g) => g.key.startsWith('ref:'));
  if (refs.length !== 8 || refs.some((r) => !r.ok)) return undefined;
  return C.map((c) =>
    lightPlane(
      refs.map((r) => ({ at: r.at, black: r.key[4] === 'K', s: r.raw![c] })),
    ),
  );
}

/** White board reflectance as the grey card sees it (only sizes the uncertainty of the white board). */
function greyWhite(grey: Got | undefined, p: Plane[]): RGB | undefined {
  if (!grey?.ok) return undefined;
  return rgb((c) => (R_GREY[c] * p[c].white(grey.at)) / grey.raw![c]);
}

// ---- session ------------------------------------------------------------------------------------------------------------

export interface PieceReadings {
  W: RGB[];
  K: RGB[];
  T: RGB[];
  /** colour difference that the light error left after correction can cause, per T reading */
  lightError: number[];
}
export interface PlateMeasurements {
  schema: typeof MEASUREMENTS;
  rehearsal: boolean;
  unlock: Unlock;
  rd?: RGB;
  /** max minus min of r_d over the windows */
  rdSpread?: RGB;
  /** white board reflectance from the grey card, one per photo that shows it */
  greyWhite: RGB[];
  pieces: Record<string, PieceReadings>;
  dropped: { piece: number; reason: string }[];
  /** windows or photos to shoot again */
  reshoot: Record<string, string>;
}

interface MaskFrame {
  wins: Map<string, Got>;
}
function readMaskFrame(
  photo: Photo,
  image: ImageLike,
  windows: number[],
  problems: Record<string, string>,
): MaskFrame {
  const wants: Want[] = [
    ...windows.map((n) => ({
      key: `w${n}`,
      face: 'mask',
      size: MASK_SIZE,
      rect: rectAt(...WINDOWS[n - 1], MASK_SIZE[1], MEASURE_MM),
    })),
    ...BLOCKED.map(([x, y], i) => ({
      key: `blocked${i}`,
      face: 'mask',
      size: MASK_SIZE,
      rect: rectAt(x, y, MASK_SIZE[1], BLOCKED_MM),
    })),
  ];
  // the dark frame is noise: homogeneity is not a question there
  return {
    wins: readWindows(
      photo,
      image,
      wants,
      problems,
      photo.kind === 'off' ? 'light' : 'full',
    ),
  };
}

/** Mean glare over the solid mask patches (frame minus dark) and its half range, per channel. */
function glare(f: MaskFrame, dark: MaskFrame) {
  const v = BLOCKED.map((_, i) => {
    const a = f.wins.get(`blocked${i}`);
    const d = dark.wins.get(`blocked${i}`);
    return a?.ok && d?.ok ? rgb((c) => a.raw![c] - d.raw![c]) : undefined;
  }).filter((x): x is RGB => !!x);
  if (v.length === 0) return undefined;
  return {
    mean: rgb((c) => v.reduce((s, x) => s + x[c], 0) / v.length),
    half: rgb(
      (c) =>
        (Math.max(...v.map((x) => x[c])) - Math.min(...v.map((x) => x[c]))) / 2,
    ),
  };
}

export function lightError(T: RGB, dT: RGB): number {
  const lab = (v: RGB) => linToLab(v.map((x) => Math.max(0, x)) as RGB);
  return Math.max(
    deltaE00(lab(T), lab(rgb((c) => T[c] + dT[c]))),
    deltaE00(lab(T), lab(rgb((c) => T[c] - dT[c]))),
  );
}

export function readSession(
  manifest: PlateManifest,
  imageOf: (p: Photo) => ImageLike,
  unlock: Unlock = {},
): PlateMeasurements {
  if (manifest.schema !== MANIFEST) throw new Error('not a plate manifest');
  const out: PlateMeasurements = {
    schema: MEASUREMENTS,
    rehearsal: manifest.rehearsal,
    unlock,
    greyWhite: [],
    pieces: {},
    dropped: manifest.dropped ?? [],
    reshoot: {},
  };
  const gone = new Set(out.dropped.map((d) => d.piece));
  const read = PIECES.filter((p) => readable(p, unlock) && !gone.has(p.n));
  for (const p of read)
    out.pieces[p.id] = { W: [], K: [], T: [], lightError: [] };
  const photos = new Map(manifest.photos.map((p) => [p.id, p]));
  for (const s of SESSION)
    if (!photos.has(s.id)) out.reshoot[s.id] = 'photo missing';

  for (const photo of manifest.photos.filter((p) => p.kind === 'front')) {
    const places = boardPlacement(photo.layout!);
    const wants: Want[] = [
      ...boardWants('K'),
      ...boardWants('W'),
      ...(photo.clicks.grey ? [greyWant] : []),
      ...read.map((p) => {
        const at = places.find((x) => x.tile === p.n)!;
        const [x, y] = PLACE_ORIGINS[at.place];
        return {
          key: `piece:${p.n}:${at.board}`,
          face: `board:${at.board}`,
          size: BOARD_SIZE,
          rect: rectAt(
            x + TILE_MM / 2,
            y + TILE_MM / 2,
            BOARD_SIZE[1],
            MEASURE_MM,
          ),
        };
      }),
    ];
    const got = readWindows(photo, imageOf(photo), wants, out.reshoot, 'full');
    const pl = planes(got);
    if (!pl) {
      out.reshoot[photo.id] ??= 'board references unreadable';
      continue;
    }
    const g = greyWhite(got.get('grey'), pl);
    if (g) out.greyWhite.push(g);
    for (const p of read) {
      const at = places.find((x) => x.tile === p.n)!;
      const w = got.get(`piece:${p.n}:${at.board}`)!;
      if (!w.ok) continue;
      out.pieces[p.id][at.board].push(
        rgb((c) => reflectance(w.raw![c], pl[c].white(w.at), pl[c].kShare)),
      );
    }
  }

  const only = (kind: PhotoKind) =>
    manifest.photos.filter((p) => p.kind === kind);
  const [empty] = only('empty');
  const [off] = only('off');
  if (empty && off) {
    const windows = [...read.map((p) => p.n), OPEN_WINDOW];
    const E = readMaskFrame(empty, imageOf(empty), windows, out.reshoot);
    const D = readMaskFrame(off, imageOf(off), windows, out.reshoot);
    const ge = glare(E, D);
    for (const photo of only('on')) {
      const S = readMaskFrame(photo, imageOf(photo), windows, out.reshoot);
      const gs = glare(S, D);
      const open = `w${OPEN_WINDOW}`;
      const [s0, d0, e0] = [S, D, E].map((f) => f.wins.get(open)!);
      if (!gs || !ge || !s0.ok || !d0.ok || !e0.ok) {
        out.reshoot[photo.id] ??= 'glare patches or empty window unreadable';
        continue;
      }
      const ctrlOn = rgb((c) => s0.raw![c] - d0.raw![c] - gs.mean[c]);
      const ctrlEmpty = rgb((c) => e0.raw![c] - d0.raw![c] - ge.mean[c]);
      const drift = rgb((c) => ctrlOn[c] / ctrlEmpty[c]);
      for (const p of read) {
        const key = `w${p.n}`;
        const s = S.wins.get(key)!;
        const d = D.wins.get(key)!;
        const e = E.wins.get(key)!;
        if (!s.ok || !d.ok || !e.ok) continue;
        const span = rgb((c) => e.raw![c] - d0.raw![c] - ge.mean[c]);
        const T = rgb(
          (c) => (s.raw![c] - d.raw![c] - gs.mean[c]) / span[c] / drift[c],
        );
        // bound: glare unevenness and pixel error in the reading, the flat field and the drift control
        const dT = rgb((c) => {
          const eOn = gs.half[c] + s.se![c] + d.se![c];
          const eOpen = ge.half[c] + e.se![c] + d0.se![c];
          const eDrift =
            (gs.half[c] + s0.se![c]) / ctrlOn[c] +
            (ge.half[c] + e0.se![c]) / ctrlEmpty[c];
          return eOn / span[c] + Math.abs(T[c]) * (eOpen / span[c] + eDrift);
        });
        out.pieces[p.id].T.push(T);
        out.pieces[p.id].lightError.push(lightError(T, dT));
      }
    }
  }

  const [lamp] = only('rd');
  if (lamp) {
    const wants: Want[] = [
      ...boardWants('K'),
      ...boardWants('W'),
      ...(lamp.clicks.grey ? [greyWant] : []),
      ...WINDOWS.map((w, i) => ({
        key: `w${i + 1}`,
        face: 'mask',
        size: MASK_SIZE,
        rect: rectAt(w[0], w[1], MASK_SIZE[1], MEASURE_MM),
      })),
    ];
    const got = readWindows(lamp, imageOf(lamp), wants, out.reshoot, 'full');
    const pl = planes(got);
    const wins = [...got.values()].filter((g) => g.key[0] === 'w' && g.ok);
    if (pl && wins.length === WINDOWS.length) {
      const g = greyWhite(got.get('grey'), pl);
      if (g) out.greyWhite.push(g);
      const r = wins.map((w) =>
        rgb((c) => reflectance(w.raw![c], pl[c].white(w.at), pl[c].kShare)),
      );
      out.rd = rgb((c) => r.reduce((s, x) => s + x[c], 0) / r.length);
      out.rdSpread = rgb(
        (c) =>
          Math.max(...r.map((x) => x[c])) - Math.min(...r.map((x) => x[c])),
      );
    } else out.reshoot[lamp.id] ??= 'lamp photo unreadable';
  }
  return out;
}
