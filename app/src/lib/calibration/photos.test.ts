// The picture of the card a calibration keeps (photos.ts). 8-bit photos: read again, exactly the photo's reading.
// RAW accuracy: photos.slow.test.ts.
import { describe, expect, it } from 'vitest';
import {
  base,
  COV,
  plan,
  read,
  shoot,
} from '../../../tests/helpers/cardPictureScene';
import { measureCard } from './cardMeasure';
import { CLIP_LIN } from './measure';
import { cropRect, encodePicture, readPicture } from './photos';
import { decodeRegion } from './pictureCodec';

const SMALL = { width: 1400, height: 450, size: 0.6 };
const at = (w: number, x: number, y: number) => (y * w + x) * 4;

describe('the picture of a card', () => {
  it.each(['srgb', 'display-p3'] as const)(
    '8-bit %s: every kept value and the whole reading are the photo’s, bit for bit',
    async (colorSpace) => {
      const b = base(SMALL);
      const photo = { ...shoot(b, false, 1, 3), colorSpace };
      const paper = { x: 60, y: 60 };
      const shot = { image: photo, corners: b.corners, paper };
      const a = await encodePicture(shot, plan);
      expect(await encodePicture(shot, plan)).toEqual(a);
      const back = await readPicture(a);
      expect([back.width, back.height, back.colorSpace]).toEqual([
        photo.width,
        photo.height,
        colorSpace,
      ]);
      const g = cropRect(b.corners, photo, plan);
      for (let y = g.y; y < g.y + g.height; y++)
        for (let x = g.x; x < g.x + g.width; x++)
          for (let c = 0; c < 3; c++)
            if (
              back.data[at(photo.width, x, y) + c] !==
              photo.data[at(photo.width, x, y) + c]
            )
              throw new Error(`pixel ${x},${y} differs`);
      // outside the card and its margin nothing is kept
      expect(
        back.data[at(photo.width, photo.width - 1, photo.height - 1)],
      ).toBe(0);
      for (const missing of [undefined, { black: true }])
        expect(
          measureCard(
            { image: back, corners: b.corners, cornerCov: COV, paper, missing },
            plan,
          ),
        ).toEqual(
          measureCard(
            {
              image: photo,
              corners: b.corners,
              cornerCov: COV,
              paper,
              missing,
            },
            plan,
          ),
        );
    },
  );

  it('RAW: keeps clipped channels and the values the decoder cut at zero', async () => {
    const b = base(SMALL);
    const photo = shoot(b, true, 1, 5);
    const f32 = photo.dataF32 as Float32Array;
    // an over-exposed patch on the first cell, and values the decoder had cut at zero
    const g = cropRect(b.corners, photo, plan);
    const n = plan.nubs[0];
    const mid = {
      x: Math.round(
        b.corners[0].x +
          ((n.u0 + n.u1) / 2 / plan.width) * (b.corners[1].x - b.corners[0].x),
      ),
      y: Math.round(
        b.corners[0].y +
          ((n.v0 + n.v1) / 2 / plan.height) * (b.corners[3].y - b.corners[0].y),
      ),
    };
    for (let y = -30; y <= 30; y++)
      for (let x = -30; x <= 30; x++)
        f32[at(photo.width, mid.x + x, mid.y + y)] = CLIP_LIN * 1.001;
    const below = {
      at: Uint32Array.from({ length: 400 }, (_, i) => {
        const o =
          at(photo.width, g.x + 4 + (i % 20), g.y + 4 + Math.floor(i / 20)) + 2;
        f32[o] = 0;
        return o;
      }),
      by: new Float32Array(400).fill(-0.02),
    };
    const a = await encodePicture(
      { image: photo, below, corners: b.corners },
      plan,
    );
    const got = (await readPicture(a)).dataF32 as Float32Array;
    for (let y = -30; y <= 30; y++)
      for (let x = -30; x <= 30; x++) {
        const o = at(photo.width, mid.x + x, mid.y + y);
        expect(got[o] >= CLIP_LIN).toBe(true);
        expect(got[o + 1] >= CLIP_LIN).toBe(f32[o + 1] >= CLIP_LIN);
      }
    expect(read(await readPicture(a), b.corners).unreadable.has(0)).toBe(true);
    // the RAW reader cuts at zero; the negative values stay in the record
    const low = at(photo.width, g.x + 12, g.y + 12) + 2;
    expect(got[low]).toBe(0);
    const { rgb } = await decodeRegion(a.card);
    expect(rgb[(12 * a.card.width + 12) * 3 + 2]).toBeLessThan(-0.01);
    // nothing but the pixels and their geometry: no name, time, place or camera
    expect(Object.keys(a).sort()).toEqual([
      'card',
      'height',
      'space',
      'v',
      'width',
    ]);
  });
});
