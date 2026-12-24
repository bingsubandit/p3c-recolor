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
  it('says in the popover that another set has a newer calibration', () => {
    const all = [f(1, true, '2026-11-02T10:00:00Z')];
    expect(trustState(all).detail).not.toContain('newer');
    const t = trustState(all, { newerElsewhere: true });
    expect(t.label).toBe(
      'Calibrated for this printer and these filaments, 2026-11-02',
    );
    expect(t.detail).toContain(
      'Another set has a newer calibration of these filaments; this set keeps its own.',
    );
  });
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

  describe('edited set', () => {
    it('never says calibrated: all matching filaments give an amber edited state', () => {
      const t = trustState([f(1, true, 'built-in'), f(2, true, 'built-in')], {
        edited: true,
      });
      expect(t.kind).toBe('partial');
      expect(t.label).toBe('Edited set: not calibrated as a whole');
      expect(t.label).not.toMatch(/^Calibrated/);
    });
    it('all estimated stays an estimate and says the set was changed', () => {
      const t = trustState([f(1, false), f(2, false)], { edited: true });
      expect(t.kind).toBe('estimate');
      expect(t.detail).toMatch(/You changed this set/);
    });
    it('some estimated is partial with the edit note', () => {
      const t = trustState([f(1, true, 'built-in'), f(2, false)], {
        edited: true,
      });
      expect(t.kind).toBe('partial');
      expect(t.label).toBe('Partly calibrated: 1 filament estimated');
      expect(t.detail).toMatch(/You changed this set/);
    });
    it('without the edited flag the old wording is unchanged', () => {
      expect(trustState([f(1, true, 'built-in')]).kind).toBe('calibrated');
      expect(trustState([f(1, false)]).detail).not.toMatch(/changed/);
    });
  });

  it('another printer model never reads as calibrated', () => {
    const t = trustState([f(1, true, 'built-in')], { otherPrinter: true });
    expect(t.kind).toBe('partial');
    expect(t.label).toBe('Calibrated on a P3C, not on this printer');
    expect(trustState([f(1, false)], { otherPrinter: true }).kind).toBe(
      'estimate',
    );
  });

  it('names the printer the calibration was made on when it is not a P3C', () => {
    const t = trustState([f(1, true, '2026-12-01')], {
      otherPrinter: true,
      calibratedOn: 'X1 Carbon',
    });
    expect(t.label).toBe('Calibrated on a X1 Carbon, not on this printer');
    // no mismatch: calibrated for this printer, whichever printer that is
    expect(trustState([f(1, true, '2026-12-01')]).label).toContain(
      'Calibrated for this printer and these filaments',
    );
  });
});
