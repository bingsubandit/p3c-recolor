// The small picture of the card a calibration keeps (photos.ts). Its accuracy: photos.slow.test.ts.
import { describe, expect, it } from 'vitest';
import {
  base,
  cells,
  COV,
  plan,
  read,
  shoot,
} from '../../../tests/helpers/cardPictureScene';
import { measureCard } from './cardMeasure';
import {
  axisCorrelationGain,
  cropGeometry,
  encodePicture,
  pixCorrOf,
  readPicture,
} from './photos';

describe('the small picture of a card', () => {
  it('corrects the noise correlation by the factor of its resize', () => {
    expect(pixCorrOf(1, 1)).toBe(6);
    expect(axisCorrelationGain(1)).toBe(1);
    expect(pixCorrOf(2, 2)).toBeCloseTo(15.9, 1);
    expect(pixCorrOf(3, 3)).toBeCloseTo(23.8, 1);
    expect(pixCorrOf(4, 4)).toBeCloseTo(42.2, 1);
  });

  it('keeps the same bytes for the same photo, cuts the crop at the frame and keeps clipped areas and negatives', async () => {
    const b = base({ width: 1400, height: 450, size: 0.8 });
    const photo = shoot(b, true, 1, 5);
    const f32 = photo.dataF32 as Float32Array;
    // an over-exposed patch on the first cell, and one value the decoder had cut at zero
    const g = cropGeometry(b.corners, photo, plan);
    const at = (x: number, y: number) => (y * photo.width + x) * 4;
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
        for (let c = 0; c < 3; c++) f32[at(mid.x + x, mid.y + y) + c] = 1.2;
    const below = {
      at: Uint32Array.from({ length: 400 }, (_, i) => {
        const x = g.x + 4 + (i % 20),
          y = g.y + 4 + Math.floor(i / 20);
        f32[at(x, y) + 2] = 0;
        return at(x, y) + 2;
      }),
      by: new Float32Array(400).fill(-0.02),
    };
    const shot = { image: photo, below, corners: b.corners };
    const a = await encodePicture(shot, plan);
    expect(await encodePicture(shot, plan)).toEqual(a);
    const back = await readPicture(a);
    expect([back.width, back.height]).toEqual([photo.width, photo.height]);
    const got = back.dataF32 as Float32Array;
    expect(got[at(mid.x, mid.y)]).toBeGreaterThan(0.99);
    const m = read(back, b.corners);
    expect(m.unreadable.has(0)).toBe(true);
    // the RAW reader cuts at zero; the negative values stay in the record
    expect(got[at(g.x + 12, g.y + 12) + 2]).toBe(0);
    const positive = await readPicture({ ...a, space: 'srgb' });
    expect(
      (positive.dataF32 as Float32Array)[at(g.x + 12, g.y + 12) + 2],
    ).toBeLessThan(-0.01);
    // nothing but the region data and geometry: no name, time, place or camera
    expect(Object.keys(a).sort()).toEqual([
      'card',
      'height',
      'space',
      'v',
      'width',
    ]);
  });

  it('keeps the marked paper', async () => {
    const b = base({ width: 1400, height: 450, size: 0.6 });
    const photo = shoot(b, false, 1, 2);
    const paper = { x: 60, y: 60 };
    const a = await encodePicture(
      { image: photo, corners: b.corners, paper },
      plan,
    );
    const was = measureCard(
      {
        image: photo,
        corners: b.corners,
        cornerCov: COV,
        paper,
        missing: { black: true },
      },
      plan,
    );
    const is = measureCard(
      {
        image: await readPicture(a),
        corners: b.corners,
        cornerCov: COV,
        paper,
        missing: { black: true },
      },
      plan,
    );
    expect(is.method).toBe(was.method);
    for (let i = 0; i < plan.cells; i++)
      for (let c = 0; c < 3; c++)
        expect(
          Math.abs(cells(is).get(i)!.lin[c] - cells(was).get(i)!.lin[c]),
        ).toBeLessThan(0.02);
  });
});
