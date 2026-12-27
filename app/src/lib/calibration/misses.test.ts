import { describe, expect, it } from 'vitest';
import {
  damagedShot,
  shadowOnPatch,
  shadowOnWhite,
} from '../../../tests/helpers/damagedCard';
import { linearToSrgb } from '../color';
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

  it('names a black strip left out for reading too bright, though every patch was read', () => {
    // glare that fades from the middle of the card: above the black limit over the strip as a whole, below it
    // beside the patches (their windows are 5 mm from the middle, the strip's median is 4.25 mm from it)
    const i = plan.strips.findIndex((s) => s.kind === 'black');
    const strip = plan.strips[i];
    const glare = Array.from({ length: 200 }, (_, k) => {
      const v = (k * plan.height) / 200;
      const lin = 0.14 * Math.exp(-(((v - plan.height / 2) / 8) ** 2));
      return {
        u0: strip.u0,
        u1: strip.u1,
        v0: v,
        v1: v + plan.height / 200,
        grey: Math.round(255 * linearToSrgb(lin)),
      };
    });
    const p = read(1, glare);
    expect(p.cells.size).toBe(0);
    expect(p.sections.filter((s) => s.strip === i)).toEqual([
      { strip: i, row: 0, why: 'too bright' },
      { strip: i, row: 1, why: 'too bright' },
    ]);
    expect(anyMiss([p])).toBe(true);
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
