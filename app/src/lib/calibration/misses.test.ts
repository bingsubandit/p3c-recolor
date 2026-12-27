import { describe, expect, it } from 'vitest';
import {
  damagedShot,
  shadowOnPatch,
  shadowOnWhite,
} from '../../../tests/helpers/damagedCard';
import { planCard } from './card';
import { allMisses, anyMiss, photoMisses, sectionName } from './misses';
import { shotFacts } from './photos';

const plan = planCard();
const read = (photo: number, ...args: Parameters<typeof damagedShot>) =>
  photoMisses(plan, shotFacts(damagedShot(...args), photo, plan));

describe('what a photo of the card did not read', () => {
  it('is nothing for a clean photo', () => {
    const p = read(1, []);
    expect([p.cells.size, p.sections.length]).toEqual([0, 0]);
    expect(anyMiss([p])).toBe(false);
  });

  it('names a patch with a shadow edge', () => {
    const p = read(1, [shadowOnPatch(4)]);
    expect([...p.cells]).toEqual([[4, 'shadow edge']]);
    expect(anyMiss([p])).toBe(true);
  });

  it('names a white section of one row that was left out, though every patch was read', () => {
    const strip = plan.strips.findIndex((s) => s.kind === 'white');
    const p = read(1, [shadowOnWhite(strip, 0)]);
    expect(p.sections).toContainEqual({ strip, row: 0, why: 'shadow edge' });
    expect(sectionName(plan, p.sections[0])).toMatch(
      /^white strip (left|right) of \d+$/,
    );
  });

  it('separates what every photo missed from what another photo read', () => {
    const photos = [
      read(1, [shadowOnPatch(1), shadowOnPatch(4)]),
      read(2, [shadowOnPatch(4)]),
    ];
    const used = new Set(plan.nubs.map((n) => n.index).filter((i) => i !== 4));
    const all = allMisses(plan, photos, used);
    expect(all.leftOut).toEqual([4]);
    expect(all.elsewhere).toEqual([1]);
  });

  it('says why for a photo that gave nothing', () => {
    const shot = damagedShot([]);
    const p = photoMisses(plan, {
      ...shotFacts(shot, 1, plan),
      issues: [{ code: 'back-of-card', severity: 'block', nubs: [] }],
    });
    expect(p.cells.size).toBe(plan.cells);
    expect(new Set(p.cells.values())).toEqual(new Set(['back of card']));
    expect(anyMiss([p])).toBe(false);
  });
});
