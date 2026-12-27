// The reading of a small copy (reread.ts) against the truth of synthetic cards.
import { describe, expect, it } from 'vitest';
import {
  base,
  cells,
  COV,
  plan,
  shoot,
  truthOf,
} from '../../../tests/helpers/cardPictureScene';
import type { SceneOpts } from '../../../tests/helpers/cardScene';
import { measureCard } from './cardMeasure';
import { encodePicture, pxPerMm, shotFacts } from './photos';
import { rereadShot } from './reread';
import { shrinkPicture } from './smallPicture';

const WIDE: SceneOpts = { width: 2400, height: 700, size: 0.875 };
const shotOf = (o: SceneOpts, raw: boolean, seed = 1) => {
  const b = base(o);
  const image = shoot(b, raw, 1, seed);
  const verdicts: Record<string, string> = {};
  const shot = {
    image,
    corners: b.corners,
    cornerCov: COV,
    missing: { black: false, white: false },
    paper: { x: 30, y: 30 },
  };
  const result = measureCard(shot, plan, undefined, verdicts);
  return {
    b,
    result,
    input: {
      ...shot,
      verdicts,
      front: false,
      issues: [],
      result,
    },
  };
};

describe('a small copy of a card picture', () => {
  // the criterion of the stored picture (photos.slow.test.ts): the squared error against the truth at most 11 % up
  it.each([
    ['JPEG', false],
    ['RAW', true],
  ] as const)(
    '%s: a small copy reads the cells as well as the photo',
    async (_, raw) => {
      let full = 0,
        small = 0;
      const b = base(WIDE);
      const truth = truthOf(b, raw, 1);
      for (let seed = 1; seed <= 4; seed++) {
        const { input, result } = shotOf(WIDE, raw, seed);
        const facts = shotFacts(input, 1, plan);
        const picture = await shrinkPicture(
          await encodePicture(input, plan),
          pxPerMm(b.corners, plan),
        );
        const nubs = (await rereadShot(picture, facts, plan, {}))!;
        const was = cells(result);
        for (const n of nubs.filter((x) => x.index < plan.cells))
          for (let c = 0; c < 3; c++) {
            const t = truth.get(n.index)![c],
              before = was.get(n.index)!;
            full += ((before.lin[c] - t) / before.se![c]) ** 2;
            small += ((n.lin[c] - t) / before.se![c]) ** 2;
          }
      }
      expect(small / full).toBeLessThan(1.11);
    },
  );
});
