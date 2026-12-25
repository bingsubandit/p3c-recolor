// Synthetic photos of the see-through test's nine-photo session (tests and rehearsal only, never imported by the app):
// the boards with the pieces on their places, the backlit mask and the lamp photo, rendered through the homography and
// noise of s3cSynth's Scene from true values given by the caller. Clicks are the true corners plus click noise.
import type { RGB } from '../../color';
import { mulberry32 } from '../../benchmark/lightUtil';
import { BACK_K, BACK_W } from '../../lightmodel/v2/opacity';
import {
  BOARD_SIZE,
  MASK_SIZE,
  PIECES,
  PLACE_ORIGINS,
  TILE_MM,
  WINDOWS,
  WINDOW_MM,
  boardPlacement,
} from '../../benchmark/s3cPlate';
import { boardInlay, maskInlay } from '../../benchmark/s3cPlateMesh';
import type { ImageLike } from '../measure';
import { Scene, SYNTH_DEFAULTS, type SynthOptions } from './s3cSynth';
import {
  MANIFEST,
  R_GREY,
  SESSION,
  type Photo,
  type PlateManifest,
} from './s3cPlateReadout';

export interface PlateTruth {
  /** reflectance factor of a piece over a board; transmission over the diffuser; diffuser reflectance */
  refl: (id: string, over: 'K' | 'W') => RGB;
  T: (id: string) => RGB;
  rd: RGB;
}
export interface PlateSynthOptions {
  seed: number;
  noise: number;
  clickSigma: number;
  /** white board reading of the front and lamp photos */
  gain: number;
  /** relative change of the illumination per 100 mm across the front and lamp photos */
  gradient: number;
  openLevel: number;
  dark: number;
  /** veiling glare of the backlit frames, share of the open level */
  flare: number;
  driftSd: number;
  /** placement error of the pieces, mm */
  placeSd: number;
}
export const PLATE_SYNTH: PlateSynthOptions = {
  seed: 1,
  noise: 0.002,
  clickSigma: 0.5,
  gain: 0.7,
  gradient: 0.1,
  openLevel: 0.7,
  dark: 0.004,
  flare: 0.003,
  driftSd: 0.01,
  placeSd: 0.4,
};

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const inside = (r: Rect, x: number, y: number) =>
  x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
const grey = (v: number): RGB => [v, v, v];
const times = (v: RGB, k: number): RGB => [v[0] * k, v[1] * k, v[2] * k];
const plus = (v: RGB, k: number): RGB => [v[0] + k, v[1] + k, v[2] + k];

/** A face at (dx, dy) of the scene (mm, y down), given in layout coordinates (y up). */
const place = (
  dx: number,
  dy: number,
  faceH: number,
  x: number,
  y: number,
  w: number,
  h: number,
): Rect => ({
  x0: dx + x,
  x1: dx + x + w,
  y0: dy + faceH - y - h,
  y1: dy + faceH - y,
});

