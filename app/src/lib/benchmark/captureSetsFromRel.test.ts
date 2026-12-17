import { describe, expect, it } from 'vitest';
import { planCard } from '../calibration/card';
import { syntheticRel } from '../../../tests/helpers/photoSessionRel';
import { BUILTIN_SET } from '../filaments';
import { calibratedStart } from './arms';
import { fitObservations } from './calibratedArm';
import { captureSetsFromRel } from './captureSetsFromRel';

describe('capture sets straight from the intake rel.json', () => {
  const relText = syntheticRel([1, 2]);
  const rel = JSON.parse(relText);

  it('gives one set per intake capture set, with the normal capture readings and the photo sha256', () => {
    const sets = captureSetsFromRel(relText);
    expect(sets.map((s) => s.id)).toEqual(['session1', 'session2']);
    for (const set of sets) {
      const cap = rel.captures.find(
        (c: { session: number; condition: string }) =>
          `session${c.session}` === set.id && c.condition === 'normal',
      );
      expect(set.readings).toHaveLength(16);
      expect(set.readings.map((r) => r.index)).toEqual([...Array(16).keys()]);
      cap.cells.forEach((c: { rel: number[]; relSe: number[] }, i: number) => {
        expect(set.readings[i].rel).toEqual(c.rel);
        expect(set.readings[i].relSe).toEqual(c.relSe);
      });
      expect(set.photos.length).toBeGreaterThan(0);
      for (const p of set.photos) expect(p.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(set.photos).toEqual(
        rel.captureSets.find((x: { id: string }) => x.id === set.id).photos,
      );
      expect(set.readings[0].photos).toEqual(set.photos.map((p) => p.name));
    }
  });

  it('the readings are what the calibration fit takes (fitObservations on the plan and the start bases)', () => {
    const [set] = captureSetsFromRel(relText);
    const obs = fitObservations(
      set.readings,
      planCard(),
      calibratedStart(BUILTIN_SET).bases,
    );
    expect(obs).toHaveLength(16);
    for (const o of obs)
      for (const v of o.measuredLin) expect(Number.isFinite(v)).toBe(true);
  }, 120_000);

  it('refuses what it cannot trust: another schema, a photo whose sha256 differs, a missing normal capture', () => {
    expect(() => captureSetsFromRel('{"schema":"x"}')).toThrow(/not an intake/);
    const bad = JSON.parse(relText);
    bad.captureSets[0].photos[0].sha256 = '0'.repeat(64);
    expect(() => captureSetsFromRel(JSON.stringify(bad))).toThrow(/sha256/);
    const noNormal = JSON.parse(relText);
    noNormal.captures = noNormal.captures.filter(
      (c: { condition: string }) => c.condition !== 'normal',
    );
    expect(() => captureSetsFromRel(JSON.stringify(noNormal))).toThrow(
      /no normal capture/,
    );
  });

  it('leaves a refused photo out of the readings photo list', () => {
    const r = JSON.parse(relText);
    const cap = r.captures.find(
      (c: { session: number; condition: string }) =>
        c.session === 1 && c.condition === 'normal',
    );
    cap.photos[0].status = 'refused (card upside down)';
    const set = captureSetsFromRel(JSON.stringify(r))[0];
    expect(set.readings[0].photos).not.toContain(cap.photos[0].name);
  });
});
