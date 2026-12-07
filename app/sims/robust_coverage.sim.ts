// Coverage study of the robust photo pipeline (v3/robust.ts): synthetic scenes (v3/synth.ts) in three frames per
// view, the pipeline's per-window dE00 sigma against the true signed dE00 error.
// Env: FAMILY=design|heldout|stress, S0 (first seed), N (scenes), PIECE (default 0), SIM_OUT (results dir).
// Pass rule (project/research/robust-photo-pipeline.md): the share of windows within 1 sigma is 68 +- 5 points and
// within 1.96 sigma is 95 +- 5; windows the gates exclude have larger errors than the kept ones. The design family
// is what the constants were tuned on; the held-out family has wider ranges and is scored once.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  FAMILY_DESIGN,
  FAMILY_HELDOUT,
  FAMILY_VALIDATION,
  type LightFamily,
} from '../src/lib/calibration/v3/synth';
import {
  coverage,
  runScene,
  scenePlan,
  type WindowRecord,
} from './robustCoverageLib';

/** Poor light on purpose: strong stripe glare on most surfaces, a big hot spot and noisy pixels. */
export const FAMILY_STRESS: LightFamily = {
  ...FAMILY_HELDOUT,
  name: 'stress',
  glareAmp: 0.2,
  glareEvent: 0.7,
  hotAmp: 0.5,
  noise: 0.03,
};

const FAMILIES: Record<string, LightFamily> = {
  design: FAMILY_DESIGN,
  heldout: FAMILY_HELDOUT,
  validation: FAMILY_VALIDATION,
  stress: FAMILY_STRESS,
};

/**
 * ABLATE=<group>: the held-out family with one group of ranges set back to the design family's (diagnosis of where
 * the extra error comes from; it uses the held-out family, which is then no longer held out).
 */
function ablated(base: LightFamily, group?: string): LightFamily {
  const d = FAMILY_DESIGN;
  const groups: Record<string, (keyof LightFamily)[]> = {
    hot: ['hotAmp', 'hotWidth'],
    glare: ['glareAmp', 'glareEvent'],
    optics: ['psf', 'veil', 'vignette'],
    bleed: ['bleed'],
    light: ['elevation', 'azimuth', 'ambient', 'lin', 'quad', 'zGrad'],
    noise: ['noise', 'jitter'],
  };
  const keys = group ? groups[group] : undefined;
  if (!keys) return base;
  const out: Record<string, unknown> = {
    ...base,
    name: `${base.name}-no-${group}`,
  };
  for (const k of keys) out[k] = d[k];
  return out as unknown as LightFamily;
}

it(
  'coverage',
  () => {
    const name = process.env.FAMILY ?? 'design';
    const fam = ablated(FAMILIES[name], process.env.ABLATE);
    const s0 = Number(process.env.S0 ?? 101);
    const n = Number(process.env.N ?? 48);
    const plan = scenePlan();
    const all: WindowRecord[] = [];
    const classes: string[] = [];
    const birges: number[] = [];
    let inconclusive = 0,
      viewsN = 0;
    for (let s = s0; s < s0 + n; s++) {
      const r = runScene(plan, s, fam, {
        piece: Number(process.env.PIECE ?? 0),
      });
      all.push(...r.windows);
      for (const v of r.result.views) {
        if (v.birge) birges.push(v.birge.factor);
      }
      for (const v of r.result.views)
        for (const [c, cv] of Object.entries(v.classes)) {
          viewsN++;
          if (cv.status === 'INCONCLUSIVE') {
            inconclusive++;
            classes.push(`${s}:${v.photo}:${c}`);
          }
        }
    }
    const byFeature: Record<string, unknown> = {};
    for (const f of new Set(all.map((w) => w.feature)))
      byFeature[f] = coverage(all.filter((w) => w.feature === f));
    const med = (a: number[]) => {
      const s = [...a].sort((x, y) => x - y);
      return s.length ? s[s.length >> 1] : NaN;
    };
    const kept = all.filter((w) => w.status !== 'excluded');
    const excl = all.filter((w) => w.status === 'excluded');
    const result = {
      family: name,
      seeds: [s0, s0 + n - 1],
      windows: all.length,
      all: coverage(all),
      keptOnly: coverage(kept),
      byFeature,
      medianAbsErrKept: med(kept.map((w) => Math.abs(w.err))),
      medianAbsErrExcluded: med(excl.map((w) => Math.abs(w.err))),
      birge: {
        mean: birges.reduce((a, b) => a + b, 0) / Math.max(1, birges.length),
        max: Math.max(...birges),
        shareAbove105:
          birges.filter((b) => b > 1.05).length / Math.max(1, birges.length),
      },
      classVerdicts: { total: viewsN, inconclusive, which: classes },
    };
    const out = process.env.SIM_OUT ?? '.';
    mkdirSync(out, { recursive: true });
    writeFileSync(
      join(
        out,
        `robust_coverage_${name}${process.env.ABLATE ?? ''}_${s0}.json`,
      ),
      JSON.stringify({ result, windows: all }),
    );
    console.log(JSON.stringify(result, null, 1));
  },
  6 * 3600_000,
);
