import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import {
  renderCardPhoto,
  type CardPhotoOpts,
} from '../../../tests/helpers/cardPhoto';
import { planCard } from './card';
import { outlineFault } from './cardEnds';
import { cardHomography, project, type Corners } from './cardMeasure';
import type { ImageLike } from './measure';

const plan = planCard();
const period = plan.strips[2].u0;

/** the card photo with `pad` px of plain background added at both sides (more than a period of the card) */
function scene(opts: CardPhotoOpts = {}, pad = 300) {
  const made = renderCardPhoto(plan, opts);
  const png = PNG.sync.read(made.png);
  const width = png.width + 2 * pad;
  const data = new Uint8ClampedArray(width * png.height * 4);
  for (let y = 0; y < png.height; y++)
    for (let x = 0; x < width; x++) {
      const from =
        (y * png.width + Math.min(png.width - 1, Math.max(0, x - pad))) * 4;
      data.set(png.data.subarray(from, from + 4), (y * width + x) * 4);
    }
  const image: ImageLike = { width, height: png.height, data };
  const corners = made.corners.map((p) => ({
    x: p.x + pad,
    y: p.y,
  })) as Corners;
  const H = cardHomography(plan.width, plan.height, corners)!;
  /** the outline `du` mm along the card */
  const moved = (du: number): Corners =>
    [
      [0, 0],
      [plan.width, 0],
      [plan.width, plan.height],
      [0, plan.height],
    ].map(([u, v]) => project(H, u + du, v)) as Corners;
  return { image, corners, H, moved };
}

/** paint the card columns u0..u1 and rows v0..v1 (mm) one grey */
function paint(
  { image, H }: ReturnType<typeof scene>,
  [u0, u1]: number[],
  [v0, v1]: number[],
  grey: number,
) {
  const data = image.data as Uint8ClampedArray;
  for (let u = u0; u <= u1; u += 0.05)
    for (let v = v0; v <= v1; v += 0.05) {
      const p = project(H, u, v);
      if (p.x < 0 || p.x >= image.width || p.y < 0 || p.y >= image.height)
        continue;
      const i = (Math.round(p.y) * image.width + Math.round(p.x)) * 4;
      data.fill(grey, i, i + 3);
    }
}

/** the picture without its first `dx` columns */
function cropLeft(image: ImageLike, dx: number): ImageLike {
  const width = image.width - dx;
  const data = new Uint8ClampedArray(width * image.height * 4);
  for (let y = 0; y < image.height; y++)
    for (let i = 0; i < width * 4; i++)
      data[y * width * 4 + i] = image.data[(y * image.width + dx) * 4 + i];
  return { width, height: image.height, data };
}
const shiftX = (c: Corners, dx: number) =>
  c.map((p) => ({ x: p.x - dx, y: p.y })) as Corners;

/** the picture turned a quarter clockwise, and a point with it */
function turn(image: ImageLike, c: Corners) {
  const { width: w, height: h } = image;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let k = 0; k < 4; k++)
        data[(x * h + (h - 1 - y)) * 4 + k] = image.data[(y * w + x) * 4 + k];
  return {
    image: { width: h, height: w, data },
    corners: c.map((p) => ({ x: h - 1 - p.y, y: p.x })) as Corners,
  };
}

// paper beside the card, a background as dark as the foot, and one between black and white
const BACKGROUNDS = [undefined, 1, 12];

describe('outlineFault', () => {
  it('finds no fault with the outline on the card', () => {
    for (const background of BACKGROUNDS) {
      const s = scene({ background });
      expect(outlineFault(s.image, s.corners, plan)).toBeUndefined();
    }
  });

  it('names the edge that cuts the card off when the outline sits a period into the background', () => {
    for (const background of BACKGROUNDS) {
      const s = scene({ background });
      // the card's left third is outside the picture; the reader found it one period to the right
      const dx = Math.round(project(s.H, period * 0.8, 10).x);
      const image = cropLeft(s.image, dx);
      const corners = shiftX(s.moved(period), dx);
      expect(outlineFault(image, corners, plan)).toEqual({ edge: 'left' });
      const turned = turn(image, corners);
      expect(outlineFault(turned.image, turned.corners, plan)).toEqual({
        edge: 'top',
      });
    }
  });

  it('does not take two halves of background for a pair', () => {
    // dark behind the upper half, bright behind the lower: each window of a pair has a half that would pass alone
    const s = scene({ background: 1 });
    const dx = Math.round(project(s.H, period * 0.8, 10).x);
    const image = cropLeft(s.image, dx);
    const corners = shiftX(s.moved(period), dx);
    paint(
      { ...s, image, H: cardHomography(plan.width, plan.height, corners)! },
      [plan.width - period + 1, plan.width],
      [plan.height / 2, plan.height],
      110,
    );
    expect(outlineFault(image, corners, plan)).toEqual({ edge: 'left' });
  });

  it('refuses an outline moved by a period although the whole card is in the picture', () => {
    for (const background of BACKGROUNDS) {
      const s = scene({ background });
      for (const du of [-period, period])
        expect(outlineFault(s.image, s.moved(du), plan)).toBeDefined();
    }
  });

  it('leaves a covered or glaring end strip to the measurement', () => {
    const last = plan.strips.at(-1)!;
    const white = plan.strips.at(-2)!;
    // a finger over the last white strip: the moved outline has no strips of its own there
    const covered = scene();
    paint(covered, [white.u0, white.u1], [0, plan.height], 60);
    expect(outlineFault(covered.image, covered.corners, plan)).toBeUndefined();
    // over one row only, the other row still shows the strip, however close the picture's edge is
    const near = scene({}, 0);
    paint(near, [white.u0, white.u1], [0, plan.height / 2], 60);
    expect(outlineFault(near.image, near.corners, plan)).toBeUndefined();
    // over both rows with no room for the moved outline it cannot be told from a card cut off
    paint(near, [white.u0, white.u1], [0, plan.height], 60);
    expect(outlineFault(near.image, near.corners, plan)).toEqual({
      edge: 'left',
    });
    // a sheen on one row of the outer black strip
    const sheen = scene();
    paint(sheen, [last.u0, last.u1], [0, plan.height / 2], 190);
    expect(outlineFault(sheen.image, sheen.corners, plan)).toBeUndefined();
  });
});