export function plateSession(
  truth: PlateTruth,
  options: Partial<PlateSynthOptions> = {},
): { manifest: PlateManifest; images: Map<string, ImageLike> } {
  const o = { ...PLATE_SYNTH, ...options };
  const rnd = mulberry32(o.seed);
  const so: SynthOptions = {
    ...SYNTH_DEFAULTS,
    noise: o.noise,
    clickSigma: o.clickSigma,
  };
  const ppm = 4;
  const scene = () => new Scene(230 * ppm + 120, 170 * ppm + 80, ppm, rnd, so);
  // the printed marks of the boards and the mask (layout frame, y up); seen only where the face is lit from above
  const [inkK, inkW, inkMask] = [boardInlay(1), boardInlay(7), maskInlay()];
  const marked = (
    ink: { x0: number; y0: number; x1: number; y1: number }[],
    face: Rect,
    x: number,
    y: number,
  ) =>
    ink.some(
      (b) =>
        x - face.x0 > b.x0 &&
        x - face.x0 < b.x1 &&
        face.y1 - y > b.y0 &&
        face.y1 - y < b.y1,
    );
  const images = new Map<string, ImageLike>();
  const photos: Photo[] = [];
  const whole = (x: number, y: number, w: number, h: number): Rect => ({
    x0: x,
    y0: y,
    x1: x + w,
    y1: y + h,
  });
  const [bw, bh] = BOARD_SIZE;
  const [mw, mh] = MASK_SIZE;
  const boardK = whole(0, 0, bw, bh);
  const boardW = whole(bw + 8, 0, bw, bh);
  const greyR = whole(10, 75, 30, 30);
  const mask = whole(50, 75, mw, mh);
  const winRects = WINDOWS.map(([x, y]) =>
    place(
      mask.x0,
      mask.y0,
      mh,
      x - WINDOW_MM / 2,
      y - WINDOW_MM / 2,
      WINDOW_MM,
      WINDOW_MM,
    ),
  );
  for (const s of SESSION) {
    const sc = scene();
    const clicks: Photo['clicks'] = {};
    const photo: Photo = { ...s, file: `${s.id}.dng`, clicks };
    const lightAt = (x: number) =>
      o.gain * (1 + (o.gradient * (x - 100)) / 100);
    if (s.kind === 'front' || s.kind === 'rd') {
      clicks['board:K'] = sc.clicks(boardK);
      clicks['board:W'] = sc.clicks(boardW);
      clicks.grey = sc.clicks(greyR);
      const tiles =
        s.kind === 'front'
          ? boardPlacement(s.layout!).map((b) => {
              const [x, y] = PLACE_ORIGINS[b.place];
              const piece = PIECES.find((p) => p.n === b.tile)!;
              const board = b.board === 'K' ? boardK : boardW;
              return {
                id: piece.id,
                over: b.board,
                rect: place(
                  board.x0 + o.placeSd * sc.gauss(),
                  board.y0 + o.placeSd * sc.gauss(),
                  bh,
                  x + (TILE_MM - piece.size[0]) / 2,
                  y,
                  piece.size[0],
                  piece.size[1],
                ),
              };
            })
          : [];
      if (s.kind === 'rd') clicks.mask = sc.clicks(mask);
      images.set(
        s.id,
        sc.render((x, y) => {
          const light = lightAt(x);
          const t = tiles.find((q) => inside(q.rect, x, y));
          if (t) return times(truth.refl(t.id, t.over), light);
          if (inside(boardK, x, y))
            return grey((marked(inkK, boardK, x, y) ? BACK_W : BACK_K) * light);
          if (inside(boardW, x, y))
            return grey((marked(inkW, boardW, x, y) ? BACK_K : BACK_W) * light);
          if (inside(greyR, x, y)) return grey(R_GREY * light);
          if (s.kind === 'rd' && winRects.some((r) => inside(r, x, y)))
            return times(truth.rd, light);
          if (s.kind === 'rd' && inside(mask, x, y))
            return grey(
              (marked(inkMask, mask, x, y) ? BACK_W : BACK_K) * light,
            );
          return grey(0.3 * light);
        }),
      );
    } else {
      clicks.mask = sc.clicks(mask);
      const on = s.kind === 'on';
      const lit = s.kind !== 'off';
      const drift = on ? 1 + o.driftSd * sc.gauss() : 1;
      // lifting and replacing: fresh placement of the pieces in every frame that holds them
      const rects = winRects.map((r) => {
        const dx = o.placeSd * sc.gauss();
        const dy = o.placeSd * sc.gauss();
        const c = TILE_MM / 2;
        const mx = (r.x0 + r.x1) / 2 + dx;
        const my = (r.y0 + r.y1) / 2 + dy;
        return { x0: mx - c, x1: mx + c, y0: my - c, y1: my + c };
      });
      images.set(
        s.id,
        sc.render((x, y) => {
          const glare = lit ? o.flare * o.openLevel : 0;
          // room light on a piece's surface: seen in every frame that holds pieces
          const onPiece =
            s.kind !== 'empty' &&
            rects.slice(0, PIECES.length).some((r) => inside(r, x, y));
          const amb = o.dark + (onPiece ? 0.002 : 0);
          const i = winRects.findIndex((r) => inside(r, x, y));
          if (i < 0) return grey(amb + glare * drift);
          const piece = s.kind === 'empty' ? undefined : PIECES[i];
          const T: RGB = piece ? truth.T(piece.id) : [1, 1, 1];
          if (!lit) return grey(amb);
          return plus(times(T, o.openLevel * drift), amb + glare * drift);
        }),
      );
    }
    photos.push(photo);
  }
  return {
    manifest: { schema: MANIFEST, rehearsal: true, photos },
    images,
  };
}
