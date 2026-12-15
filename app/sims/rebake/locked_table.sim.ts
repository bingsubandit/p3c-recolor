import { it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  modelFromJson,
  predict,
  type Model,
  type ModelJson,
} from '../../src/lib/lightmodel/model';
import modelJson from '../../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import {
  engineModel,
  engineObs,
  engineRgb,
} from '../../src/lib/lightmodel/engine';
import {
  BUILTIN_HEXES,
  BUILTIN_TDS,
  uncalibratedModel,
} from '../../scripts/benchLib';
import { deltaE00, linToLab, type RGB } from '../../src/lib/color';

// Locked sets, old table against new table (the 90-degree column re-baked on the engine at 0.43 dE00). SET=ledger:
// the calibration check print (both normalisations), the model test print (in-sample for the shipped optics, which
// were fitted on it) and the quick-black print, read from the table as the bench's "Ours, calibrated" does (a recipe
// on the 5% grid is looked up, anything else simulated from model_cone.json with 4000 photons, seed 7: the same on
// both arms). SET=prusa: Prusa's holdout through the bench's uncalibrated path (hex + TD prior, 20000 photons, seed
// 7). The table is not read on that path, so the arm compares the v1 kernel with the engine on the same uncalibrated
// optics (ARM=v1|engine), the change of the 90-degree column on optics without a table. Nothing here was chosen on
// these sets. TABLE_OLD / TABLE_NEW: recipes.json paths; LOCKED: the rows (ef_out/locked.json).
const OUT =
  process.env.SIM_OUT ?? '/tmp/claude-0/s/258095967343/scratchpad/rb_out';
mkdirSync(OUT, { recursive: true });
const data = JSON.parse(readFileSync(process.env.LOCKED!, 'utf8'));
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
it('locked table', () => {
  const set = process.env.SET ?? 'ledger';
  const res: Record<string, unknown> = { set };
  if (set === 'ledger') {
    const model = modelFromJson(modelJson as unknown as ModelJson);
    for (const arm of ['old', 'new']) {
      const t = JSON.parse(
        readFileSync(
          arm === 'old' ? process.env.TABLE_OLD! : process.env.TABLE_NEW!,
          'utf8',
        ),
      ).recipes as T[];
      const r: Record<string, unknown> = {};
      for (const name of [
        'ledger-check-print',
        'ledger-check-print-paperK',
        'ledger-model-test',
        'ledger-quick-black',
      ])
        r[name] = stats(
          data[name].rows.map((x: any) =>
            deltaE00(x.lab, linToLab(lookup(t, model, x.comps, x.ratios))),
          ),
        );
      res[arm] = r;
    }
  } else {
    const s = data['prusa-holdout'];
    const hexes: string[] = [
      ...new Set(s.rows.flatMap((r: any) => r.hex)),
    ] as string[];
    const m = uncalibratedModel(hexes, {
      rule: 'prior',
      td: hexes.map((h) => s.td[h]),
      level: 1,
      cap: 0.97,
      photons: 30000,
      iters: 14,
      seed: 7,
    });
    const em = engineModel(m);
    const slots = (r: any) => r.hex.map((h: string) => hexes.indexOf(h));
    for (const arm of ['v1', 'engine'])
      res[arm] = stats(
        s.rows.map((r: any) => {
          const lin =
            arm === 'v1'
              ? (predict(m, slots(r), r.ratios, 90, 20000, 7) as RGB)
              : engineRgb(em, engineObs(em, slots(r), r.ratios), 20000, 7)
                  .value;
          return deltaE00(r.lab, linToLab(lin));
        }),
      );
  }
  writeFileSync(`${OUT}/locked_table_${set}.json`, JSON.stringify(res));
  console.log(JSON.stringify(res, (k, v) => (k === 'des' ? undefined : v)));
}, 21600000);
