import { describe, expect, it } from 'vitest';
import {
  damagedShot,
  fadingGlare,
  glareOnStrip,
  shadowOnPatch,
  shadowOnWhite,
} from '../../../tests/helpers/damagedCard';
import * as Sets from '../sets';
import { planCard } from './card';
import { cleanEstimate, readingSes, runCoverage } from './cardCoverageRun';
import { cardReadings } from './cardMeasure';
import { combineMeasurements } from './combine';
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

  /** the third black strip: right of patches 4 and 12, serving patches 4, 5, 12 and 13 */
  const black = 4;
  const beside = [3, 4, 11, 12];

  it('counts the patches beside a black strip that reads too bright as not read', () => {
    // fading glare: above the black limit over the strip as a whole, below it in the windows beside the patches
    const p = read(1, glareOnStrip(black, fadingGlare(0.14)));
    expect([...p.cells]).toEqual(beside.map((i) => [i, 'too bright']));
    expect(p.sections).toEqual([
      { strip: black, row: 0, why: 'too bright' },
      { strip: black, row: 1, why: 'too bright' },
    ]);
    expect(anyMiss([p])).toBe(true);
  });

  it('keeps the patches of the other row when glare on one section stays under the limit over the strip', () => {
    const p = read(
      1,
      glareOnStrip(black, () => 0.12, 0, plan.height / 2),
    );
    expect([...p.cells.keys()]).toEqual([3, 4]);
    expect(p.sections).toContainEqual({
      strip: black,
      row: 0,
      why: 'shadow edge',
    });
  });

  it('judges a strip with an edge in it: bright glare on one section takes all its patches', () => {
    const p = read(
      1,
      glareOnStrip(black, () => 0.3, 0, plan.height / 2),
    );
    expect([...p.cells.keys()]).toEqual(beside);
  });

  it('keeps every patch beside a black strip with mild glare', () => {
    const p = read(
      1,
      glareOnStrip(black, () => 0.02),
    );
    expect([p.cells.size, p.sections.length]).toEqual([0, 0]);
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

  it('asks for nothing more from three noisy photos, one of which missed a patch', async () => {
    // noise of 6 sRGB levels per pixel; the recommendation needs a patch in no photo or a filament left estimated
    const shots = [1, 2, 3].map((seed) =>
      damagedShot(seed === 1 ? [shadowOnPatch(4)] : [], plan, { sd: 6, seed }),
    );
    const combined = combineMeasurements(
      shots.map((s) =>
        cardReadings(s.result as Exclude<typeof s.result, string>, plan),
      ),
      plan.nubs.filter((n) => n.kind === 'recipe').map((n) => n.index),
    );
    const misses = shots.map((s, k) =>
      photoMisses(plan, shotFacts(s, k + 1, plan), combined.dropped),
    );
    expect(misses.map((m) => [...m.cells.keys()])).toEqual([[4], [], []]);
    expect(misses.flatMap((m) => m.sections)).toEqual([]);
    expect(combined.nubs.filter((n) => n.index < plan.cells)).toHaveLength(
      plan.cells,
    );
    const coverage = await runCoverage(
      await cleanEstimate(Sets.activeSet()),
      plan,
      new Set(combined.nubs.map((n) => n.index)),
      ['accepted'],
      undefined,
      { relSe: readingSes(combined.nubs) },
    );
    expect(
      coverage.accepted!.materials.filter((m) => m.state !== 'calibrated'),
    ).toEqual([]);
  }, 240_000);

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
