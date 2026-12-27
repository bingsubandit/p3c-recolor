// Reading the stored card picture (photos.ts) against the full-size photo, on synthetic cards with known truth.
import { describe, expect, it } from 'vitest';
import {
  base,
  bytes,
  cells,
  cellWindow,
  meanLight,
  plan,
  read,
  shoot,
  truthOf,
} from '../../../tests/helpers/cardPictureScene';
import type { SceneOpts } from '../../../tests/helpers/cardScene';
import { encodePicture, pxPerMm, readPicture } from './photos';
import { shrinkPicture } from './smallPicture';

const CARD_2100: SceneOpts = { width: 2400, height: 700, size: 0.875 };
const SCENES: {
  name: string;
  o: SceneOpts;
  raw: boolean;
  noise: number;
}[] = [
  { name: 'JPEG', o: CARD_2100, raw: false, noise: 1 },
  {
    name: 'JPEG, uneven light',
    o: { ...CARD_2100, light: 0.4 },
    raw: false,
    noise: 1,
  },
  { name: 'RAW', o: CARD_2100, raw: true, noise: 1 },
  { name: 'RAW, noisy', o: CARD_2100, raw: true, noise: 2.5 },
  {
    name: 'RAW, tilted',
    o: { width: 2400, height: 900, size: 0.85, roll: 5, yaw: 8, pitch: 8 },
    raw: true,
    noise: 1,
  },
  {
    name: 'JPEG, small card',
    o: { width: 1400, height: 450, size: 0.8 },
    raw: false,
    noise: 1,
  },
];

const measure = (m: ReturnType<typeof read>) => ({
  ...m,
  unreadable: [...m.unreadable],
});

describe('the picture of a card, read again', () => {
  it.each(SCENES.filter((s) => !s.raw))(
    '$name: the reading of the photo itself',
    async ({ o, noise }) => {
      const b = base(o);
      const photo = shoot(b, false, noise, 1);
      const picture = await encodePicture(
        { image: photo, corners: b.corners },
        plan,
      );
      expect(measure(read(await readPicture(picture), b.corners))).toEqual(
        measure(read(photo, b.corners)),
      );
    },
  );

  it.each(SCENES.filter((s) => s.raw))(
    '$name: reads as well as the photo, no cell lost or newly accepted',
    async ({ name, o, noise }) => {
      const b = base(o);
      const truth = truthOf(b, true, noise);
      expect(truth.size).toBe(plan.cells);
      let full = 0,
        small = 0;
      for (let seed = 1; seed <= 8; seed++) {
        const photo = shoot(b, true, noise, seed);
        const picture = await encodePicture(
          { image: photo, corners: b.corners },
          plan,
        );
        expect(bytes(picture)).toBeLessThan(2.5e6);
        const before = read(photo, b.corners);
        const after = read(await readPicture(picture), b.corners);
        for (const i of before.unreadable.keys())
          expect(after.unreadable.has(i), `${name}: cell ${i} accepted`).toBe(
            true,
          );
        const now = cells(after);
        for (const [i, was] of cells(before)) {
          const is = now.get(i);
          expect(is, `${name}: cell ${i} lost`).toBeDefined();
          for (let c = 0; c < 3; c++) {
            const t = truth.get(i)![c];
            full += ((was.lin[c] - t) / was.se![c]) ** 2;
            small += ((is!.lin[c] - t) / was.se![c]) ** 2;
          }
        }
      }
      expect(small / full).toBeLessThan(1.11);
    },
  );
});

// The copy a setup file carries (smallPicture.ts). Limit sqrt(2 / 46): the share of the repeat variance that can
// not be told from none, with the variance of 16 cells known from 46 degrees of freedom.
describe('the small copy of a card picture, against the full one', () => {
  it.each(SCENES.filter((s) => !s.name.includes('small')))(
    '$name: the light of each cell, over 3 photos',
    async ({ o, raw, noise }) => {
      const b = base(o);
      const windows = plan.nubs
        .slice(0, plan.cells)
        .map((n) => cellWindow(b, n));
      const full: number[][] = [],
        small: number[][] = [];
      for (let seed = 1; seed <= 6; seed++) {
        const picture = await encodePicture(
          { image: shoot(b, raw, noise, seed), corners: b.corners },
          plan,
        );
        const copy = await shrinkPicture(picture, pxPerMm(b.corners, plan));
        full.push(meanLight(await readPicture(picture), windows));
        small.push(meanLight(await readPicture(copy), windows));
      }
      let change = 0,
        repeat = 0;
      full[0].forEach((_, v) => {
        const mean3 = (a: number[][]) => (a[0][v] + a[1][v] + a[2][v]) / 3;
        const all = full.map((a) => a[v]);
        const m = all.reduce((s, x) => s + x, 0) / all.length;
        repeat +=
          all.reduce((s, x) => s + (x - m) ** 2, 0) / (all.length - 1) / 3;
        change += (mean3(small) - mean3(full)) ** 2;
      });
      expect(change / repeat).toBeLessThanOrEqual(Math.sqrt(2 / 46));
    },
  );
});
