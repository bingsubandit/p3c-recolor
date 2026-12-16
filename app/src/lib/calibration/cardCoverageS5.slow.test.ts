// Slow tier: the likelihood-ratio rows of the coverage against an independent estimator, and the stability of the
// decision over seed sets (project/research/coverage-criterion-2026-12-15.md, section 5, steps 1 to 4).
import { afterEach, describe, expect, it } from 'vitest';
import * as Sets from '../sets';
import type { SetFilament } from '../filaments';
import { planCard } from './card';
import { coverageOf, planCoverage, sensitivityRows } from './cardCoverage';
import { currentModel } from './store';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

const F = (
  name: string,
  hex: string,
  td = 3,
  extra: Partial<SetFilament> = {},
): SetFilament => ({ slot: 0, name, hex, td, ...extra });
const EIGHT = [
  F('Red', '#d02020'),
  F('Orange', '#e8761a'),
  F('Yellow', '#e8d020'),
  F('Green', '#2fa04a'),
  F('Blue', '#2040d0'),
  F('Violet', '#6a2fa0', 2),
  F('Jet Black', '#101010', 0.6, { brand: 'Overture' }),
  F('Snow White', '#f2f2f2', 4, { brand: 'Bambu' }),
].map((f, i) => ({ ...f, slot: i + 1 }));

const SETS = ['cmykw', 'eight'] as const;
async function setup(which: (typeof SETS)[number]) {
  if (which === 'eight')
    await Sets.saveSet({ id: 'eight', name: 'eight', filaments: EIGHT });
  const plan = planCard();
  return { plan, model: currentModel() };
}

describe('S5 rule: coverage decision over seed sets', () => {
  // S5 v2 (Dec 16): this assertion is kept unchanged and EXPECTED TO FAIL (`it.fails`). With the Bayes action and the
  // derived band t = 1.657 (eps = 0.01 per decision) the 10 development seed sets do show decisive fit/keep label flips
  // (CI run of 6f0ee7f: 7 parameters on CMYKW, 8 on EIGHT); the v1 band (t = 5.8) hid them. The stability of the rule
  // is measured by S6 pass rule 3 over 120 seed sets (project/research/s6-prereg-2026-12-16.md). If a later rule
  // passes this test, `it.fails` turns red: change it back to `it`.
  for (const which of SETS)
    it.fails(
      `${which}: ten seed sets give no fit/keep flip (borderline may vary)`,
      async () => {
        const { plan, model } = await setup(which);
        const recipes = plan.nubs.map((n) => n.recipe);
        const refs = {
          ...(plan.refs.black !== undefined
            ? { black: recipes[plan.refs.black].slots[0] }
            : {}),
          ...(plan.refs.white !== undefined
            ? { white: recipes[plan.refs.white].slots[0] }
            : {}),
        };
        const ratios: number[][][] = [];
        const sets = new Set<string>();
        const decisions = new Set<string>();
        const seen = new Map<string, Set<string>>();
        for (let s = 0; s < 10; s++) {
          const rows = sensitivityRows(
            model,
            recipes,
            undefined,
            11 + s * 1009,
          );
          const cov = coverageOf(
            rows,
            {
              recipes,
              cells: plan.cells,
              stage: 'limited',
              materials: plan.materials,
              refs,
            },
            { rule: 's5' },
          );
          for (const m of cov.materials)
            m.mut.forEach((p, c) => {
              const key = `${m.name}/${c}`;
              seen.set(key, (seen.get(key) ?? new Set()).add(p.decision));
            });
          ratios.push(cov.materials.map((m) => m.mut.map((p) => p.ratio)));
          sets.add(cov.calibrated.join(','));
          decisions.add(
            cov.materials
              .map((m) => m.mut.map((p) => (p.constrained ? 1 : 0)).join(''))
              .join('|'),
          );
        }
        const lr = (m: number, c: number) => ratios.map((r) => r[m][c]);
        const sd = (v: number[]) => {
          const l = v.map(Math.log);
          const mean = l.reduce((a, b) => a + b, 0) / l.length;
          return Math.sqrt(
            l.reduce((a, b) => a + (b - mean) ** 2, 0) / (l.length - 1),
          );
        };
        const sds = plan.materials
          .flatMap((_, m) => [0, 1, 2].map((c) => sd(lr(m, c))))
          .filter(Number.isFinite);
        const spread = plan.materials
          .flatMap((_, m) => [0, 1, 2].map((c) => lr(m, c)))
          .filter((v) => Math.min(...v) > 1e-6)
          .map((v) => Math.max(...v) / Math.min(...v));
        const worst = Math.max(...spread);
        const median = sds.sort((a, b) => a - b)[sds.length >> 1];
        process.stderr.write(
          `${which}: median sd ln ratio ${median.toFixed(3)}, worst max/min ${worst.toFixed(2)}, decision sets ${sets.size}, patterns ${decisions.size}\n`,
        );
        // the decision itself: calibrated slots (0-based) and the 3-channel constrained pattern per material
        process.stderr.write(
          `${which}: decision set [${[...sets].join(' / ')}], patterns [${[...decisions].join(' / ')}]\n`,
        );
        // Step 6 (Dec 16): the plan's acceptance is no decision change outside 'borderline': no parameter is both fit and
        // keep over the seed sets. The set of calibrated materials and the fit pattern may vary through borderline
        // (reason for replacing the former one-set assertion: the decision now has a third state, `s5-band-prereg`).
        const flips = [...seen].filter(
          ([, d]) => d.has('fit') && d.has('keep'),
        );
        expect(flips.map(([k]) => k)).toEqual([]);
      },
      1_800_000,
    );
});

describe('S5 v2: the standard CMYKW card always calibrates something', () => {
  it('the fraction of seed sets that free no pair at all is reported and is 0 on the test seeds (the stop condition of S6)', async () => {
    const { plan, model } = await setup('cmykw');
    const all = new Set(plan.nubs.map((n) => n.index));
    const seeds = [0, 1, 2, 3, 4].map((s) => 21 + s * 1009);
    let nothing = 0;
    for (const seed of seeds) {
      const cov = planCoverage(model, plan, all, {
        seed,
        stages: ['accepted'],
        rule: 's5',
      }).accepted!;
      if (cov.free.length === 0) nothing++;
    }
    process.stderr.write(
      `CMYKW s5 v2: seed sets that calibrate nothing ${nothing} of ${seeds.length} (${nothing / seeds.length})\n`,
    );
    expect(nothing / seeds.length).toBe(0);
  }, 1_800_000);
});
