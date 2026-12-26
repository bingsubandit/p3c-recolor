import { describe, expect, it, vi } from 'vitest';
import { genericShared } from '../genericOptics';
import { chooseTerms, type TermsFit } from './sharedTerms';
import { convertFit, type Conversion } from './sharedTermsConvert';

const OLD = { rback: 0.935, ri: 0.6, layer: 0.2, depth: 1.2000000000000002 };
const CUR = genericShared();
const fit = (
  terms: typeof OLD,
  alb: number,
  at: number,
  own = false,
): TermsFit => ({
  optics: { mut: [3, 3, 3], alb: [alb, alb, alb] },
  terms,
  own,
  at,
});
const ok = vi.fn((c: Conversion) => c.optics.alb);

describe('one set of shared terms: the rule', () => {
  it('uses equal terms as they are and converts nothing', () => {
    ok.mockClear();
    const c = chooseTerms([fit(OLD, 0.5, 1), fit(OLD, 0.6, 2)], ok);
    expect(c.terms).toEqual(OLD);
    expect(c.alb).toEqual([
      [0.5, 0.5, 0.5],
      [0.6, 0.6, 0.6],
    ]);
    expect(ok).not.toHaveBeenCalled();
  });

  it('takes the terms most fits have, then the own set, then the newest', () => {
    const most = [fit(OLD, 0.5, 1), fit(OLD, 0.5, 1), fit(CUR, 0.5, 9, true)];
    expect(chooseTerms(most, ok).terms).toEqual(OLD);
    const own = [fit(OLD, 0.5, 1, true), fit(CUR, 0.5, 9)];
    expect(chooseTerms(own, ok).terms).toEqual(OLD);
    const newest = [fit(OLD, 0.5, 1), fit(CUR, 0.5, 9)];
    expect(chooseTerms(newest, ok).terms).toEqual(CUR);
  });

  it('passes over terms that a fit cannot be converted to', () => {
    const onlyToOld = (c: Conversion) =>
      c.to.rback === OLD.rback ? c.optics.alb : null;
    const fits = [fit(OLD, 0.5, 1), fit(CUR, 0.6, 9)];
    expect(chooseTerms(fits, onlyToOld).terms).toEqual(OLD);
  });

  it('with no usable terms keeps the winner and names the fits it cannot convert', () => {
    const fits = [fit(OLD, 0.5, 1), fit(OLD, 0.5, 2), fit(CUR, 0.6, 9)];
    const c = chooseTerms(fits, () => null);
    expect(c.terms).toEqual(OLD);
    expect(c.alb.map(Boolean)).toEqual([true, true, false]);
  });

  it('cannot reach a bright solid of a reflective back under the current terms', () => {
    const optics = {
      mut: [3, 3, 3] as [number, number, number],
      alb: [0.99999, 0.99999, 0.99999] as [number, number, number],
    };
    expect(convertFit({ optics, from: OLD, to: CUR })).toBeNull();
  }, 120_000);
});
