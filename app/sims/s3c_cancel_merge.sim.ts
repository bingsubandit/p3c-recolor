// Applies the design's pre-print cancel rule (s3c-transparency-design-2026-12-17.md section 5, "Cancel if, with the owner's
// real inputs, all hypotheses coincide within the MDE for every coupon") to the rows written by `s3c_hypotheses.sim.ts`
// (files `s3c_cancel_*.json` under SHARDS). Writes `s3c_cancel_summary.json` and `.md` under SIM_OUT: differences only, no
// colour value. PRE-FREEZE CHECK, not a frozen prediction. The MDE is the design's PRIOR (T 0.025; dE00 2.5 to 7.5): the
// measured repeat sigma exists only after Job 1, so the verdict is conditional on it and the threshold is reported.
// Run: SHARDS=<dir> SIM_OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/s3c_cancel_merge.sim.ts
import { it } from 'vitest';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CELL_PAIRS,
  PRIOR_MDE,
  cancelCheck,
  type CouponAtNu,
} from '../src/lib/benchmark/s3cCancel';

it('s3c cancel check summary', () => {
  const dir = process.env.SHARDS ?? process.env.OUT ?? '/tmp/s3c_hypotheses';
  const out = process.env.SIM_OUT ?? dir;
  mkdirSync(out, { recursive: true });
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(join(d, e.name))
        : /^s3c_cancel_(?!summary).*\.json$/.test(e.name)
          ? [join(d, e.name)]
          : [],
    );
  const files = walk(dir).sort();
  if (files.length === 0) throw new Error(`no s3c_cancel_*.json under ${dir}`);
  const shards = files.map(
    (f) =>
      JSON.parse(readFileSync(f, 'utf8')) as {
        photons: number;
        seeds: number[];
        indexGrid: number[];
        rdCurve: number[];
        rows: CouponAtNu[];
      },
  );
  const rows = shards.flatMap((s) => s.rows);
  const scenarios = [
    {
      name: 'dE MDE 7.5 (largest of the prior band, favours cancelling)',
      dE: PRIOR_MDE.dE.high,
    },
    { name: 'dE MDE 2.5 (smallest of the prior band)', dE: PRIOR_MDE.dE.low },
  ];
  const verdicts = scenarios.map((s) => ({
    scenario: s.name,
    ...cancelCheck(rows, { T: PRIOR_MDE.T, dE: s.dE }),
  }));
  const coupons = [...new Set(rows.map((r) => r.coupon))];
  const detail = verdicts.map((v) => ({
    scenario: v.scenario,
    cancel: v.cancel,
    unconditional: v.unconditional,
    mde: v.mde,
    cancelThreshold: v.cancelThreshold,
    nuPoints: v.perNu.length,
    nuWithNoSeparatingCoupon: v.nonSeparating.length,
    // per coupon: at how many nu points it separates
    perCouponSeparatingShare: Object.fromEntries(
      coupons.map((c) => [
        c,
        v.perNu.filter((p) => p.separatingCoupons.includes(c)).length /
          v.perNu.length,
      ]),
    ),
    minOverNuOfLargestDivergence: v.cancelThreshold,
    rdRange: [Math.min(...shards[0].rdCurve), Math.max(...shards[0].rdCurve)],
  }));
  // per cell pair and observable kind: the smallest over nu of the largest divergence over coupons (the pair separates
  // somewhere at every nu when this exceeds the MDE of that kind)
  const nuKey = (r: CouponAtNu) => `${r.nu.n}|${r.nu.rd}`;
  const nus = [...new Set(rows.map(nuKey))];
  const pairs = CELL_PAIRS.map(([a, b], i) => {
    const per = (kind: 'reflected' | 'backlit') =>
      Math.min(
        ...nus.map((k) =>
          Math.max(
            0,
            ...rows
              .filter((r) => nuKey(r) === k)
              .flatMap((r) => r.obs.filter((o) => o.kind === kind))
              .map((o) => o.pairs[i]),
          ),
        ),
      );
    return {
      pair: `${a} vs ${b}`,
      reflectedDE: per('reflected'),
      backlitT: per('backlit'),
    };
  });
  const summary = {
    label:
      'pre-freeze check, not a frozen prediction; differences only (dE00, T); no colour value',
    photons: shards[0].photons,
    seeds: shards[0].seeds,
    indexGrid: shards[0].indexGrid,
    coupons,
    plateB:
      'not evaluated: SUNLU Mist Black has no published hex (no input for the prior); the rule needs every coupon to coincide, so plate A alone decides "do not cancel"',
    results: detail,
    pairMinOverNuOfMaxOverCoupons: pairs,
  };
  writeFileSync(
    join(out, 's3c_cancel_summary.json'),
    JSON.stringify(summary, null, 2) + '\n',
  );
}, 600_000);
