import { describe, expect, it } from 'vitest';
import { matchFilament, matchKey } from './match';
import {
  emptyUserState,
  type CalibrationRecord,
  type UserState,
} from './schema';

const C = 'snapmaker|translucent|cyan|pla';
const M = 'snapmaker|translucent|magenta|pla';
const Y = 'snapmaker|translucent|yellow|pla';
const K = 'overture|basic|black|pla';
const W = 'bambu|basic|jade white|pla';

const optics = (key: string) => ({
  key,
  mut: [1, 1, 1] as [number, number, number],
  alb: [0.5, 0.5, 0.5] as [number, number, number],
});
const rec = (
  id: string,
  fittedAt: string,
  keys: string[],
  printerModel = 'bambu-p3c',
  extra: Partial<CalibrationRecord> = {},
): CalibrationRecord => ({
  id,
  fittedAt,
  printerModel,
  family: 'v1',
  filaments: keys.map(optics),
  source: 'calibration',
  ...extra,
});
const state = (
  calibrations: CalibrationRecord[],
  heads: (string | null)[],
): UserState => ({
  ...emptyUserState('2026-12-21T00:00:00.000Z'),
  loadouts: [{ id: 'a', name: 'A', heads }],
  calibrations,
});

describe('matchFilament', () => {
  const at = (fittedAt: string, printerModel: string) => ({
    fittedAt,
    printerModel,
  });
  it('takes the newest fit on this printer model, else the newest anywhere, else none', () => {
    const here = at('2026-12-01T00:00:00Z', 'p3c');
    const newerElsewhere = at('2026-12-09T00:00:00Z', 'x1c');
    expect(matchFilament([newerElsewhere, here], 'p3c')).toEqual({
      state: 'calibrated',
      pick: here,
    });
    expect(matchFilament([here, newerElsewhere], 'a1')).toEqual({
      state: 'elsewhere',
      pick: newerElsewhere,
    });
    expect(matchFilament([], 'p3c')).toEqual({ state: 'estimate' });
  });
  it('keeps the earlier candidate on equal dates (a set lists its own fits first) and reads a bad date as oldest', () => {
    const a = { ...at('2026-12-01T00:00:00Z', 'p3c'), who: 'own' };
    const b = { ...at('2026-12-01T00:00:00Z', 'p3c'), who: 'other' };
    expect(matchFilament([a, b], 'p3c').pick?.who).toBe('own');
    const bad = { ...at('not a date', 'p3c'), who: 'bad' };
    expect(matchFilament([bad, b], 'p3c').pick?.who).toBe('other');
  });
});

/** State of every head of the loadout, by the matcher of one filament key. */
const heads = (s: ReturnType<typeof state>) =>
  s.loadouts[0].heads.map((k) =>
    k === null ? 'estimate' : matchKey(s.calibrations, k, 'bambu-p3c').state,
  );
const done = (s: ReturnType<typeof state>) =>
  heads(s).filter((h) => h !== 'estimate').length;

describe('the heads of a loadout', () => {
  const all = rec('r1', '2026-12-01T00:00:00Z', [C, M, Y, K, W]);

  it('a reorder, a head count change or a swapped filament never refuses the whole calibration', () => {
    const s = state([all], [C, M, Y, K, W]);
    expect(done(s)).toBe(5);
    // reordered
    const re = state([all], [W, K, Y, M, C]);
    expect(done(re)).toBe(5);
    // fewer heads
    const fewer = state([all], [C, W]);
    expect(heads(fewer)).toEqual(['calibrated', 'calibrated']);
    // one filament swapped for another: only the new one is an estimate
    const swapped = state([all], [C, M, Y, K, 'acme||white|pla']);
    expect(heads(swapped)).toEqual([
      'calibrated',
      'calibrated',
      'calibrated',
      'calibrated',
      'estimate',
    ]);
  });

  it('swapping a filament out and back returns its calibration', () => {
    const cal = [all];
    expect(done(state(cal, [C, M, Y, K, 'acme||white|pla']))).toBe(4);
    expect(done(state(cal, [C, M, Y, K, W]))).toBe(5);
  });

  it('an empty head is an estimate, and a held record never calibrates', () => {
    const held = rec('h', '2026-12-02T00:00:00Z', [C], 'bambu-p3c', {
      held: true,
    });
    const s = state([held], [C, null]);
    expect(heads(s)).toEqual(['estimate', 'estimate']);
  });

  it('another printer model gives "elsewhere" and a fit on this model wins over a newer one elsewhere', () => {
    const elsewhere = rec('e', '2026-12-09T00:00:00Z', [C], 'bambu-x1c');
    const here = rec('h', '2026-12-01T00:00:00Z', [C]);
    expect(matchKey([elsewhere], C, 'bambu-p3c')).toMatchObject({
      state: 'elsewhere',
      recordId: 'e',
    });
    expect(matchKey([elsewhere, here], C, 'bambu-p3c')).toMatchObject({
      state: 'calibrated',
      recordId: 'h',
    });
  });

  it('the newest of several fits of a filament wins, and a v2 fit is not a v1 one', () => {
    const old = rec('o', '2026-12-01T00:00:00Z', [C]);
    const fresh = rec('n', '2026-12-05T00:00:00Z', [C, M]);
    expect(matchKey([old, fresh], C, 'bambu-p3c').recordId).toBe('n');
    const v2 = rec('v', '2026-12-09T00:00:00Z', [C], 'bambu-p3c', {
      family: 'v2',
    });
    expect(matchKey([old, v2], C, 'bambu-p3c').recordId).toBe('o');
    expect(matchKey([old, v2], C, 'bambu-p3c', 'v2').recordId).toBe('v');
  });

  it('a filament whose published colour was corrected keeps its calibration (the key has no hex)', () => {
    const s = state([all], [C]);
    s.filaments = [
      {
        key: C,
        brand: 'Snapmaker',
        colour: 'Cyan',
        material: 'PLA',
        hex: '#00AEEF',
        aliases: [],
      },
    ];
    expect(done(s)).toBe(1);
    s.filaments[0] = { ...s.filaments[0], hex: '#0086D6' };
    expect(done(s)).toBe(1);
  });
});
