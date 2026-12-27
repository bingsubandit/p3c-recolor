// The preview's interpolation below 30 degrees against direct engine runs, on mixes used by no earlier check (the
// `USED` lists are those of the Dec 27 angle study). Writes, per set, the direct values at 10, 15 and 22.5 degrees of
// every 59th table mix not used there; slope_check is compared with the shipped knots by scripts/slope_check.ts.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { BUILTIN_SET, GENERIC_SET, modelFromSet } from '../src/lib/filaments';
import { slopeColour } from '../src/lib/flatTopColour';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import { BAKE_TARGET_DE00 } from '../src/lib/lightmodel/photonBudget';
import generic from '../src/assets/generic_table.json';
import legacy from '../public/legacy/table.json';
import { flatTopModel } from '../src/lib/topColumnBake';

const USED = {
  generic: [
    4, 14, 21, 32, 35, 36, 83, 85, 90, 94, 96, 166, 181, 185, 188, 281, 426,
    575, 659, 804, 949, 1094, 1182, 1307, 1323, 1332, 1352, 1440, 1468, 1617,
    1709, 1846,
  ],
  builtin: [
    2, 4, 14, 20, 21, 34, 37, 38, 90, 92, 96, 97, 164, 166, 168, 178, 182, 186,
    281, 426, 575, 659, 804, 949, 1094, 1182, 1323, 1344, 1353, 1368, 1468,
    1617, 1709, 1846,
  ],
};

it(
  'slope check',
  () => {
    for (const set of ['generic', 'builtin'] as const) {
      const table = set === 'builtin' ? legacy : generic;
      const model = flatTopModel(
        modelFromSet(set === 'builtin' ? BUILTIN_SET : GENERIC_SET, {
          kernel: 'engine',
          mcTarget: BAKE_TARGET_DE00,
          seed: ESTIMATE_SEED,
        }),
      );
      const rows = [];
      for (let i = 11; i < table.recipes.length; i += 59) {
        const t = table.recipes[i];
        if (t.c.length < 2 || USED[set].includes(i)) continue;
        const recipe = { slots: t.c, ratios: t.r };
        rows.push({
          i,
          direct: [10, 15, 22.5].map((a) =>
            // another seed than the baked knots', so the comparison sees the engine's noise
            slopeColour(model, recipe, 'top', a, 11),
          ),
        });
      }
      writeFileSync(
        join(process.env.SIM_OUT!, `check-${set}.json`),
        JSON.stringify(rows),
      );
    }
  },
  3600_000,
);
