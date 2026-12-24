// S6 pass rule 3: the s5 v2 coverage decisions of at least 100 seed sets per fixture on the standard card (every cell
// accepted), no fits. One variant = FIX=cmykw|eight|dev8 SEEDS=a-b. Pre-declaration: project/research/s6-prereg-2026-12-16.md.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { planCoverage } from '../src/lib/calibration/cardCoverage';
import { S6_CONFIG, setupFixture, type FixtureName } from './s6Lib';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
const FIX = (process.env.FIX ?? 'cmykw') as FixtureName;
const [LO, HI] = (process.env.SEEDS ?? '0-0').split('-').map(Number);
const OUT = process.env.SIM_OUT ?? '/tmp/s6cov';

it(`s6 coverage ${FIX} seeds ${LO}-${HI}`, async () => {
  const { plan, model } = await setupFixture(FIX);
  const all = new Set(plan.nubs.map((x) => x.index));
  const runs: unknown[] = [];
  for (let k = LO; k <= HI; k++) {
    const t0 = Date.now();
    const cov = planCoverage(model, plan, all, {
      seed: S6_CONFIG.seedOf(k),
      stages: ['accepted'],
      rule: 's5',
    }).accepted!;
    runs.push({
      k,
      seed: S6_CONFIG.seedOf(k),
      seconds: (Date.now() - t0) / 1000,
      calibrated: cov.calibrated,
      free: cov.free,
      materials: cov.materials.map((m) => ({
        name: m.name,
        state: m.state,
        mut: m.mut.map((p) => ({
          label: p.decision,
          action: p.action,
          candidate: p.candidate,
          D: p.D,
          Dj: p.Dj,
          g: p.g,
          s: p.sMc,
        })),
      })),
    });
    process.stderr.write(`${FIX} k ${k}: ${(Date.now() - t0) / 1000} s\n`);
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, `s6cov_${FIX}_${LO}-${HI}.json`),
    JSON.stringify({ fixture: FIX, runs }),
  );
}, 21_600_000);
