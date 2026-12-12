// Synthetic "photo" of the pieces of the user calibration plate, rendered from the plate layout (R3 fixture).
// The e2e test is for the code path (photo -> clicks -> fit -> table applied -> preview changes), not for
// accuracy: every nub is a flat patch of its PREDICTED colour, except that the cyan, magenta and yellow
// nubs are pushed away from the prediction (a "different printer"), so the fit has something to move.
// Each piece is its own photo (1200 x 420): a paper-coloured background, the piece's dark base along the
// bottom, the nubs side by side (12 mm cylinders, 14 mm pitch, 18 mm wall with the 3 mm black and 7 mm white band at the bottom, 6 mm cone on top) from the
// camera's front view. Regenerate with `UPDATE_FIXTURES=1 npx vitest run src/lib/calibration/userPlate.test.ts`.
import { PNG } from 'pngjs';
import { hexToLin, linToHex } from '../../src/lib/color';
import type { CalPlan } from '../../src/lib/calibration/print';
import { STRIP } from '../../src/lib/strip';

export const PHOTO_W = 1200;
export const PHOTO_H = 420;
const MARGIN_X = 110;
const BASE_Y = 350; // top of the base, image y
const BASE_H = 40;

export interface PieceClicks {
  first: { x: number; y: number };
  last: { x: number; y: number };
}

/** What the "other printer" does to a nub: colored filaments read off from their predictions. */
function shifted(hex: string, isColored: boolean): string {
  if (!isColored) return hex;
  const l = hexToLin(hex);
  const f = [0.8, 1.15, 0.9];
  return linToHex(l.map((v, c) => Math.min(1, v * f[c])));
}

export function renderPiecePhoto(piece: CalPlan): {
  png: Buffer;
  clicks: PieceClicks;
} {
  const n = piece.nubs.length;
  const pitch = (PHOTO_W - 2 * MARGIN_X) / (n - 1);
  const s = pitch / STRIP.pitch; // px per mm
  const png = new PNG({ width: PHOTO_W, height: PHOTO_H });
  const put = (x: number, y: number, rgb: number[]) => {
    if (x < 0 || y < 0 || x >= PHOTO_W || y >= PHOTO_H) return;
    const i = (Math.round(y) * PHOTO_W + Math.round(x)) * 4;
    png.data[i] = rgb[0];
    png.data[i + 1] = rgb[1];
    png.data[i + 2] = rgb[2];
    png.data[i + 3] = 255;
  };
  const rgbOf = (hex: string) =>
    [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const fill = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    hex: string,
  ) => {
    const c = rgbOf(hex);
    for (let y = Math.floor(y0); y < y1; y++)
      for (let x = Math.floor(x0); x < x1; x++) put(x, y, c);
  };
  fill(0, 0, PHOTO_W, PHOTO_H, '#d9d6cf'); // paper / table
  fill(40, BASE_Y, PHOTO_W - 40, BASE_Y + BASE_H, '#131313'); // the piece's base
  const wall = STRIP.bandedWallHeight * s;
  const cone = STRIP.coneHeight * s;
  const half = (STRIP.nubDiameter / 2) * s;
  const kHex = piece.nubs.find((n) => n.kind === 'black')!.hex;
  const wHex = piece.nubs.find((n) => n.kind === 'white')!.hex;
  const kTop = STRIP.refBandK * s;
  const wTop = (STRIP.refBandK + STRIP.refBandW) * s;
  piece.nubs.forEach((nub, i) => {
    const cx = MARGIN_X + i * pitch;
    const hex = shifted(
      nub.hex,
      nub.kind === 'recipe' &&
        nub.recipe.slots.length === 1 &&
        nub.recipe.slots[0] <= 3,
    );
    // bottom to top: K band, W band, colour (black nub: all K; white nub: K band then all W)
    const bands: [number, number, string][] =
      nub.kind === 'black'
        ? [[0, wall, kHex]]
        : nub.kind === 'white'
          ? [
              [0, kTop, kHex],
              [kTop, wall, wHex],
            ]
          : [
              [0, kTop, kHex],
              [kTop, wTop, wHex],
              [wTop, wall, hex],
            ];
    for (const [z0, z1, h] of bands)
      fill(cx - half, BASE_Y - z1, cx + half, BASE_Y - z0, h);
    const c = rgbOf(
      nub.kind === 'black' ? kHex : nub.kind === 'white' ? wHex : hex,
    );
    for (let y = 0; y < cone; y++) {
      const w = half * (1 - y / cone);
      for (let x = Math.ceil(cx - w); x <= cx + w; x++)
        put(x, BASE_Y - wall - 1 - y, c);
    }
  });
  // the click is the middle of the colour wall: above the bands, below the cone (bandMarkerZ)
  const y =
    BASE_Y -
    ((STRIP.refBandK + STRIP.refBandW + STRIP.bandedWallHeight) / 2) * s;
  return {
    png: PNG.sync.write(png),
    clicks: {
      first: { x: MARGIN_X, y },
      last: { x: MARGIN_X + (n - 1) * pitch, y },
    },
  };
}
