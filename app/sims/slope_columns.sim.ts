// The shipped table's values at the slope angles (src/assets/generic_slope_lin.json, read by lib/flatTopPreview.ts),
// computed by the app's own route (lib/slopePair.ts) from the estimate model the other shipped columns come from.
//   SHARD=i/n  computes every n-th recipe from i into SIM_OUT/slopes-i.json (one GitHub job per shard)
//   MERGE=dir  writes the asset from all shard files under dir (run locally)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { it } from 'vitest';
import { BUILTIN_SET, modelFromSet } from '../src/lib/filaments';
import type { SlopeColumnAsset } from '../src/lib/flatTopPreview';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import { BAKE_TARGET_DE00 } from '../src/lib/lightmodel/photonBudget';
import { defaultTable } from '../src/lib/optimizer';
import { slopePair } from '../src/lib/slopePair';
import { flatTopModel } from '../src/lib/topColumnBake';

interface Shard {
  table: string;
  rows: { i: number; top: number[][]; under: number[][] }[];
}

const ASSET = resolve(__dirname, '../src/assets/generic_slope_lin.json');
const r5 = (v: readonly number[]) => v.map((x) => Math.round(x * 1e5) / 1e5);

it(
  'slope columns',
  () => {
    const n = defaultTable.recipes.length;
    if (process.env.MERGE) {
      const rows = (
        readdirSync(process.env.MERGE, { recursive: true }) as string[]
      )
        .filter((f) => /slopes-\d+\.json$/.test(f))
        .flatMap((f) => {
          const s = JSON.parse(
            readFileSync(join(process.env.MERGE!, f), 'utf8'),
          ) as Shard;
          if (s.table !== defaultTable.version)
            throw new Error('another table: ' + f);
          return s.rows;
        })
        .sort((a, b) => a.i - b.i);
      if (rows.length !== n || rows.some((r, i) => r.i !== i))
        throw new Error(`incomplete: ${rows.length} of ${n}`);
      const asset: SlopeColumnAsset = {
        table: defaultTable.version,
        model:
          'flatTopModel of the estimate model of the built-in set; staircase of lib/flatTopColour at 30 and 60 degrees, photons planned to MC_TARGET_DE00, seed 7',
        top: rows.map((r) => r.top as [number[], number[]]),
        under: rows.map((r) => r.under as [number[], number[]]),
      };
      writeFileSync(ASSET, JSON.stringify(asset));
      return;
    }
    const [k, of] = (process.env.SHARD ?? '0/1').split('/').map(Number);
    const model = flatTopModel(
      modelFromSet(BUILTIN_SET, {
        kernel: 'engine',
        mcTarget: BAKE_TARGET_DE00,
        seed: ESTIMATE_SEED,
      }),
    );
    const out: Shard = { table: defaultTable.version, rows: [] };
    for (let i = k; i < n; i += of) {
      const t = defaultTable.recipes[i];
      const recipe = { slots: t.c, ratios: t.r };
      out.rows.push({
        i,
        top: slopePair(model, { recipe, side: 'top' }).map(r5),
        under: slopePair(model, { recipe, side: 'under' }).map(r5),
      });
    }
    writeFileSync(
      join(process.env.SIM_OUT!, `slopes-${k}.json`),
      JSON.stringify(out),
    );
  },
  6 * 3600_000,
);
