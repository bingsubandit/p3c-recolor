import { describe, expect, it } from 'vitest';
import {
  addAlias,
  addFits,
  emptyStore,
  forget,
  lookupFit,
  unretire,
  type Fit,
} from './records';

const P = 'bambu-p3c';
const fit = (
  key: string,
  day: number,
  over: Partial<Fit['meta']> & { alb?: number } = {},
): Fit => {
  const { alb, ...meta } = over;
  return {
    meta: {
      fittedAt: `2026-12-${String(day).padStart(2, '0')}T12:00:00.000Z`,
      printerModel: P,
      family: 'v1',
      source: 'calibration',
      ...meta,
    },
    optics: { key, mut: [1, 1, 1], alb: [alb ?? day / 100, 0.5, 0.5] },
    retired: false,
  };
};
const albOf = (s: ReturnType<typeof emptyStore>, key: string, printer = P) =>
  lookupFit(s, key, printer).optics?.alb[0];
const five = ['c', 'm', 'y', 'k', 'w'];

describe('the calibration in use', () => {
  it('is the newest, this printer first, else any', () => {
    const s = addFits(emptyStore(), [
      fit('c', 1),
      fit('c', 2),
      fit('c', 3, { printerModel: 'other' }),
      fit('m', 4, { printerModel: 'other' }),
    ]);
    expect(albOf(s, 'c')).toBe(0.02);
    expect(albOf(s, 'c', 'other')).toBe(0.03);
    expect(lookupFit(s, 'm', P).state).toBe('elsewhere');
    expect(lookupFit(s, 'y', P).state).toBe('estimate');
    expect(lookupFit(s, 'c', P, 'v2').state).toBe('estimate');
  });

  it('keeps every calibration and never edits a record', () => {
    const first = addFits(emptyStore(), [fit('c', 1)]);
    const second = addFits(first, [fit('c', 2)]);
    expect(second.records[0]).toEqual(first.records[0]);
    expect(second.records).toHaveLength(2);
  });

  it('counts one calibration for a filament in two slots', () => {
    const s = addFits(emptyStore(), [fit('c', 1), fit('c', 1)]);
    expect(s.records).toHaveLength(1);
    expect(s.records[0].filaments).toHaveLength(1);
  });

  it('dates a fit by its oldest copy, so a copy never beats a newer calibration', () => {
    const s = addFits(emptyStore(), [
      fit('c', 5, { alb: 0.01 }),
      fit('c', 3),
      fit('c', 1, { alb: 0.01 }),
    ]);
    expect(albOf(s, 'c')).toBe(0.03);
  });

  it('adds nothing twice', () => {
    const fits = five.map((k) => fit(k, 1));
    const s = addFits(emptyStore(), fits);
    expect(addFits(s, fits)).toEqual(s);
  });
});

describe('forget and undo', () => {
  const s = addFits(
    emptyStore(),
    [1, 2].flatMap((d) => five.map((k) => fit(k, d))),
  );

  it('takes all of one filament of five and gives it back', () => {
    const { store, entries } = forget(s, 'c', '2026-12-09T00:00:00.000Z');
    expect(entries).toHaveLength(2);
    expect(lookupFit(store, 'c', P).state).toBe('estimate');
    for (const k of five.slice(1)) expect(albOf(store, k)).toBe(0.02);
    expect(store.records).toEqual(s.records);
    expect(unretire(store, entries)).toEqual(s);
  });

  it('keeps a forgotten fit forgotten when it arrives again', () => {
    const { store } = forget(s, 'c', '2026-12-09T00:00:00.000Z');
    expect(addFits(store, [fit('c', 2)])).toEqual(store);
  });
});

describe('the same spool under another name', () => {
  it('reads the earlier keys, the newest of them all winning', () => {
    let s = addFits(emptyStore(), [fit('a', 1), fit('b', 2)]);
    s = addAlias(addAlias(s, 'b', 'a'), 'c', 'b');
    expect(albOf(s, 'c')).toBe(0.02);
    expect(forget(s, 'c', 'now').entries).toHaveLength(2);
    expect(albOf(s, 'a')).toBe(0.01);
  });
});
