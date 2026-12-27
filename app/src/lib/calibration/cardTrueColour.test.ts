// Over synthetic card photos, whole and damaged: a patch that is accepted reads its true colour. The truth is the
// colour the photo was rendered from (cardPhoto.ts: flat light of 0.82), normalised against the card's own two
// strip colours, independent of what the reader did.
import { describe, expect, it } from 'vitest';
import {
  damagedShot,
  fadingGlare,
  glareOnStrip,
  shadowOnPatch,
  shadowOnWhite,
  type Noise,
  type Spot,
} from '../../../tests/helpers/damagedCard';
import { deltaE00, hexToLin, linToLab, type RGB } from '../color';
import { planCard } from './card';
import { normalizeLin, W_BLEED, type MeasuredNub } from './measure';

const plan = planCard();
const LIGHT = 0.82;
const lit = (hex: string, f = 1) =>
  hexToLin(hex).map((c) => c * LIGHT * f) as RGB;
const strip = (kind: 'black' | 'white') =>
  plan.nubs.find((n) => n.kind === kind)!.hex;
const lab = (l: RGB) => linToLab(l.map((v) => Math.max(0, v)) as RGB);

function error(read: MeasuredNub): number {
  const truth = normalizeLin(lit(plan.nubs[read.index].hex), 'kw', {
    black: lit(strip('black')),
    white: lit(strip('white'), W_BLEED),
    whiteBase: read.whiteBase,
    blackBase: read.blackBase,
  });
  return deltaE00(lab(read.lin), lab(truth));
}

const half = plan.height / 2;
const SCENES: [string, Spot[], Noise?][] = [
  ['clean', []],
  ['noise of 3 sRGB levels per pixel', [], { sd: 3, seed: 1 }],
  ['shadow on a patch', [shadowOnPatch(4)]],
  ['shadow on a white section', [shadowOnWhite(1, 0)]],
  ...[0, 2, 4, 6, 8].flatMap((s): [string, Spot[]][] => [
    [`fading glare on black strip ${s}`, glareOnStrip(s, fadingGlare(0.14))],
    [`bright black strip ${s}`, glareOnStrip(s, () => 0.3)],
    [`bright upper section of strip ${s}`, glareOnStrip(s, () => 0.3, 0, half)],
    [
      `glare on the upper section of strip ${s}`,
      glareOnStrip(s, () => 0.12, 0, half),
    ],
    [
      `glare on the lower section of strip ${s}`,
      glareOnStrip(s, () => 0.12, half),
    ],
    [`mild glare on black strip ${s}`, glareOnStrip(s, () => 0.02)],
  ]),
];

/** About one just noticeable difference. */
const TOLERANCE = 1;

describe('an accepted patch of a card photo', () => {
  it.each(SCENES)('reads its true colour: %s', (_, spots, noise) => {
    const { result } = damagedShot(spots, plan, noise);
    if (typeof result === 'string') throw new Error(result);
    const accepted = result.nubs.filter((n) => n.index < plan.cells);
    expect(accepted.length).toBeGreaterThanOrEqual(12);
    const wrong = accepted
      .map((n) => ({ patch: n.index + 1, dE: error(n) }))
      .filter((n) => n.dE > TOLERANCE);
    expect(wrong).toEqual([]);
  });
});
