// Black-point handling of the one-step map (project/research/onestep-black-point-2026-12-21.md).
//   MAPPING=baseline|bpc|lightness|none   the move into the printable range (lib/onestep/solve.ts MappingMode)
//   SET=A (default)                        development seed set: the selection runs here only
//   SET=LOCKED LOCKED_RUN=1                the once-only scoring: seed set B, the painted cube colours, the
//                                          Prusa holdout (refused without LOCKED_RUN=1)
// Score of a case: weighted mean ΔE00 between the original target and the predicted colour of the picked
// recipe, N free mixed recipes (pure filaments free, greedy + swaps, lambda 0), N in {4, 8, 16, 24}; sets of
// colours (cube, Prusa holdout): every colour its nearest recipe (N unlimited). Writes bpc-<MAPPING>-<SET>.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { deltaE00, hexToLab, type Lab } from '../src/lib/color';
import {
  chromaWeightedHueError,
  weightedMean,
  weightedQuantile,
} from '../src/lib/onestep/metrics';
import {
  buildProblem,
  mapLab,
  oneStepSolve,
  setMappingMode,
  solveSize,
  type Client,
  type MappingMode,
} from '../src/lib/onestep/solve';
import {
  CLASS_IDS,
  generateSet,
  packedToLab,
  packedToLin,
  type SeedSetName,
} from '../src/lib/onestep/testset';
import {
  candidateRecipes,
  defaultTable,
  predictedLin,
  recipeKey,
} from '../src/lib/optimizer';
import { load } from '../src/lib/threemf/load';

const MAPPING = (process.env.MAPPING ?? 'baseline') as MappingMode;
const SET = process.env.SET ?? 'A';
const OUT =
  process.env.SIM_OUT ?? join(process.cwd(), '../project/research/onestep');
const NS = [4, 8, 16, 24];
if (SET !== 'A' && process.env.LOCKED_RUN !== '1')
  throw new Error('locked sets are refused: set LOCKED_RUN=1 for the one run');

const q = (v: number[], p: number) =>
  weightedQuantile(
    v,
    Float64Array.from(v, () => 1 / v.length),
    p,
  );

function scoreColours(hexes: string[]) {
  const clients: Client[] = hexes.map((h) => ({ lab: hexToLab(h), w: 1 }));
  const r = oneStepSolve(clients, { N: null, lambda: 0 });
  const de = clients.map((c, i) =>
    deltaE00(c.lab, r.facilities[r.assign[i]].lab),
  );
  return {
    n: hexes.length,
    mean: de.reduce((s, x) => s + x, 0) / de.length,
    median: q(de, 0.5),
    p90: q(de, 0.9),
    worst: Math.max(...de),
    distinct: new Set(r.recipes.map(recipeKey)).size,
  };
}

function seedSet(set: SeedSetName) {
  const cr = candidateRecipes();
  const linOf = cr.map((c) => predictedLin(c.recipe, 90));
  const rows: Record<string, number>[] = [];
  for (const c of generateSet(set)) {
    const labs = c.colors.map((x) => packedToLab(x.packed));
    const lins = c.colors.map((x) => packedToLin(x.packed));
    const W = c.colors.reduce((s, x) => s + x.w, 0);
    const w = Float64Array.from(c.colors, (x) => x.w / W);
    const clients: Client[] = labs.map((lab, i) => ({ lab, w: c.colors[i].w }));
    const pr = buildProblem(clients, { N: 0, lambda: 0 });
    for (const N of NS) {
      const s = solveSize(pr, N);
      const picks = Array.from(s.assign);
      const de = labs.map((l, i) => deltaE00(l, pr.facilities[picks[i]].lab));
      const row: Record<string, number> = {
        cls: c.cls,
        seed: c.seed,
        N,
        meanDe: weightedMean(de, w),
        p95De: weightedQuantile(de, w, 0.95),
      };
      if (c.cls === 2)
        row.hueErrDeg = chromaWeightedHueError(
          lins,
          picks.map((j) =>
            j < cr.length
              ? linOf[j]
              : predictedLin(pr.facilities[j].recipe, 90),
          ),
          w,
        );
      rows.push(row);
    }
  }
  const byClass = CLASS_IDS.map((cls) => {
    const r = rows.filter((x) => x.cls === cls);
    const perN = NS.map((N) =>
      mean(r.filter((x) => x.N === N).map((x) => x.meanDe)),
    );
    const hue = r.filter((x) => x.hueErrDeg !== undefined);
    return {
      cls,
      perN,
      mean: mean(perN),
      hueErrDeg: hue.length ? mean(hue.map((x) => x.hueErrDeg)) : null,
    };
  });
  return { rows, byClass, overall: mean(byClass.map((b) => b.mean)) };
}
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

/** Black and white of the active table: the picked recipe, its percentages, ΔE00 to the target. */
function bw() {
  const out: Record<string, unknown> = {};
  for (const [name, hex] of [
    ['black', '#000000'],
    ['white', '#ffffff'],
  ]) {
    const r = oneStepSolve([{ lab: hexToLab(hex), w: 1 }], {
      N: null,
      lambda: 0,
    });
    const f = r.facilities[r.assign[0]];
    out[name] = {
      slots: f.recipe.slots,
      percent: f.recipe.ratios.map((x) => Math.round(x * 100)),
      de: deltaE00(hexToLab(hex), f.lab),
    };
  }
  return out;
}

it(`onestep black point ${MAPPING} ${SET}`, async () => {
  setMappingMode(MAPPING);
  void mapLab;
  const res: Record<string, unknown> = {
    mapping: MAPPING,
    set: SET,
    tableVersion: defaultTable.version.trim(),
    candidates: candidateRecipes().length,
    blackWhite: bw(),
  };
  if (SET === 'A') res.seedA = seedSet('A');
  else {
    res.seedB = seedSet('B');
    const m = await load(
      new Uint8Array(
        readFileSync(join(process.cwd(), 'public/examples/painted_cube.3mf')),
      ),
    );
    res.cube = scoreColours(m.usedExtruders.map((e) => m.sourcePalette[e - 1]));
    const hold = readFileSync(
      join(process.cwd(), '../data/benchmark/prusa/holdout-set.jsonl'),
      'utf8',
    )
      .trim()
      .split('\n')
      .map((l) => (JSON.parse(l) as { hex: string }).hex);
    res.prusaHoldout = scoreColours(hold);
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, `bpc-${MAPPING}-${SET}.json`),
    JSON.stringify(res, null, 1),
  );
});
export type { Lab };
