// The shipped tables' values at the slope angles (src/assets/generic_slope_lin.json and public/legacy/slope_lin.json,
// read by lib/flatTopPreview.ts), computed by the app's own route (lib/slopePair.ts) from the estimate model the other
// shipped columns come from.
//   SET=generic|builtin (default generic)
//   SHARD=i/n  computes every n-th recipe from i into SIM_OUT/slopes-SET-i.json (one GitHub job per shard)
//   LOW=1      only the values at 15 degrees (`top_low`, `under_low`), the others stay as they are
//   MERGE=dir  writes the asset of SET from all shard files under dir (run locally)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { it } from 'vitest';
import { BUILTIN_SET, GENERIC_SET, modelFromSet } from '../src/lib/filaments';
import type { SlopeColumnAsset } from '../src/lib/flatTopPreview';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import { BAKE_TARGET_DE00 } from '../src/lib/lightmodel/photonBudget';
import generic from '../src/assets/generic_table.json';
import legacy from '../public/legacy/table.json';
import { slopeLow, slopePair } from '../src/lib/slopePair';
import { flatTopModel } from '../src/lib/topColumnBake';

interface Shard {
  table: string;
  rows: { i: number; top: number[][]; under: number[][] }[];
}

const set = process.env.SET === 'builtin' ? 'builtin' : 'generic';
const table = set === 'builtin' ? legacy : generic;
const ASSET = resolve(
  __dirname,
  set === 'builtin'
    ? '../public/legacy/slope_lin.json'
    : '../src/assets/generic_slope_lin.json',
);
const low = process.env.LOW === '1';
const r5 = (v: readonly number[]) => v.map((x) => Math.round(x * 1e5) / 1e5);

it(
  'slope columns',
  () => {
    const n = table.recipes.length;
    if (process.env.MERGE) {
      const rows = (
        readdirSync(process.env.MERGE, { recursive: true }) as string[]
      )
        .filter((f) => new RegExp(`slopes-${set}-\\d+\\.json$`).test(f))
        .flatMap((f) => {
          const s = JSON.parse(
            readFileSync(join(process.env.MERGE!, f), 'utf8'),
          ) as Shard;
          if (s.table !== table.version) throw new Error('another table: ' + f);
          return s.rows;
        })
        .sort((a, b) => a.i - b.i);
      if (rows.length !== n || rows.some((r, i) => r.i !== i))
        throw new Error(`incomplete: ${rows.length} of ${n}`);
      const old = JSON.parse(readFileSync(ASSET, 'utf8')) as SlopeColumnAsset;
      const asset: SlopeColumnAsset = low
        ? {
            ...old,
            model:
              'flatTopModel of the estimate model; staircase of lib/flatTopColour at 30 and 60 degrees (`top`, `under`) and at 15 (`top_low`, `under_low`), photons planned to MC_TARGET_DE00, seed 7',
            top_low: rows.map((r) => r.top[0]),
            under_low: rows.map((r) => r.under[0]),
          }
        : {
            ...old,
            table: table.version,
            top: rows.map((r) => r.top as [number[], number[]]),
            under: rows.map((r) => r.under as [number[], number[]]),
          };
      writeFileSync(ASSET, JSON.stringify(asset));
      return;
    }
    const [k, of] = (process.env.SHARD ?? '0/1').split('/').map(Number);
    const model = flatTopModel(
      modelFromSet(set === 'builtin' ? BUILTIN_SET : GENERIC_SET, {
        kernel: 'engine',
        mcTarget: BAKE_TARGET_DE00,
        seed: ESTIMATE_SEED,
      }),
    );
    const out: Shard = { table: table.version, rows: [] };
    for (let i = k; i < n; i += of) {
      const t = table.recipes[i];
      const recipe = { slots: t.c, ratios: t.r };
      const at = (side: 'top' | 'under') =>
        (low
          ? [slopeLow(model, { recipe, side })]
          : slopePair(model, { recipe, side })
        ).map(r5);
      out.rows.push({ i, top: at('top'), under: at('under') });
    }
    writeFileSync(
      join(process.env.SIM_OUT!, `slopes-${set}-${k}.json`),
      JSON.stringify(out),
    );
  },
  6 * 3600_000,
);
