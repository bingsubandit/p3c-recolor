import { describe, expect, it } from 'vitest';
import type { RGB } from '../color';
import { planCard } from './card';
import { combineMeasurements } from './combine';
import { outOfRange, scaledReading, type MeasuredNub } from './measure';
import { buildObservations } from './observations';
import { draftReadings, refitInputs, type ReadingsBlock } from './readings';
import { modelFromJson } from '../lightmodel/model';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';

const bases = {
  whiteBase: [0.85, 0.85, 0.85] as RGB,
  blackBase: [0.02, 0.02, 0.02] as RGB,
};
const anchors = {
  ...bases,
  white: [0.8, 0.8, 0.8] as RGB,
  black: [0.03, 0.03, 0.03] as RGB,
};

describe('out-of-range channels', () => {
  it('flags a channel whose unfloored model value is at or below 0, and only that one', () => {
    const r = scaledReading([0.5, 0.3, 0], 'kw', anchors);
    expect(r.outOfRange).toEqual([2]);
    expect(r.lin[2]).toBe(1e-5);
    // below the black reference but above the model's 0: in range
    expect(outOfRange([-0.01, 0.5, 0.5], 'kw', bases)).toEqual([]);
    expect(scaledReading([0.5, 0.3, 0.2], 'kw', anchors)).not.toHaveProperty(
      'outOfRange',
    );
  });
  it('flags a raw 0 also where the scaled value stays above 0', () => {
    const dark = { ...anchors, black: [1e-4, 1e-4, 1e-4] as RGB };
    const r = scaledReading([0.5, 0.3, 0], 'kw', dark);
    expect(r.lin[2]).toBeGreaterThan(1e-5);
    expect(r.outOfRange).toEqual([2]);
  });
  const nub = (lin: RGB, rel: RGB, oor?: number[]): MeasuredNub => ({
    index: 0,
    raw: lin,
    lin,
    rel,
    norm: 'kw',
    ...bases,
    ...(oor ? { outOfRange: oor } : {}),
  });
  const low = nub([0.5, 0.3, 1e-5], [0.6, 0.3, -0.03], [2]);
  // barely above, so that the back-light test keeps both photos
  const ok = nub([0.5, 0.3, 2e-5], [0.6, 0.3, -0.0241]);
  it('keeps a channel flagged in the combination when any used photo has it', () => {
    const c = combineMeasurements([[low], [ok]]);
    expect(c.nubs[0].outOfRange).toEqual([2]);
    expect(combineMeasurements([[ok], [ok]]).nubs[0]).not.toHaveProperty(
      'outOfRange',
    );
  });
  it('reaches the observations, also when rebuilt from a stored readings block', () => {
    const plan = planCard();
    expect(buildObservations(plan, [low])[0].outOfRange).toEqual([2]);
    expect(buildObservations(plan, [ok])[0]).not.toHaveProperty('outOfRange');
    const draft = draftReadings({
      plan,
      measured: [low],
      photos: [[low]],
      dropped: [],
      start: modelFromJson(modelJson),
      options: {},
    });
    const obs = refitInputs(draft as unknown as ReadingsBlock).obs;
    expect(obs[0].outOfRange).toEqual([2]);
  });
});
