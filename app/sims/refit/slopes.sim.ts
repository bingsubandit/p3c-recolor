import { it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import tableJson from '../../tests/fixtures/historical/recipes.json' with { type: 'json' };
import oldJson from '../../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import {
  modelFromJson,
  predict,
  type ModelJson,
} from '../../src/lib/lightmodel/model';
import { deltaE00, linToLab, type RGB } from '../../src/lib/color';

// How far the slope columns (60, 30, 10 degrees, v1 kernel) of the shipped table sit from the v1 kernel on the NEW
// optics (MODEL) and, as the noise reference, on the OLD optics: every 10th recipe, 20000 photons, seed 7. Not applied.
const OUT =
  process.env.SIM_OUT ?? '/tmp/claude-0/s/258095967343/scratchpad/refit_out';
mkdirSync(OUT, { recursive: true });
it('slopes', () => {
  const root = new URL('../../../', import.meta.url).pathname;
  const arms: Record<string, ReturnType<typeof modelFromJson>> = {
    old: modelFromJson(oldJson as unknown as ModelJson),
    new: modelFromJson(
      JSON.parse(
        readFileSync(`${root}${process.env.MODEL}`, 'utf8'),
      ) as ModelJson,
    ),
  };
  const recs = (tableJson as any).recipes as {
    c: number[];
    r: number[];
    lin: number[][];
  }[];
  const res: Record<string, Record<string, number[]>> = { old: {}, new: {} };
  recs.forEach((e, i) => {
    if (i % 10 !== 0) return;
    for (const arm of ['old', 'new'])
      [60, 30, 10].forEach((a, k) => {
        const lin = predict(
          arms[arm],
          e.c.map((x) => x - 1),
          e.r,
          a,
          20000,
          7,
        ) as RGB;
        (res[arm][a] ??= []).push(
          deltaE00(linToLab(lin), linToLab(e.lin[k + 1] as RGB)),
        );
      });
  });
  const q = (v: number[], x: number) =>
    [...v].sort((a, b) => a - b)[
      Math.min(v.length - 1, Math.floor(x * v.length))
    ];
  const sum: Record<string, unknown> = {};
  for (const arm of ['old', 'new'])
    for (const a of ['60', '30', '10']) {
      const v = res[arm][a];
      sum[`${arm}_${a}`] = {
        n: v.length,
        median: q(v, 0.5),
        p90: q(v, 0.9),
        mean: v.reduce((x, y) => x + y, 0) / v.length,
      };
    }
  writeFileSync(`${OUT}/slopes.json`, JSON.stringify(sum));
  console.log(JSON.stringify(sum));
}, 21600000);
