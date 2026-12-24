import { it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import tableJson from '../../tests/fixtures/historical/recipes.json' with { type: 'json' };
import { modelFromJson, type ModelJson } from '../../src/lib/lightmodel/model';
import { bake90 } from '../../src/lib/lightmodel/bakeCore';
import { BAKE_TARGET_DE00 } from '../../src/lib/lightmodel/photonBudget';
import { engineModel } from '../../src/lib/lightmodel/engine';
import type { RGB } from '../../src/lib/color';

// The 90-degree column of the built-in table on the engine for the optics in MODEL (a model_cone.json format file,
// path relative to the repo root), at BAKE_TARGET_DE00, seed 7: as rebake/table90.sim.ts. ARM names the output.
// SHARD / NSH split the 1905 recipes.
const OUT =
  process.env.SIM_OUT ?? '/tmp/claude-0/s/258095967343/scratchpad/refit_out';
mkdirSync(OUT, { recursive: true });
it('table90', () => {
  const shard = Number(process.env.SHARD ?? 0),
    nsh = Number(process.env.NSH ?? 1),
    arm = process.env.ARM ?? 'x';
  const root = new URL('../../../', import.meta.url).pathname;
  const model = modelFromJson(
    JSON.parse(
      readFileSync(`${root}${process.env.MODEL}`, 'utf8'),
    ) as ModelJson,
  );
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
    const cost = { steps: 0, photons: 0 };
    const eng = Array.from(
      bake90(
        m,
        e.c.map((x) => x - 1),
        e.r,
        { mcTarget: BAKE_TARGET_DE00 },
        7,
        cost,
      ),
    ) as RGB;
    out.push({ i, c: e.c, r: e.r, eng, photons: cost.photons });
  });
  writeFileSync(
    `${OUT}/table90_${arm}_${shard}.json`,
    JSON.stringify({
      arm,
      tau: BAKE_TARGET_DE00,
      seconds: (Date.now() - t0) / 1000,
      rows: out,
    }),
  );
}, 21600000);
