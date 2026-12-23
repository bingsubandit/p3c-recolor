// The decision rules of the second test of the clipped-solid fix, pure functions of the per-run results:
// project/research/card-clip-second-test-2026-12.md. No file access, so that the unit test can feed them made-up runs.
import { summarize } from '../../src/lib/benchmark/calibratedArm';
import { mulberry32 } from '../../src/lib/benchmark/lightUtil';
import { fUpper } from '../../src/lib/calibration/guards';

export const N_AFFECTED = 2112;
export const BOOT_SEED = 20270103;
const BOOT_N = 10000;
export const MARGIN = 0.15;
/** the margin formula at the first test's 90th percentile; reported, decides nothing */
const MARGIN_AT_P90 = 0.07;
/** one-sided confidence of rules 1 and 2 (two attempts), and of rule 3 */
const P_MAIN = 0.975;
const P_CLASS = 0.95;

export interface Arm {
  rms: number;
  /** rms over the targets that contain a filament with a released channel, and over the others */
  withReleased: number | null;
  withoutReleased: number | null;
  /** dE00 of the solid cell of every released filament against its true colour */
  solid: number[];
  /** the same with prediction and true colour clipped to sRGB */
  solidClipped: number[];
  seconds: number;
}
export interface Run {
  run: number;
  cls: number;
  affected: boolean;
  failed?: string;
  free?: number[];
  released?: [number, number][];
  current?: Arm;
  releasedArm?: Arm;
  lmCurrent?: Arm;
  lmReleased?: Arm;
  floor002?: Arm;
  identical?: boolean;
  /** dE00 of the released filaments' solid readings against their true colour, both clipped to sRGB */
  readingClipped?: number[];
}

/**
 * The runs from 0 to the one that is the n-th affected, in index order; `missing` is the first absent index before it.
 * `get` is asked for no run beyond.
 */
export function collect(get: (i: number) => Run | undefined, n: number) {
  const runs: Run[] = [];
  let affected = 0;
  let i = 0;
  for (; affected < n; i++) {
    const r = get(i);
    if (!r) return { runs, affected, missing: i as number | undefined };
    runs.push(r);
    if (r.affected) affected++;
  }
  return { runs, affected, missing: undefined };
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v: number[]) => {
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
};
/** Student t quantile, p > 0.5: t^2 is F(1, df) at twice the upper tail */
export const tq = (p: number, df: number) =>
  Math.sqrt(fUpper(1, df, 2 * (1 - p)));
/** mean and its one-sided bounds at confidence p */
export function bounds(d: number[], p: number) {
  const m = mean(d);
  const h = (tq(p, d.length - 1) * sd(d)) / Math.sqrt(d.length);
  return { n: d.length, mean: m, sd: sd(d), lower: m - h, upper: m + h };
}
const p90 = (v: number[]) => summarize(v).p90;

/** paired percentile bootstrap over runs: the upper bound of p90(b) - p90(a), type 7 */
function p90RiseUpper(a: number[], b: number[]) {
  const u = mulberry32(BOOT_SEED);
  const boot = Array.from({ length: BOOT_N }, () => {
    const x = new Array<number>(a.length);
    const y = new Array<number>(a.length);
    for (let j = 0; j < a.length; j++) {
      const k = Math.floor(u() * a.length);
      x[j] = a[k];
      y[j] = b[k];
    }
    return p90(y) - p90(x);
  }).sort((p, q) => p - q);
  const pos = (BOOT_N - 1) * P_MAIN;
  return (
    boot[Math.floor(pos)] +
    (boot[Math.ceil(pos)] - boot[Math.floor(pos)]) * (pos - Math.floor(pos))
  );
}

const stats = (v: number[]) => (v.length ? summarize(v) : null);
const avg = (v: (number | null)[]) => {
  const q = v.filter((a): a is number => a !== null);
  return q.length ? mean(q) : null;
};
const ARMS = [
  'current',
  'releasedArm',
  'lmCurrent',
  'lmReleased',
  'floor002',
] as const;

