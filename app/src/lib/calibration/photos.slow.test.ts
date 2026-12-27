// Reading the stored card picture (photos.ts) against the full-size photo, on synthetic cards with known truth.
import { describe, expect, it } from 'vitest';
import {
  base,
  bytes,
  cells,
  plan,
  read,
  shoot,
  truthOf,
} from '../../../tests/helpers/cardPictureScene';
import type { SceneOpts } from '../../../tests/helpers/cardScene';
import { encodePicture, readPicture } from './photos';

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

describe('the small picture of a card, read again', () => {
  it.each(SCENES)(
    '$name: reads as well as the full-size photo, within 0.3 MB',
    async ({ name, o, raw, noise }) => {
      const b = base(o);
      const truth = truthOf(b, raw, noise);
      expect(truth.size).toBe(plan.cells);
      let full = 0,
        small = 0;
      for (let seed = 1; seed <= 3; seed++) {
        const photo = shoot(b, raw, noise, seed);
        const picture = await encodePicture(
          { image: photo, corners: b.corners },
          plan,
        );
        expect(bytes(picture)).toBeLessThan(0.3e6);
        const before = cells(read(photo, b.corners));
        const after = cells(read(await readPicture(picture), b.corners));
        for (const [i, was] of before) {
          const is = after.get(i);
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
