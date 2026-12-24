import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import { planCard } from './card';
import {
  cardQuality,
  cardReadings,
  measureCard,
  NO_COLOUR_TEXT,
} from './cardMeasure';

const plan = planCard();

/** The synthetic card photo with `px` applied to every pixel, measured. */
function read(
  px: (d: Uint8Array, i: number) => void,
  shown = plan,
): ReturnType<typeof measureCard> {
  const { png, corners } = renderCardPhoto(shown);
  const image = PNG.sync.read(png);
  for (let i = 0; i < image.data.length; i += 4) px(image.data, i);
  return measureCard({ image, corners }, shown);
}

describe('a photo without colour', () => {
  it('is refused: every patch pixel has R = G = B', () => {
    const m = read((d, i) => {
      d[i] = d[i + 1] = d[i + 2] = Math.round((d[i] + d[i + 1] + d[i + 2]) / 3);
    });
    const issues = cardQuality(m, plan);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      severity: 'block',
      retake: NO_COLOUR_TEXT,
    });
    expect(cardReadings(m, plan)).toEqual([]);
  });

  it('is not claimed for a colour photo of a card with grey patches', () => {
    const grey = {
      ...plan,
      nubs: plan.nubs.map((n) => (n.index % 2 ? { ...n, hex: '#808080' } : n)),
    };
    const m = read(() => {}, grey);
    expect(m.noColour).toBe(false);
    expect(cardReadings(m, grey).length).toBeGreaterThan(0);
  });
});
