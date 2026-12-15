import { it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import modelJson from '../../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import tableJson from '../../tests/fixtures/historical/recipes.json' with { type: 'json' };
import {
  modelFromJson,
  predict,
  type ModelJson,
} from '../../src/lib/lightmodel/model';
import { bake90 } from '../../src/lib/lightmodel/bakeCore';
import { engineModel } from '../../src/lib/lightmodel/engine';
import type { RGB } from '../../src/lib/color';

// What the engine's 90-degree column would change in the shipped table (all 1905 recipes), by shard. Per recipe: the
// engine value at the planned photons (TAU dE00), the photons spent, and (every 10th recipe) the v1 kernel at 90 and
// 60 degrees with 100000 photons (the same model), to size the engine/v1 gap at 90 against the 90 -> 60 step.
const OUT =
  process.env.SIM_OUT ?? '/tmp/claude-0/s/258095967343/scratchpad/ef_out';
mkdirSync(OUT, { recursive: true });
it('table90', () => {
  const shard = Number(process.env.SHARD ?? 0),
    nsh = Number(process.env.NSH ?? 1),
    tau = Number(process.env.TAU ?? 0.4333);
  const model = modelFromJson(modelJson as unknown as ModelJson);
  const m = engineModel(model);
  const recs = (tableJson as any).recipes as {
    c: number[];
    r: number[];
    lin: number[][];
  }[];
  const out: unknown[] = [];
  const t0 = Date.now();
  recs.forEach((e, i) => {
    if (i % nsh !== shard) return;
    const comps = e.c.map((x) => x - 1);
    const cost = { steps: 0, photons: 0 };
    const eng = Array.from(
      bake90(m, comps, e.r, { mcTarget: tau }, 7, cost),
    ) as RGB;
    const row: Record<string, unknown> = {
      i,
      c: e.c,
      r: e.r,
      eng,
      photons: cost.photons,
      shipped: e.lin,
    };
    if (i % 10 === 0) {
      row.v1_90 = predict(model, comps, e.r, 90, 100000, 7);
      row.v1_60 = predict(model, comps, e.r, 60, 100000, 7);
    }
    out.push(row);
  });
  writeFileSync(
    `${OUT}/table90_${shard}.json`,
    JSON.stringify({ tau, seconds: (Date.now() - t0) / 1000, rows: out }),
  );
  console.log(
    'shard',
    shard,
    'rows',
    out.length,
    'seconds',
    ((Date.now() - t0) / 1000).toFixed(0),
  );
}, 21600000);
