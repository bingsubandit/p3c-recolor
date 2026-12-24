// (iii) of stage 3C gap G1: every built-in preset without transparency gives a model byte-equal to the one captured
// before the transparentInit change. Capture (only to regenerate on purpose): G1_CAPTURE=1 npx vitest run <this file>.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PRESETS, modelFromSet } from '../../src/lib/filaments';

const FIXTURE = new URL(
  '../fixtures/preset_models_pre_g1.json',
  import.meta.url,
);
const plain = PRESETS.filter((p) => !p.filaments.some((f) => f.transparency));

describe('presets without transparency are unchanged by G1', () => {
  if (process.env.G1_CAPTURE) {
    it('captures the fixture', () => {
      const out: Record<string, unknown> = {};
      for (const p of plain) out[p.id] = modelFromSet(p);
      writeFileSync(FIXTURE, JSON.stringify(out));
    }, 600000);
    return;
  }
  const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<
    string,
    unknown
  >;
  it('the fixture covers every plain preset', () => {
    expect(Object.keys(fixture).sort()).toEqual(plain.map((p) => p.id).sort());
  });
  for (const p of plain)
    it(`${p.id}: model byte-equal to the fixture`, () => {
      expect(JSON.stringify(modelFromSet(p))).toBe(
        JSON.stringify(fixture[p.id]),
      );
    }, 120000);
});
