// Calibration check (not a selection) of the pure-wall rule of cardCoverage.test.ts: over SEEDS independent seeds
// (11 + 1000 k, none of them the test's), the share of pairs for which adding-doubling lies outside the Fieller
// interval (new rule, nominal 0.0027) or farther than 3 duSe from the raw ratio (old rule), at x1 photons.
// Cases: the default generic estimate (all pairs; f1c0 and f3c1 reported apart, AD-vs-MC geometry bias at x16) and
// filament 0 at albedo 0.99, 0.995, 0.998.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { BUILTIN_SET, modelFromSet } from '../src/lib/filaments';
import { cloneModel } from '../src/lib/lightmodel/model';
import { recipeKey } from '../src/lib/optimizer';
import {
  fiellerContains,
  sensitivityRows,
} from '../src/lib/calibration/cardCoverage';
import { pureWallAd } from '../tests/helpers/pureWallAd';

const SEEDS = Number(process.env.SEEDS ?? 50);
const OUT = process.env.SIM_OUT ?? '/tmp/s1f';
const base = modelFromSet(BUILTIN_SET, { seed: 7 });
const cases: Record<string, { model: typeof base; fils: number[] }> = {
  default: { model: base, fils: [0, 1, 2, 3, 4] },
};
for (const a of [0.99, 0.995, 0.998]) {
  const m = cloneModel(base);
  m.filaments[0].alb = [a, a, a];
  cases[`alb${a}`] = { model: m, fils: [0] };
}

it('fieller calibration', () => {
  const res: Record<string, unknown> = {};
  for (const [name, { model, fils }] of Object.entries(cases)) {
    const ad = fils.map((f) => [0, 1, 2].map((c) => pureWallAd(model, f, c)));
    const rows: { n: number; oldRej: number; newRej: number; unb: number }[] =
      [];
    const kinds: Record<string, number> = {};
    const per: Record<string, { n: number; oldRej: number; newRej: number }> =
      {};
    for (let k = 0; k < SEEDS; k++) {
      const solos = fils.map((f) => ({ slots: [f + 1], ratios: [1] }));
      const r = sensitivityRows(
        model,
        solos as never,
        undefined,
        11 + 1000 * (k + 1),
      );
      fils.forEach((f, i) => {
        const row = r.get(recipeKey(solos[i] as never))!;
        for (let c = 0; c < 3; c++) {
          const exact = ad[i][c];
          const oldRej = Math.abs(row.duRaw![c] - exact) / row.duSe![c] > 3;
          const fi = row.duFieller![c];
          const newRej = !fiellerContains(fi, exact);
          const key = `f${f}c${c}`;
          const p = (per[key] ??= { n: 0, oldRej: 0, newRej: 0 });
          p.n++;
          p.oldRej += oldRej ? 1 : 0;
          p.newRej += newRej ? 1 : 0;
          if (fi.kind !== 'interval')
            rows.push({ n: 0, oldRej: 0, newRej: 0, unb: 1 });
        }
      });
    }
    // pooled as in the results doc: the two pairs with an adding-doubling versus Monte Carlo geometry bias at x16
    // (filament 1 channel 0, filament 3 channel 1) apart from the rest
    const bias = new Set(['f1c0', 'f3c1']);
    const pool = (keep: (k: string) => boolean) =>
      Object.entries(per)
        .filter(([k]) => keep(k))
        .reduce(
          (a, [, p]) => ({
            n: a.n + p.n,
            oldRej: a.oldRej + p.oldRej,
            newRej: a.newRej + p.newRej,
          }),
          { n: 0, oldRej: 0, newRej: 0 },
        );
    res[name] = {
      per,
      pooledExcludingBiasPairs: pool((k) => !bias.has(k)),
      pooledBiasPairs: pool((k) => bias.has(k)),
      // sets that are not a bounded interval (rays, the whole line, a half line, empty), by kind
      unbounded: rows.length,
      unboundedByKind: kinds,
    };
    console.log(
      `CAL ${name} ${JSON.stringify(per)} unbounded=${rows.length} ${JSON.stringify(kinds)}`,
    );
  }
  mkdirSync(OUT, { recursive: true });
  // provenance: what ran, where and from which commit (the Actions run id is added by the committer from the run)
  const provenance = {
    script: 'app/sims/s1_fieller_calibration.sim.ts',
    commit: process.env.GITHUB_SHA ?? null,
    runId: process.env.GITHUB_RUN_ID ?? null,
    seeds: SEEDS,
    seedRule: '11 + 1000 (k + 1) for k < seeds, none of the test seed',
    photons: 'x1 (the test photons)',
    nominalTwoSidedLevel: 0.0027,
    rules: {
      old: 'abs(duRaw - exact) / duSe > 3 (normal 3 se, delta-method se)',
      new: 'exact not in the Fieller set (fiellerContains), t with batches - 1 df',
    },
    generatedAt: new Date().toISOString(),
  };
  writeFileSync(
    join(OUT, 's1_fieller.json'),
    JSON.stringify({ provenance, cases: res }, null, 2),
  );
}, 21_600_000);
