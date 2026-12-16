// S5 acceptance (stage 2 plan; project/research/s5-band-prereg-2026-12-16.md): the coverage decision over 20 fresh seed
// sets on the CMYKW and the EIGHT card, every cell accepted, the shipped growth cap. One variant = one fixture and a
// block of seed indices (SET=cmykw|eight SEEDS=a-b). Writes one JSON shard per variant; s5_band_merge.mjs counts flips.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import * as Sets from '../src/lib/sets';
import { planCard } from '../src/lib/calibration/card';
import {
  planCoverage,
  type CardCoverage,
} from '../src/lib/calibration/cardCoverage';
import { currentModel } from '../src/lib/calibration/store';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};

const SET = (process.env.SET ?? 'cmykw') as 'cmykw' | 'eight';
const [LO, HI] = (process.env.SEEDS ?? '0-0').split('-').map(Number);
const OUT = process.env.SIM_OUT ?? '/tmp/s5band';
/** seed k of the 20 (none of them 11 + 1009 s, the development seeds) */
const seedOf = (k: number) => 7001 + 1009 * k;

const F = (name: string, hex: string, td = 3, extra = {}) => ({
  slot: 0,
  name,
  hex,
  td,
  ...extra,
});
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

it(`s5 band ${SET} seeds ${LO}-${HI}`, async () => {
  if (SET === 'eight')
    await Sets.saveSet({
      id: 'eight',
      name: 'eight',
      filaments: EIGHT as never,
    });
  const plan = planCard();
  const all = new Set(plan.nubs.map((n) => n.index));
  const runs: unknown[] = [];
  for (let k = LO; k <= HI; k++) {
    const t0 = Date.now();
    const cov: CardCoverage = planCoverage(currentModel(), plan, all, {
      seed: seedOf(k),
      stages: ['accepted'],
      rule: 's5',
    }).accepted!;
    runs.push({
      k,
      seed: seedOf(k),
      seconds: (Date.now() - t0) / 1000,
      calibrated: cov.calibrated,
      free: cov.free,
      materials: cov.materials.map((m) => ({
        name: m.name,
        state: m.state,
        mut: m.mut.map((p) => ({
          decision: p.decision,
          candidate: p.candidate,
          D: p.D,
          sMc: p.sMc,
          Dj: p.Dj,
          g: p.g,
          action: p.action,
          band: p.band,
          growth: p.growth,
        })),
      })),
    });
    process.stderr.write(`${SET} seed ${k}: ${(Date.now() - t0) / 1000} s\n`);
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, `s5band_${SET}_${LO}-${HI}.json`),
    JSON.stringify({ set: SET, runs }),
  );
}, 21_600_000);
