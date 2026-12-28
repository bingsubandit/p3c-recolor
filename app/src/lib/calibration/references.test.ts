// Black and white held as references (`asReference`, the `lmmap` fit): a set takes them only beside the fitted
// filaments of the record that has them.
import { describe, expect, it } from 'vitest';
import { matchKey } from '../userState/match';
import type { FilamentOptics } from '../userState/schema';
import { mergeFileCalibrations, toFileCalibrations } from './recordFile';
import {
  emptyStore,
  forget,
  lookupFit,
  lookupSetFits,
  recordNew,
  type CalibrationStore,
  type FitMeta,
} from './records';

const P = 'bambu-p3c';
const meta = (day: number, printerModel = P): FitMeta => ({
  fittedAt: `2026-12-${String(day).padStart(2, '0')}T12:00:00.000Z`,
  printerModel,
  family: 'v1',
  source: 'calibration',
  shared: { ri: 1.5, layer: 0.2, depth: 0.8, rback: 0.5 },
});
const fit = (key: string, v: number): FilamentOptics => ({
  key,
  mut: [v, v, v],
  alb: [v / 10, v / 10, v / 10],
});
const ref = (key: string, v: number): FilamentOptics => ({
  ...fit(key, v),
  asReference: true,
});
const SET = ['c', 'm', 'y', 'k', 'w'];
/** the value each filament of the set takes, and a star where it is a reference */
const taken = (s: CalibrationStore, keys = SET, printer = P) =>
  lookupSetFits(s, keys, printer).map((m) =>
    m.optics ? `${m.optics.mut[0]}${m.optics.asReference ? '*' : ''}` : '-',
  );
const store = (...records: [FitMeta, FilamentOptics[]][]) =>
  records.reduce((s, [m, f]) => recordNew(s, m, f), emptyStore());

const old: [FitMeta, FilamentOptics[]] = [
  meta(1),
  [fit('c', 1), fit('m', 2), fit('y', 3), fit('k', 4), fit('w', 5)],
];
const scored: [FitMeta, FilamentOptics[]] = [
  meta(2),
  [fit('c', 11), fit('m', 12), fit('y', 13), ref('k', 14), ref('w', 15)],
];

describe('references beside fitted filaments', () => {
  it('come with the new record instead of an older black and white', () => {
    const s = store(old, scored);
    expect(taken(s)).toEqual(['11', '12', '13', '14*', '15*']);
  });

  it('leave the old record to a set that takes none of the new colours', () => {
    const s = store(old, scored);
    expect(taken(s, ['x', 'k', 'w'])).toEqual(['-', '4', '5']);
    // and alone they are no calibration of black or white
    expect(taken(store(scored), ['x', 'k', 'w'])).toEqual(['-', '-', '-']);
    expect(lookupFit(store(scored), 'k', P).state).toBe('estimate');
    expect(matchKey(store(scored).records, 'k', P).state).toBe('estimate');
  });

  it('come along when one colour of the set is not in the new record', () => {
    const s = store(old, [
      meta(2),
      [fit('c', 11), fit('m', 12), ref('k', 14), ref('w', 15)],
    ]);
    expect(taken(s)).toEqual(['11', '12', '3', '14*', '15*']);
  });

  it('count before a newer calibration of black alone', () => {
    const s = store(scored, [meta(3), [fit('k', 24)]]);
    expect(taken(s)).toEqual(['11', '12', '13', '14*', '15*']);
    expect(taken(s, ['k'])).toEqual(['24']);
  });

  it('give way to a newer calibration of all of them', () => {
    const s = store(scored, [meta(3), old[1]]);
    expect(taken(s)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('follow their record when its colour is forgotten', () => {
    const s = store(old, scored);
    const gone = forget(s, 'c', meta(3).fittedAt).store;
    expect(taken(gone)).toEqual(['-', '12', '13', '14*', '15*']);
    const all = ['c', 'm', 'y'].reduce(
      (x, k) => forget(x, k, meta(3).fittedAt).store,
      s,
    );
    expect(taken(all)).toEqual(['-', '-', '-', '4', '5']);
  });

  it('are one reference where two records held the same values', () => {
    const s = store(
      [meta(1), [fit('c', 1), ref('k', 14)]],
      [meta(2), [fit('m', 12), ref('k', 14)]],
    );
    expect(taken(s, ['c', 'm', 'k'])).toEqual(['1', '12', '14*']);
  });

  it('are the newer record’s where two differ, and the older record’s colours are not taken', () => {
    const earlier: [FitMeta, FilamentOptics[]] = [
      meta(2),
      [fit('c', 11), ref('k', 14), ref('w', 15)],
    ];
    const later: [FitMeta, FilamentOptics[]] = [
      meta(3),
      [fit('m', 22), ref('k', 24), ref('w', 15)],
    ];
    for (const s of [store(earlier, later), store(later, earlier)])
      expect(taken(s, ['c', 'm', 'k', 'w'])).toEqual(['-', '22', '24*', '15*']);
    // the older colour falls back to the fit before it, and each record still works in a set of its own
    const s = store([meta(1), [fit('c', 1)]], earlier, later);
    expect(taken(s, ['c', 'm', 'k', 'w'])).toEqual(['1', '22', '24*', '15*']);
    expect(taken(s, ['c', 'k', 'w'])).toEqual(['11', '14*', '15*']);
  });

  it('prefer this printer’s record over a newer one of another', () => {
    const s = store(
      [meta(2), [fit('c', 11), ref('k', 14)]],
      [meta(3, 'other'), [fit('m', 22), ref('k', 24)]],
    );
    expect(taken(s, ['c', 'm', 'k'])).toEqual(['11', '-', '14*']);
    expect(taken(s, ['c', 'm', 'k'], 'other')).toEqual(['-', '22', '24*']);
  });

  it('survive a setup file, also two records that held one estimate', () => {
    const s = store(
      old,
      [meta(2), [fit('c', 11), ref('k', 14)]],
      [meta(3), [fit('m', 22), ref('k', 14)]],
    );
    const file = JSON.parse(
      JSON.stringify(toFileCalibrations(s, {})),
    ) as ReturnType<typeof toFileCalibrations>;
    const back = mergeFileCalibrations(emptyStore(), file).store;
    for (const keys of [SET, ['c', 'k'], ['m', 'k'], ['k', 'w']])
      expect(taken(back, keys)).toEqual(taken(s, keys));
    // loaded again it adds nothing
    expect(mergeFileCalibrations(back, file).store.records).toEqual(
      back.records,
    );
  });

  it('change nothing for data saved before them', () => {
    const s = store(old, [meta(2), [fit('c', 21), fit('k', 24)]]);
    expect(lookupSetFits(s, SET, P)).toEqual(
      SET.map((k) => lookupFit(s, k, P)),
    );
  });
});
