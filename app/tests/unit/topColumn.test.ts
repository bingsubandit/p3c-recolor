// The pre-baked flat-top column of the shipped generic table (src/assets/generic_top_lin.json) is the adding-doubling
// bake of the same estimate model the sims of stage 3B use (`project/research/s3b-tops-design-2026-12-17.md`, section 4).
// Regenerate: WRITE_TOP_COLUMN=1 npx vitest run tests/unit/topColumn.test.ts
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import column from '../../src/assets/generic_top_lin.json';
import { BUILTIN_SET, modelFromSet } from '../../src/lib/filaments';
import { ESTIMATE_SEED } from '../../src/lib/genericOptics';
import { BAKE_TARGET_DE00 } from '../../src/lib/lightmodel/photonBudget';
import { defaultTable } from '../../src/lib/optimizer';
import { bakeTopColumn, flatTopModel } from '../../src/lib/topColumnBake';
import { shippedTopColumn } from '../../src/lib/topRecipe';

const bake = () => {
  const v1 = modelFromSet(BUILTIN_SET, {
    kernel: 'engine',
    mcTarget: BAKE_TARGET_DE00,
    seed: ESTIMATE_SEED,
  });
  return [...bakeTopColumn(flatTopModel(v1), defaultTable.recipes).values()];
};

describe('shipped flat-top column', () => {
  it.skipIf(!process.env.WRITE_TOP_COLUMN)('writes the asset', () => {
    const asset = {
      table: defaultTable.version,
      model: `top_lin by adding-doubling (topLinV2), printed sub-layer order, 0.2 mm layers, modelFromSet(BUILTIN_SET, engine kernel, mcTarget ${BAKE_TARGET_DE00}, seed ${ESTIMATE_SEED}) in the v2 engine with every v2-only term null (flatTopModel)`,
      top_lin: bake(),
    };
    writeFileSync(
      new URL('../../src/assets/generic_top_lin.json', import.meta.url),
      JSON.stringify(asset),
    );
  });

  it('belongs to the shipped table and is the bake of the estimate model', () => {
    expect(column.table).toBe(defaultTable.version);
    expect(column.top_lin).toHaveLength(defaultTable.recipes.length);
    expect(shippedTopColumn()).not.toBeNull();
    const fresh = bake();
    fresh.forEach((v, i) =>
      v.forEach((x, k) =>
        expect(Math.abs(x - column.top_lin[i][k])).toBeLessThan(1e-4),
      ),
    );
  }, 600_000);
});
