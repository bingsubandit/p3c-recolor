// The committed prediction-config manifest equals what the code gives (`npm run config:check`, part of tools/check.sh).
// `npm run config:write` regenerates it (WRITE_PREDICTION_CONFIG=1): a deliberate change, committed with its reason.
import { describe, expect, it } from 'vitest';
import { canonicalJson } from './lightmodel/material';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  PREDICTION_CONFIG_FILE,
  predictionConfigFile,
  serializePredictionConfig,
} from './predictionConfig';

const path = resolve(__dirname, '../../..', PREDICTION_CONFIG_FILE);

describe('committed prediction config', () => {
  it('is what the code gives (hash included)', () => {
    const file = predictionConfigFile();
    const text = serializePredictionConfig(file);
    if (process.env.WRITE_PREDICTION_CONFIG === '1') {
      writeFileSync(path, text);
      console.log(
        `prediction config written: ${file.sha256} (${Object.keys(file.items).length} items)`,
      );
    }
    expect(
      existsSync(path),
      `${PREDICTION_CONFIG_FILE} is missing: run npm run config:write`,
    ).toBe(true);
    // compared by content (canonical form), not bytes: sudsy lays the file out its own way
    const have = readFileSync(path, 'utf8');
    expect(
      canonicalJson(JSON.parse(have)) === canonicalJson(file),
      `${PREDICTION_CONFIG_FILE} differs from the code (code hash ${file.sha256}); a constant changed: run npm run config:write in app/ and commit it`,
    ).toBe(true);
    expect((JSON.parse(have) as { sha256: string }).sha256).toBe(file.sha256);
  });
});
