// Generator of src/assets/generic_table.json, the pre-baked generic estimate of the built-in CMYKW set.
// Skipped unless GEN_GENERIC_TABLE=1 (about 6 CPU-minutes):
//   GEN_GENERIC_TABLE=1 npx vitest run -c vitest.slow.config.ts tests/unit/genericTableGen.slow.test.ts
// The same model, photons and seed as the in-browser estimate (buildSetTable with the generic defaults of
// genericOptics.ts); tests/unit/genericTable.test.ts checks the shipped file against that path.
import { writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { BUILTIN_SET, buildSetTable } from '../../src/lib/filaments';
import { ESTIMATE_SEED, PREBAKED_PHOTONS } from '../../src/lib/genericOptics';
import { BAKE_TARGET_DE00 } from '../../src/lib/lightmodel/photonBudget';

describe('generic table generator', () => {
  it.skipIf(!process.env.GEN_GENERIC_TABLE)(
    'writes src/assets/generic_table.json',
    async () => {
      const built = await buildSetTable(BUILTIN_SET, {
        photons: PREBAKED_PHOTONS,
        seed: ESTIMATE_SEED,
        workers: 0,
      });
      const t = {
        ...built.table,
        version: `generic estimate of the built-in CMYKW set (hex + TD, generic shared optics, engine inversion and 90 degree column planned to ${BAKE_TARGET_DE00} dE00, v1 slope columns ${PREBAKED_PHOTONS} photons, seed ${ESTIMATE_SEED}, ${built.plan.count} recipes)`,
        prediction: {
          ...built.table.prediction!,
          prebaked: true,
        },
      };
      writeFileSync(
        new URL('../../src/assets/generic_table.json', import.meta.url),
        JSON.stringify(t),
      );
    },
    3_600_000,
  );
});
