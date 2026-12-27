import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BUILTIN_SET, modelFromSet } from '../../src/lib/filaments';
import { sha256Hex } from '../../src/lib/lightmodel/material';
import { SLOPE_VERSION, slopePair } from '../../src/lib/slopePair';
import {
  loadSlopes,
  saveSlopes,
  slopeFingerprint,
} from '../../src/lib/slopeStore';
import { flatTopModel } from '../../src/lib/topColumnBake';
import { installFakeIdb, removeFakeIdb } from '../helpers/fakeIdb';

const model = flatTopModel(modelFromSet(BUILTIN_SET, {}));
beforeAll(() => void installFakeIdb());
afterAll(removeFakeIdb);

describe('saved slope colours', () => {
  it('come back for the fingerprint they were saved with, and for no other', async () => {
    const pair = [
      [0.1, 0.2, 0.3],
      [0.2, 0.3, 0.4],
    ] as const;
    const pairs = new Map([['top:x', pair as never]]);
    const lows = new Map([
      ['top:x', [0.3, 0.4, 0.5] as [number, number, number]],
    ]);
    const fp = slopeFingerprint(model);
    await saveSlopes('slot', fp, pairs, lows);
    expect(await loadSlopes('slot', fp)).toEqual({
      pairs: [...pairs],
      low: [...lows],
    });
    expect((await loadSlopes('other slot', fp)).pairs).toEqual([]);
    const changed = slopeFingerprint({
      ...model,
      layer: model.layer * 2,
    });
    expect(changed).not.toBe(fp);
    expect((await loadSlopes('slot', changed)).pairs).toEqual([]);
  });

  it('SLOPE_VERSION is bumped when the engine gives other values', () => {
    const values = slopePair(model, {
      recipe: { slots: [1, 2], ratios: [0.5, 0.5] },
      side: 'top',
    });
    expect([
      SLOPE_VERSION,
      sha256Hex(JSON.stringify(values.map((v) => v.map((x) => x.toFixed(4))))),
    ]).toMatchSnapshot();
  });
});
