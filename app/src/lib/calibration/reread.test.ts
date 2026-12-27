// The reading from stored verdicts (reread.ts) against measureCard, which it repeats, and on stored pictures.
import { describe, expect, it } from 'vitest';
import {
  base,
  cells,
  COV,
  plan,
  shoot,
} from '../../../tests/helpers/cardPictureScene';
import type { SceneOpts } from '../../../tests/helpers/cardScene';
import { cardReadings, measureCard } from './cardMeasure';
import { encodePicture, pxPerMm, shotFacts } from './photos';
import { pixCorrOf, readWithVerdicts, rereadShot } from './reread';
import { shrinkPicture } from './smallPicture';

const WIDE: SceneOpts = { width: 2400, height: 700, size: 0.875 };
const SCENES: [string, SceneOpts, boolean][] = [
  ['JPEG', WIDE, false],
  ['RAW', WIDE, true],
  ['uneven light', { ...WIDE, light: 0.4 }, false],
  ['glare', { ...WIDE, glare: { u: 40, v: 8, r: 9, k: 0.5 } }, false],
  ['shadow', { ...WIDE, shadow: { v: 14, k: 0.35 } }, true],
  ['tilted', { width: 2400, height: 900, size: 0.85, roll: 5, yaw: 8 }, false],
  ['small card', { width: 1400, height: 450, size: 0.8 }, false],
  ['clipped whites', { ...WIDE, light: 0.9 }, false],
];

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

describe('a card read with stored verdicts', () => {
  it.each(SCENES)(
    '%s: on the photo itself, the reading of measureCard',
    (_, o, raw) => {
      const { input, result } = shotOf(o, raw);
      expect(readWithVerdicts(input.image, input, plan, {}).nubs).toEqual(
        result.nubs,
      );
    },
  );

  it('a window without a stored verdict is judged by its whole strip', () => {
    const { input, result } = shotOf(WIDE, false);
    const older = Object.fromEntries(
      Object.entries(input.verdicts).filter(([k]) => !/^[kw]\d+$/.test(k)),
    );
    expect(Object.keys(older).length).toBeLessThan(
      Object.keys(input.verdicts).length,
    );
    expect(
      readWithVerdicts(input.image, { ...input, verdicts: older }, plan, {})
        .nubs,
    ).toEqual(result.nubs);
  });

  it('a refused window stays refused, whatever its pixels show', () => {
    const { input, result } = shotOf(WIDE, false);
    const first = cells(result).keys().next().value!;
    const verdicts = { ...input.verdicts, [`c${first}`]: 'g4' };
    expect(
      readWithVerdicts(input.image, { ...input, verdicts }, plan, {}).nubs.map(
        (n) => n.index,
      ),
    ).not.toContain(first);
  });

  it.each(SCENES.slice(0, 2))(
    '%s: the stored picture gives every accepted cell and no other',
    async (_, o, raw) => {
      const { input, result, b } = shotOf(o, raw);
      const facts = shotFacts(input, 1, plan);
      const full = await encodePicture(input, plan);
      const small = await shrinkPicture(full, pxPerMm(b.corners, plan));
      expect(pixCorrOf(small)).toBeGreaterThan(2 * pixCorrOf(full));
      const had = cardReadings(result, plan).map((n) => n.index);
      for (const p of [full, small]) {
        const nubs = (await rereadShot(p, facts, plan, {}))!;
        expect(nubs.map((n) => n.index)).toEqual(had);
      }
      if (!raw)
        expect(await rereadShot(full, facts, plan, {})).toEqual(
          cardReadings(result, plan),
        );
    },
  );

  it('a damaged picture, or one of another photo, is refused', async () => {
    const { input } = shotOf(WIDE, false);
    const facts = shotFacts(input, 1, plan);
    const picture = await encodePicture(input, plan);
    const damaged = {
      ...picture,
      card: { ...picture.card, data: picture.card.data.slice(0, 100) },
    };
    expect(await rereadShot(damaged, facts, plan, {})).toBeUndefined();
    const moved = { ...facts, crop: { ...facts.crop, x: facts.crop.x + 1 } };
    expect(await rereadShot(picture, moved, plan, {})).toBeUndefined();
    // the same size and place, other patches
    const other = {
      ...picture,
      card: (
        await encodePicture(
          {
            ...input,
            image: {
              ...input.image,
              data: Uint8ClampedArray.from(input.image.data, (v, i) =>
                i % 4 === 3 ? v : 255 - v,
              ),
            },
          },
          plan,
        )
      ).card,
    };
    expect((await rereadShot(other, facts, plan, {}))?.length ?? 0).toBe(0);
  });
});