/** the registered rules over the collected runs, and what is reported beside them */
export function analyse(runs: Run[], colours: readonly (readonly string[])[]) {
  const failed = runs.filter((r) => r.failed).map((r) => [r.run, r.failed]);
  const ok = runs.filter((r) => !r.failed);
  const aff = ok.filter((r) => r.affected);
  const diff = (r: Run) => r.releasedArm!.rms - r.current!.rms;
  const d = aff.map(diff);
  const cur = aff.map((r) => r.current!.rms);
  const rel = aff.map((r) => r.releasedArm!.rms);
  const upper = p90RiseUpper(cur, rel);
  const classes = colours.map((c, cls) => {
    const inClass = ok.filter((r) => r.cls === cls);
    const a = inClass.filter((r) => r.affected);
    return {
      cls,
      colours: c,
      runs: inClass.length,
      affected: a.length,
      share: a.length / inClass.length,
      tested: a.length >= 20,
      ...(a.length >= 20 ? { d: bounds(a.map(diff), P_CLASS) } : {}),
    };
  });
  const unaffected = ok.filter((r) => !r.affected);
  const different = unaffected.filter((r) => !r.identical).map((r) => r.run);
  const primary = bounds(d, P_MAIN);
  const rules = {
    primary: { ...primary, pass: primary.upper < 0 },
    tail: {
      p90Current: p90(cur),
      p90Released: p90(rel),
      upper,
      margin: MARGIN,
      pass: upper <= MARGIN,
    },
    classes: {
      classes,
      pass: classes.every((c) => !c.d || c.d.lower <= 0),
    },
    unaffected: {
      runs: unaffected.length,
      different,
      pass: different.length === 0,
    },
  };
  const pass = failed.length === 0 && Object.values(rules).every((r) => r.pass);
  const armStats = (name: (typeof ARMS)[number]) => {
    const of = (r: Run) => r[name]!;
    return {
      rms: summarize(aff.map((r) => of(r).rms)),
      withReleased: avg(aff.map((r) => of(r).withReleased)),
      withoutReleased: avg(
        aff.filter((r) => r.released!.length).map((r) => of(r).withoutReleased),
      ),
      seconds: mean(aff.map((r) => of(r).seconds)),
      solid: stats(aff.flatMap((r) => of(r).solid)),
      solidClipped: stats(aff.flatMap((r) => of(r).solidClipped)),
      solidByClass: colours.map((_, cls) => {
        const a = aff.filter((r) => r.cls === cls);
        return {
          cls,
          solid: stats(a.flatMap((r) => of(r).solid)),
          solidClipped: stats(a.flatMap((r) => of(r).solidClipped)),
        };
      }),
    };
  };
  const compare = (a: (typeof ARMS)[number], b: (typeof ARMS)[number]) =>
    bounds(
      aff.map((r) => r[b]!.rms - r[a]!.rms),
      P_CLASS,
    );
  const reported = {
    affected: aff.length,
    affectedWithRelease: aff.filter((r) => r.released!.length).length,
    worse: d.filter((x) => x > 0).length / d.length,
    worseByMoreThanMargin: d.filter((x) => x > MARGIN).length / d.length,
    largestWorsening: d.reduce((m, x) => Math.max(m, x), -Infinity),
    tailWithin007: upper <= MARGIN_AT_P90,
    readingClipped: stats(aff.flatMap((r) => r.readingClipped!)),
    arms: Object.fromEntries(ARMS.map((a) => [a, armStats(a)])),
    lm: compare('lmCurrent', 'lmReleased'),
    floor002MinusCurrent: compare('current', 'floor002'),
    releasedMinusFloor002: compare('floor002', 'releasedArm'),
  };
  return {
    runs: runs.length,
    failed,
    pass,
    rules,
    reported,
    perRun: ok.map((r) => [
      r.run,
      r.affected ? 1 : 0,
      Number(r.current!.rms.toFixed(3)),
      Number(r.releasedArm!.rms.toFixed(3)),
    ]),
  };
}
