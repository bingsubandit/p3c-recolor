import { describe, expect, it } from 'vitest';
import { planCard } from './card';
import { levelsOf, quadHomography, readWindows } from './cardDetectV2';
import { photoClutter } from './cardEdges';
import { lensOf, poseFromHomography, shiftPose } from './cardPose';
import { cardScore, type Photo } from './cardScore';
import { renderScene } from '../../../tests/helpers/cardScene';
import { finderRefusal, needsRetake, shortIssue } from './cardFinder';
import type { Quad } from './cardDetect';
import type { QualityIssue } from './photoQuality';
import { recalculationOn, staleFrom } from './recalculate';
import { FINDER_READ, stamps, STAGES } from './stages';

const plan = planCard();
/** the card face at 10 px per mm, moved by (du, dv) mm and `tall` times as high */
const at = (du = 0, dv = 0, tall = 1): Quad => {
  const x = [du * 10, (plan.width + du) * 10];
  const mid = (plan.height / 2 + dv) * 10,
    half = plan.height * 5 * tall;
  return [
    { x: x[0], y: mid - half },
    { x: x[1], y: mid - half },
    { x: x[1], y: mid + half },
    { x: x[0], y: mid + half },
  ];
};

describe('placements that read the same', () => {
  const same = readWindows(plan, at());
  it('a taller fit of the same card, over its top face and foot, is no other place', () => {
    expect(same(at())).toBe(true);
    expect(same(at(0, 0, 1.3))).toBe(true);
    expect(same(at(0.3, 0.5, 1.2))).toBe(true);
  });
  it('a fit a column, a strip period or a row away is another place', () => {
    const column = plan.strips[1].u0 - plan.strips[0].u0;
    expect(same(at(column))).toBe(false);
    expect(same(at(2 * column))).toBe(false);
    expect(same(at(0, plan.height / 2))).toBe(false);
    // turned half round, every patch is another's
    const q = at();
    expect(same([q[2], q[3], q[0], q[1]])).toBe(false);
    // twice as high: the outer rows' windows lie beyond the face the other fit reads
    expect(same(at(0, 0, 0.5))).toBe(false);
  });
});

describe('evidence', () => {
  const plan = planCard();
  const photoOf = (image: Parameters<typeof levelsOf>[0]): Photo => {
    const lv = levelsOf(image)[2];
    return {
      lv,
      lens: lensOf(image.width, image.height),
      clutter: photoClutter(lv),
      width: image.width,
      height: image.height,
      minFraction: 0.15,
    };
  };
  it('is none without the card and tells the card from a copy one cell along', () => {
    const scene = { width: 1200, height: 900, seed: 3 };
    const sc = renderScene(plan, scene);
    const photo = photoOf(sc.image);
    const H = quadHomography(plan.width, plan.height, sc.corners)!;
    const at = poseFromHomography(H, photo.lens)!;
    const bare = photoOf(renderScene(plan, { ...scene, noCard: true }).image);
    const here = cardScore(photo, plan, at).total;
    const along = cardScore(photo, plan, shiftPose(at, plan.strips[1].u0))
      .total;
    expect(here - along).toBeGreaterThan(Math.log(19));
    expect(cardScore(bare, plan, at).total).toBeLessThan(0);
  });
});

describe('refusals say why and what to do', () => {
  it.each([
    [
      [
        'the pattern fits in more than one place',
        'there is a second card in the photo',
      ],
      'Second card in the picture. Retake it with only one card, or click the corners of yours below.',
    ],
    [
      ['the card reaches past the edge of the photo'],
      'Card not completely visible. Retake it with all of it in the picture, or click its corners below.',
    ],
    [
      ['a longer card fits'],
      'Not sure where the card ends. Retake it with both ends in sight, or click its corners below.',
    ],
    [
      ['photo too small'],
      'Photo too small. Use the full-size photo, or click its corners below.',
    ],
    [
      ['alignment failed'],
      'Card not found. Retake it with the whole card clear and evenly lit, or click its corners below.',
    ],
    [
      ['which way up the card is cannot be told'],
      'Not sure which way up the card is. Retake it from higher up, or click its corners below.',
    ],
    [
      [
        'which way up the card is cannot be told',
        'only 40 % of the strip edges were found',
      ],
      'Card not found. Retake it with the whole card clear and evenly lit, or click its corners below.',
    ],
    [
      ['corners not certain'],
      'Not sure of the corners. Retake it closer, with the whole card in sight, or click its corners below.',
    ],
  ])('%j', (reasons, text) => expect(finderRefusal(reasons)).toBe(text));

  const issue = (code: QualityIssue['code'], severity = 'block') =>
    ({
      code,
      severity,
      nubs: [],
      message: 'long',
      retake: 'also long',
    }) as QualityIssue;

  it('shortens the blocking ones of a reading', () => {
    expect(shortIssue(issue('clipped-highlights'), []).retake).toMatch(
      /overexposed/,
    );
    expect(
      shortIssue(issue('no-reference'), [
        'white reference is not clearly brighter than black',
      ]).retake,
    ).toBe('The photo is too dark: retake in more light.');
    expect(shortIssue(issue('cut-off'), []).message).toMatch(
      /not completely visible/,
    );
  });
  it('offers only a new photo for a dark or overexposed one', () => {
    const dark = 'white reference is not clearly brighter than black';
    expect(needsRetake(shortIssue(issue('no-reference'), [dark]))).toBe(true);
    expect(needsRetake(shortIssue(issue('clipped-highlights'), []))).toBe(true);
    expect(needsRetake(shortIssue(issue('cut-off'), []))).toBe(false);
    expect(needsRetake(undefined)).toBe(false);
  });
  it('leaves warnings and other causes as they are', () => {
    for (const i of [
      issue('clipped-highlights', 'warn'),
      issue('no-reference'),
      issue('low-resolution'),
    ])
      expect(shortIssue(i, ['black reference is clipped'])).toBe(i);
  });
});

describe('reading versions', () => {
  it('stamps new readings with the finder version', () => {
    expect(stamps('read', 'combine')).toMatchObject({ read: FINDER_READ });
    expect(FINDER_READ).toBeGreaterThan(STAGES.read);
  });
  it('finds a calibration saved with reading version 3 or 4 due from the reading, a newer one not', () => {
    expect(STAGES.read).toBe(5);
    const due = (read: number) =>
      staleFrom(
        { fit: STAGES.fit, model: STAGES.model },
        { read, combine: STAGES.combine },
      );
    expect([3, 4].map(due)).toEqual(['read', 'read']);
    expect([STAGES.read, FINDER_READ].map(due)).toEqual([undefined, undefined]);
    // due is not recalculated by itself: that stays behind `?recalc`
    expect(recalculationOn()).toBe(false);
  });
});
