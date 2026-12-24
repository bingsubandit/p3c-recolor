// ours_cal_v2 on Prusa's FITTING set only (never the holdout: benchV2Lib.ts refuses without SCORE_HOLDOUT=1, and this
// script never sets it). Method: scripts/benchV2Lib.ts and scripts/benchV2Cv.ts; text in project/research/ours-cal-v2.md.
//   PMODE=table S=<extinction scale>  every deposit of the grid at that scale -> OUT/table-s<S>.json (dE00 of every mix)
//   PMODE=cv    SHARDS=<dir>          reads all table-s*.json, nested leave-one-filament-out CV and the final fit
//                                      -> OUT/cv.json, OUT/fit.json (theta of the holdout command)
// Run: one job per S (variants "PMODE=table S=0.5" ...), then the merge command "PMODE=cv" on the shards.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  de00,
  labOf,
  loadSet,
  predictMixes,
  priorOptics,
} from '../scripts/benchV2Lib';
import {
  crossValidate,
  finalFit,
  stats,
  type DeTable,
} from '../scripts/benchV2Cv';

export const S_GRID = [0.5, 0.7, 1, 1.4, 2];
export const D_GRID = [0, 0.0025, 0.005, 0.01, 0.015, 0.02, 0.03, 0.04, 0.05];

const env = process.env;
const out = env.SIM_OUT ?? 'sim-out';
mkdirSync(out, { recursive: true });

it(`bench_v2_cv ${env.PMODE ?? 'table'}`, () => {
  const set = loadSet('fitting-set');
  if (env.PMODE === 'cv') {
    const dir = env.SHARDS!;
    const files = readdirSync(dir)
      .filter((f) => /^table-s.*\.json$/.test(f))
      .sort();
    const tabs = files
      .map(
        (f) =>
          JSON.parse(readFileSync(join(dir, f), 'utf8')) as {
            s: number;
            d: number[];
            de: number[][];
          },
      )
      .sort((a, b) => a.s - b.s);
    const t: DeTable = {
      s: tabs.map((x) => x.s),
      d: tabs[0].d,
      de: tabs.map((x) => x.de),
    };
    const cv = crossValidate(t, set.mixes);
    const fit = finalFit(t, set.mixes);
    const freq = { d0: 0, dfit: 0 };
    for (const c of cv.chosen) freq[c.variant]++;
    const summary = {
      grid: { s: t.s, d: t.d },
      nMixes: set.mixes.length,
      nFilaments: set.filaments.length,
      cv: {
        nested: stats(cv.nested),
        d0: stats(cv.d0),
        dfit: stats(cv.dfit),
        chosenFolds: freq,
      },
      finalFit: fit,
      folds: cv.folds,
      chosen: cv.chosen,
    };
    writeFileSync(join(out, 'cv.json'), JSON.stringify(summary, null, 2));
    writeFileSync(
      join(out, 'fit.json'),
      JSON.stringify({ variant: fit.variant, s: fit.s, d: fit.d }, null, 2),
    );
    console.log(JSON.stringify({ cv: summary.cv, finalFit: fit }, null, 2));
    return;
  }
  const s = Number(env.S);
  const optics = priorOptics(set.filaments, s);
  const de = D_GRID.map((d) =>
    predictMixes(set, optics, d).map((p, i) =>
      de00(labOf(p), set.mixes[i].lab!),
    ),
  );
  writeFileSync(
    join(out, `table-s${s}.json`),
    JSON.stringify({ s, d: D_GRID, de, mixIds: set.mixes.map((m) => m.id) }),
  );
  console.log(`s=${s}: median dE00 at d=0 ${stats(de[0]).median.toFixed(2)}`);
});
