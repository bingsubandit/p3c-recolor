import { describe, expect, it } from 'vitest';
import { builtinModel } from '../../../../tests/fixtures/historical/ownerFit';
import { cloneModelV2, modelV2FromJson, modelV2ToJson, v1ToV2 } from './model';
import type { ModelV2 } from './types';

describe('v1ToV2', () => {
  it('keeps the optics, mirror interior, patch black model and g 0', () => {
    const v1 = builtinModel();
    const m = v1ToV2(v1);
    expect(m.family).toBe('v2');
    expect(m.blackModel).toBe('patch');
    expect(m.interior).toEqual({ kind: 'mirror', rback: v1.rback });
    expect(m.ri).toBe(v1.ri);
    expect(m.filaments.map((f) => f.mut)).toEqual(
      v1.filaments.map((f) => f.mut),
    );
    expect(m.filaments.every((f) => f.g === 0)).toBe(true);
    expect(m.black).toBeUndefined();
  });
  it('does not alias the v1 model', () => {
    const v1 = builtinModel();
    const m = v1ToV2(v1);
    m.filaments[0].mut[0] = 999;
    expect(v1.filaments[0].mut[0]).not.toBe(999);
  });
});

describe('JSON I/O', () => {
  const physical: ModelV2 = {
    ...v1ToV2(builtinModel()),
    interior: { kind: 'cavity' },
    blackModel: 'physical',
    black: { dK: 0.002, dC: 0.004, hW: 0.1, hC: 0.3 },
    dark: [3],
    white: [4],
    photons: 4000,
  };
  it('round-trips', () => {
    const back = modelV2FromJson(
      JSON.parse(JSON.stringify(modelV2ToJson(physical))),
    );
    expect(back).toEqual(physical);
    expect(cloneModelV2(physical)).toEqual(physical);
  });
  it('rejects malformed documents', () => {
    const j = modelV2ToJson(physical);
    expect(() => modelV2FromJson({ ...j, family: 'v1' } as never)).toThrow();
    expect(() => modelV2FromJson({ ...j, mut: [[1, 2]] } as never)).toThrow();
    expect(() => modelV2FromJson({ ...j, blackModel: 'x' } as never)).toThrow();
    expect(() => modelV2FromJson({ ...j, black: undefined })).toThrow();
    expect(() =>
      modelV2FromJson({ ...j, interior: { kind: 'mirror' } } as never),
    ).toThrow();
    expect(() => modelV2FromJson({ ...j, ri: NaN })).toThrow();
  });
});
