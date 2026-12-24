// The half-turn of a card with symmetric strips (cardDetect.ts, Dec 24): under a dark cloth the background can be
// darker than the card's foot, and the foot test alone then returns the card turned, without a warning.
import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import { planCard } from './card';
import { detectCard } from './cardDetect';
import type { ImageLike } from './measure';
import { applyOrientation } from './raw/orient';

const plan = planCard();

const photo = (background: number | undefined) => {
  const r = renderCardPhoto(plan, { background, gradientX: 0.1 });
  const p = PNG.sync.read(r.png);
  const image: ImageLike = { width: p.width, height: p.height, data: p.data };
  return { image, corners: r.corners };
};

/** The image turned by half a turn, and where the card's corners (in card order) then lie. */
const turned = ({ image, corners }: ReturnType<typeof photo>) => {
  const { width: w, height: h } = image;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++)
    for (let c = 0; c < 4; c++)
      data[4 * (w * h - 1 - i) + c] = image.data[4 * i + c];
  return {
    image: { width: w, height: h, data } as ImageLike,
    corners: corners.map((c) => ({ x: w - c.x, y: h - c.y })),
  };
};

/** largest distance of the detected corners from the true ones, in card order */
const error = (sc: ReturnType<typeof photo> | ReturnType<typeof turned>) => {
  const d = detectCard(sc.image, plan);
  expect(d.corners, d.reasons.join()).toBeDefined();
  return Math.max(
    ...d.corners!.map((p, i) =>
      Math.hypot(p.x - sc.corners[i].x, p.y - sc.corners[i].y),
    ),
  );
};

describe('card detection: which end is the foot', () => {
  it.each([0.25, 0.5, 0.8, 1, 2, undefined])(
    'an upright card on a background of %s x the foot (undefined: paper) is returned upright',
    (k) => {
      expect(error(photo(k))).toBeLessThanOrEqual(1.5);
    },
  );

  it('the covariance is in the order of the returned corners (dark cloth against paper)', () => {
    const d = detectCard(photo(0.25).image, plan);
    const p = detectCard(photo(undefined).image, plan);
    // same card, same geometry: each corner's variance is of the same order in both
    for (let i = 0; i < 8; i++)
      expect(d.cov![i][i] / p.cov![i][i]).toBeLessThan(10);
  });

  it('a card that stands on its head in the photo, on a light background, is still read by its foot', () => {
    expect(error(turned(photo(undefined)))).toBeLessThanOrEqual(1.5);
  });

  it('a photo stored turned (EXIF orientation 3) is turned upright by the decoder and then read upright', () => {
    const up = photo(0.25);
    const stored = turned(up).image;
    const upright = applyOrientation(
      { ...stored, dataF32: new Float32Array(stored.data.length) } as never,
      3,
    ) as unknown as ImageLike;
    expect(error({ image: upright, corners: up.corners })).toBeLessThanOrEqual(
      1.5,
    );
  });
});
