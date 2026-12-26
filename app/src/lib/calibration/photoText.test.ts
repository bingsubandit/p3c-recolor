import { describe, expect, it } from 'vitest';
import { PHOTO_PROTOCOL, CARD_BACKING } from './photoText';
import { PHOTO_LABELS } from '../../components/CalibrationSteps';
import { planCard, cardLegendMarkdown } from './card';

describe('photo protocol text', () => {
  it('requires paper and filters off; RAW is only announced', () => {
    expect(PHOTO_PROTOCOL).toMatch(/white paper must be in the frame/);
    expect(PHOTO_PROTOCOL).toMatch(/Live Photo/);
    expect(PHOTO_PROTOCOL).toMatch(/RAW \(ProRAW or DNG\) is preferred/);
    expect(PHOTO_PROTOCOL).not.toMatch(/optional/i);
  });
  it('asks for a dark backing where the upright card is photographed, not for every print', () => {
    expect(PHOTO_LABELS.dark).toBe('Dark cloth behind');
    expect(cardLegendMarkdown(planCard())).toContain(CARD_BACKING);
    expect(PHOTO_PROTOCOL).not.toContain(CARD_BACKING);
  });
});
