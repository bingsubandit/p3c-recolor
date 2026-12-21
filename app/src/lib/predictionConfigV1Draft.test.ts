// The config-v1 DRAFT (stage 2 S8): valid, committed as built, only two items open, the real v1 path absent.
// `WRITE_PREDICTION_CONFIG=1` (npm run config:write) rewrites the draft file.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canonicalJson } from './lightmodel/material';
import {
  DRAFT_OPEN_ITEMS,
  PREDICTION_CONFIG_V1_DRAFT_FILE,
  SEARCH_ARMS,
  buildV1Draft,
  serializeV1Draft,
  validatePredictionConfigFile,
} from './predictionConfigV1Draft';
import {
  ITEM_META,
  PREDICTION_CONFIG_FILE,
  predictionConfigFile,
} from './predictionConfig';

const root = resolve(__dirname, '../../..');
const draft = buildV1Draft();

describe('config v1 draft', () => {
  it('validates against the config schema (the v0 file does too, a broken one does not)', () => {
    expect(validatePredictionConfigFile(draft)).toEqual([]);
    expect(validatePredictionConfigFile(predictionConfigFile())).toEqual([]);
    expect(
      validatePredictionConfigFile({ ...draft, schema: 'other' }),
    ).not.toEqual([]);
    expect(
      validatePredictionConfigFile({
        ...draft,
        items: {
          ...draft.items,
          'estimate.muPrior': {
            ...draft.items['estimate.muPrior'],
            state: 'maybe',
          },
        },
      }),
    ).not.toEqual([]);
  });

  it('has the items of the code and exactly cardDesign and maxPhotos open', () => {
    expect(Object.keys(draft.items)).toEqual(Object.keys(ITEM_META));
    const open = Object.entries(draft.items)
      .filter(([, i]) => i.state === 'open')
      .map(([k]) => k);
    expect(open.sort()).toEqual([...DRAFT_OPEN_ITEMS].sort());
    expect(open).toEqual([
      'calibrationInputs.cardDesign',
      'calibrationInputs.maxPhotos',
    ]);
  });

  it('carries all three search arms, coord the default (Amendment 2)', () => {
    const v = draft.items['calibrated.search'].value as {
      arms: string[];
      default: string;
    };
    expect(v.arms).toEqual([...SEARCH_ARMS]);
    expect(v.arms).toEqual(['coord', 'lmeb', 'lmmap']);
    expect(v.default).toBe('coord');
  });

  it('is committed as built, and the real v1 path does not exist (release_status keeps S8 pending)', () => {
    const path = resolve(root, PREDICTION_CONFIG_V1_DRAFT_FILE);
    if (process.env.WRITE_PREDICTION_CONFIG === '1')
      writeFileSync(path, serializeV1Draft(draft));
    expect(existsSync(path), 'run npm run config:write').toBe(true);
    const have = JSON.parse(readFileSync(path, 'utf8'));
    expect(
      canonicalJson(have) === canonicalJson(draft),
      'draft differs from code: npm run config:write',
    ).toBe(true);
    expect(existsSync(resolve(root, 'config/prediction-config-v1.json'))).toBe(
      false,
    );
    expect(existsSync(resolve(root, PREDICTION_CONFIG_FILE))).toBe(true);
  });
});
