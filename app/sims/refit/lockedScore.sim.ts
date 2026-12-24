import { it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  modelFromJson,
  predict,
  type Model,
  type ModelJson,
} from '../../src/lib/lightmodel/model';
import { deltaE00, linToLab, type RGB } from '../../src/lib/color';

// Locked sets through the built-in table as the bench's "Ours, calibrated" does (a recipe on the table grid is read from
// the table, anything else simulated from the arm's model with 4000 photons, seed 7), once, all arms in one run.
// ARMS = JSON [{name, model, table}] with paths relative to the repo root. Rows: sims/enginefit/locked.json.
const OUT =
  process.env.SIM_OUT ?? '/tmp/claude-0/s/258095967343/scratchpad/refit_out';
mkdirSync(OUT, { recursive: true });
const root = new URL('../../../', import.meta.url).pathname;
const data = JSON.parse(
  readFileSync(`${root}app/sims/enginefit/locked.json`, 'utf8'),
);
const q = (v: number[], x: number) =>
  [...v].sort((a, b) => a - b)[
    Math.min(v.length - 1, Math.floor(x * v.length))
  ];
const stats = (des: number[]) => ({
  n: des.length,
  median: q(des, 0.5),
  p90: q(des, 0.9),
  mean: des.reduce((a, b) => a + b, 0) / des.length,
  des,
});
interface T {
  c: number[];
  r: number[];
  lin: number[][];
}
const lookup = (
  t: T[],
  model: Model,
  comps: number[],
  ratios: number[],
): RGB => {
  const hit = t.find(
    (e) =>
      e.c.length === comps.length &&
      e.c.every((c, i) => c === comps[i] + 1) &&
      e.r.every((r, i) => Math.abs(r - ratios[i]) < 1e-3),
  );
  return (hit ? hit.lin[0] : predict(model, comps, ratios, 90, 4000, 7)) as RGB;
};
it('locked score', () => {
  const arms = JSON.parse(process.env.ARMS!) as {
    name: string;
    model: string;
    table: string;
  }[];
  const res: Record<string, unknown> = {};
  for (const a of arms) {
    const model = modelFromJson(
      JSON.parse(readFileSync(`${root}${a.model}`, 'utf8')) as ModelJson,
    );
    const t = JSON.parse(
      readFileSync(`${root}${a.table}`, 'utf8'),
    ).recipes as T[];
    const r: Record<string, unknown> = {};
    for (const name of [
      'ledger-check-print',
      'ledger-check-print-paperK',
      'ledger-quick-black',
      'ledger-model-test',
    ])
      r[name] = stats(
        data[name].rows.map((x: any) =>
          deltaE00(x.lab, linToLab(lookup(t, model, x.comps, x.ratios))),
        ),
      );
    res[a.name] = r;
  }
  writeFileSync(`${OUT}/locked_score.json`, JSON.stringify(res));
  console.log(JSON.stringify(res, (k, v) => (k === 'des' ? undefined : v)));
}, 21600000);
