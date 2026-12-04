import { describe, expect, it } from 'vitest';
import { trustState } from '../../src/lib/trust';
import type { FilamentStatus } from '../../src/lib/sets';

const f = (slot: number, calibrated: boolean, fittedAt?: string) =>
  ({
    slot,
    name: `F${slot}`,
    calibrated,
    ...(fittedAt ? { fittedAt } : {}),
  }) as FilamentStatus;

describe('trustState', () => {
  it('no filament calibrated: estimate only', () => {
    const t = trustState([f(1, false), f(2, false)]);
    expect(t.kind).toBe('estimate');
    expect(t.label).toBe('Estimate only (published colour + TD)');
  });
  it('an empty set is an estimate', () =>
    expect(trustState([]).kind).toBe('estimate'));
  it('all calibrated: green with the latest fit date', () => {
    const t = trustState([
      f(1, true, '2026-11-02T10:00:00Z'),
      f(2, true, '2026-12-01T09:00:00Z'),
    ]);
    expect(t.kind).toBe('calibrated');
    expect(t.label).toBe(
      'Calibrated for this printer and these filaments, 2026-12-01',
    );
  });
  it('the shipped built-in fit reads as calibrated', () => {
    const t = trustState([f(1, true, 'built-in')]);
    expect(t.kind).toBe('calibrated');
    expect(t.label).toContain('shipped fit');
  });
  it('some calibrated: partial, naming the estimated slots', () => {
    const t = trustState([f(1, true, '2026-12-01'), f(2, false), f(3, false)]);
    expect(t.kind).toBe('partial');
    expect(t.label).toBe('Partly calibrated: 2 filaments estimated');
    expect(t.estimatedSlots).toEqual([2, 3]);
    expect(t.detail).toContain('slots 2, 3');
  });
  it('singular wording for one estimated filament', () =>
    expect(trustState([f(1, true, '2026-12-01'), f(2, false)]).label).toBe(
      'Partly calibrated: 1 filament estimated',
    ));
  it('stale wins over everything', () => {
    const t = trustState([f(1, true, '2026-12-01')], { stale: true });
    expect(t.kind).toBe('stale');
    expect(t.label).toBe('Stale: filaments changed since calibration');
  });
});
