// Golden comparison: the built-in CMYKW / P3C path must give identical results to the pre-generalization
// code. Regenerate (only on purpose) with UPDATE_GOLDEN=1 npx vitest run src/lib/golden.test.ts
// Hashes of Metadata/model_settings.config and Metadata/project_settings.config in cal, calOld and strip were
// updated on purpose for commit ac5eabe (test prints: flush_into_infill and flush_into_support 1 -> 0 in project
// settings, per-part sparse_infill_density 100% and sparse_infill_pattern zig-zag in model settings). Verified key
// by key against 88962e5: no other key changed; 3dmodel.model, object models, filament settings, slice_info and
// the optimizer / prediction blocks are unchanged.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { planCalibration, buildCalibrationPrint } from './calibration/print';
import {
  DEFAULT_PARAMS,
  candidateRecipes,
  optimizeColor,
  predictedLin,
  recipeText,
} from './optimizer';
import { buildStripFromPlan, planStrip } from './strip';
import { assignmentFor } from './optimizer';
import type { Recipe } from './types';
import { pinOwnerTable } from '../../tests/helpers/ownerTable';

// historical expectations of the owner's 2026-12-10 table (tests/helpers/ownerTable.ts)
pinOwnerTable();

const FILE = fileURLToPath(new URL('./golden.default.json', import.meta.url));
const r4 = (v: number) => Math.round(v * 1e6) / 1e6;
const sha = (b: Uint8Array | string) =>
  createHash('sha1').update(b).digest('hex');

const TARGETS = [
  '#FF0000',
  '#00A0E0',
  '#20C040',
  '#F0E020',
  '#8040C0',
  '#808080',
  '#101010',
  '#F8F8F8',
  '#C08060',
  '#3050A0',
  '#E0B0C0',
  '#604020',
];
const RECIPES: Recipe[] = [
  { slots: [1], ratios: [1] },
  { slots: [4, 5], ratios: [0.2, 0.8] },
  { slots: [1, 3], ratios: [0.5, 0.5] },
  { slots: [1, 2, 3], ratios: [0.4, 0.3, 0.3] },
  { slots: [2, 5], ratios: [0.25, 0.75] },
];

async function zipDigest(bytes: Uint8Array) {
  const z = await JSZip.loadAsync(bytes);
  const out: Record<string, string> = {};
  for (const n of Object.keys(z.files).sort())
    if (!z.files[n].dir) out[n] = sha(await z.file(n)!.async('uint8array'));
  return out;
}

async function compute() {
  const opt: Record<string, unknown> = {};
  for (const t of TARGETS)
    for (const p of [
      DEFAULT_PARAMS,
      { ...DEFAULT_PARAMS, simplicityPenalty: 0 },
    ]) {
      const r = optimizeColor(t, p);
      opt[t + JSON.stringify(p)] = r.alternatives.map((a) => [
        recipeText(a.recipe),
        r4(a.cost),
        a.previewHex,
      ]);
    }
  const pred = RECIPES.map((r) =>
    [90, 60, 45, 30, 20, 10].map((a) => predictedLin(r, a).map(r4)),
  );
  const cand = [candidateRecipes().length];
  const cal = await buildCalibrationPrint(planCalibration());
  // the old plate design (no reference bands) must stay byte-identical to the pre-band export
  const calOld = await buildCalibrationPrint(
    planCalibration(undefined, { bands: false }),
  );
  const strip = await buildStripFromPlan(
    planStrip(RECIPES.map((r, i) => assignmentFor(i + 1, r))),
  );
  return {
    opt,
    pred,
    cand,
    cal: await zipDigest(cal.bytes),
    calOld: await zipDigest(calOld.bytes),
    strip: await zipDigest(strip.bytes),
  };
}

describe('golden default (CMYKW / P3C)', () => {
  it('matches the recorded pre-generalization behaviour', async () => {
    const now = JSON.parse(JSON.stringify(await compute()));
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(FILE, JSON.stringify(now, null, 1));
      return;
    }
    expect(now).toEqual(JSON.parse(readFileSync(FILE, 'utf8')));
  });
});
