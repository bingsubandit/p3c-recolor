// Synthetic "photo" of the calibration card, rendered from the card layout (lib/calibration/card.ts): flat
// patches of the PREDICTED colours (cyan, magenta and yellow pushed away from the prediction, a "different
// printer"), black and white strips, a plain dark foot and a paper background, all under a lighting gradient
// (brighter to the right and towards the top) and a slight perspective. The tests check the path, not the
// accuracy. Regenerate the e2e fixture with `UPDATE_FIXTURES=1 npx vitest run src/lib/calibration/card.test.ts`.
import { PNG } from 'pngjs';
import { hexToLin, linToHex } from '../../src/lib/color';
import type { CardPlan } from '../../src/lib/calibration/card';
import type { Corners } from '../../src/lib/calibration/cardMeasure';
import { cardHomography } from '../../src/lib/calibration/cardMeasure';

export const CARD_PHOTO_W = 1200;
export const CARD_PHOTO_H = 420;

export interface CardPhotoOpts {
  /** lighting: left-to-right and top-to-bottom factors (1 = flat light) */
  gradientX?: number;
  gradientY?: number;
  /** push the coloured solos away from the prediction */
  shift?: boolean;
  /** factor on the linear reading of a cell, from its recipe slots (a leak removed by an occluder: < 1) */
  cellScale?: (slots: number[]) => number;
  /**
   * a black occluder in the photo (card mm; the card fills the photo's width, 1 mm is about 8 px):
   * 'behind' = a card behind it, 15 mm wider on both sides, its top edge flush with the card's top edge
   * (a dark band above the card turned the detector before Dec 24),
   * 'above' = a 6 mm dark band above the card (darker than the foot; read upright since Dec 24),
   * 'top' = the edge of a thin sheet lying on the top face, seen as a 1 mm dark line above the card
   */
  occluder?: 'behind' | 'top' | 'above';
  /** the front tab in the middle of the foot, drawn below this photo's foot: larger than the printed tab looks */
  tab?: boolean;
  /** turns the card in the photo about its centre, degrees */
  tilt?: number;
  /** moves the card down, px (to cut the tab off at the frame) */
  shiftY?: number;
  /** a plain background instead of paper: its linear reflectance as a multiple of the dark foot's */
  background?: number;
}

function inv3(m: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h,
    B = -(d * i - f * g),
    C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    A / det,
    -(b * i - c * h) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    -(a * f - c * d) / det,
    C / det,
    -(a * h - b * g) / det,
    (a * e - b * d) / det,
  ];
}

export function renderCardPhoto(
  plan: CardPlan,
  opts: CardPhotoOpts = {},
): { png: Buffer; corners: Corners } {
  const gx = opts.gradientX ?? 0.25,
    gy = opts.gradientY ?? 0.1;
  const W = CARD_PHOTO_W;
  const s = 1000 / plan.width;
  const cardH = plan.height * s;
  // a taller card (a 3-row swatch card) or a narrower one gets a taller photo
  const H =
    Math.max(CARD_PHOTO_H, Math.ceil(60 + cardH + 90)) + (opts.tilt ? 120 : 0);
  const a = ((opts.tilt ?? 0) * Math.PI) / 180;
  const cy = 60 + cardH / 2;
  const corners = [
    { x: 110, y: 60 },
    { x: 1090, y: 55 },
    { x: 1100, y: 60 + cardH },
    { x: 100, y: 65 + cardH },
  ].map(({ x, y }) => ({
    x: 600 + (x - 600) * Math.cos(a) - (y - cy) * Math.sin(a),
    y:
      cy +
      (x - 600) * Math.sin(a) +
      (y - cy) * Math.cos(a) +
      (opts.shiftY ?? 0),
  })) as Corners;
  const Hm = cardHomography(plan.width, plan.height, corners)!;
  const Hi = inv3([...Hm, 1]);
  const png = new PNG({ width: W, height: H });
  const paper = hexToLin('#d9d6cf');
  const kHex = plan.nubs.find((n) => n.kind === 'black')?.hex ?? '#151515';
  const wHex = plan.nubs.find((n) => n.kind === 'white')?.hex ?? '#e8e8e8';
  const foot = hexToLin('#141414');
  const colorOf = (hex: string, solo: boolean) => {
    const l = hexToLin(hex);
    return opts.shift && solo
      ? l.map((v, c) => Math.min(1, v * [0.8, 1.15, 0.9][c]))
      : l;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = Hi[6] * x + Hi[7] * y + Hi[8];
      const u = (Hi[0] * x + Hi[1] * y + Hi[2]) / d;
      const v = (Hi[3] * x + Hi[4] * y + Hi[5]) / d;
      let lin: number[] | undefined;
      if (u >= 0 && u <= plan.width && v >= 0 && v <= plan.height) {
        const st = plan.strips.find((q) => u >= q.u0 && u <= q.u1);
        if (st) lin = hexToLin(st.kind === 'black' ? kHex : wHex);
        else {
          const n = plan.nubs
            .slice(0, plan.cells)
            .find((q) => u >= q.u0 && u <= q.u1 && v >= q.v0 && v <= q.v1);
          lin = n
            ? colorOf(
                n.hex,
                n.recipe.slots.length === 1 && n.recipe.slots[0] <= 3,
              ).map((c) => c * (opts.cellScale?.(n.recipe.slots) ?? 1))
            : hexToLin('#202020');
        }
      } else if (
        u >= -4 &&
        u <= plan.width + 4 &&
        v > plan.height &&
        v < plan.height + 6
      )
        lin = foot;
      else if (
        opts.tab &&
        Math.abs(u - plan.width / 2) <= 4 &&
        v >= plan.height + 6 &&
        v < plan.height + 8
      )
        lin = foot;
      else if (
        (opts.occluder === 'behind' &&
          u >= -15 &&
          u <= plan.width + 15 &&
          v >= 0 &&
          v <= plan.height) ||
        (opts.occluder === 'above' &&
          u >= -15 &&
          u <= plan.width + 15 &&
          v >= -6 &&
          v < 0) ||
        (opts.occluder === 'top' &&
          u >= 0 &&
          u <= plan.width &&
          v >= -1 &&
          v < 0)
      )
        lin = hexToLin('#0c0c0c');
      else
        lin =
          opts.background === undefined
            ? paper
            : foot.map((c) => c * opts.background!);
      const g = 0.82 * (1 + gx * (x / W - 0.5) - gy * (y / H - 0.5)); // exposure kept below the clip level
      const hex = linToHex(
        lin.map((c) => Math.min(1, c * g)) as [number, number, number],
      );
      const i = (y * W + x) * 4;
      for (let k = 0; k < 3; k++)
        png.data[i + k] = parseInt(hex.slice(1 + 2 * k, 3 + 2 * k), 16);
      png.data[i + 3] = 255;
    }
  return { png: PNG.sync.write(png), corners };
}
