// False-alarm and power study of the back-light/glare set-aside and G6 (combine.ts, guards.ts), fixed seeds.
// Synthetic cards: 16 cells, K photos, lighting scatter sigma_b per channel (multiplicative), pixel se 0.003.
// Run from app/: npx tsx scripts/false_alarm_study.ts [cards=2000] [mode=false|power|all]
import type { RGB } from '../src/lib/color';
import { combineMeasurements } from '../src/lib/calibration/combine';
import { SIGMA_B_PRIOR } from '../src/lib/calibration/guards';
import type { MeasuredNub } from '../src/lib/calibration/measure';

function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
const T0: RGB[] = [
  [0.62, 0.07, 0.3],
  [0.8, 0.78, 0.1],
  [0.4, 0.4, 0.45],
  [0.1, 0.09, 0.1],
  [0.8, 0.55, 0.45],
  [0.12, 0.13, 0.11],
  [0.1, 0.07, 0.12],
  [0.25, 0.27, 0.35],
  [0.1, 0.45, 0.8],
  [0.3, 0.3, 0.25],
  [0.05, 0.2, 0.3],
  [0.2, 0.08, 0.2],
  [0.12, 0.22, 0.3],
  [0.25, 0.35, 0.15],
  [0.4, 0.4, 0.55],
  [0.2, 0.3, 0.2],
];
const SE = process.env.SEV ? Number(process.env.SEV) : 0.003;
function photo(
  z: () => number,
  sigma: number,
  add = new Map<number, RGB>(),
): MeasuredNub[] {
  return T0.map((t, index) => {
    const a = add.get(index) ?? [0, 0, 0];
    const lin = t.map(
      (v, c) => v * Math.exp(sigma * z()) + a[c] + SE * z(),
    ) as RGB;
    return { index, raw: lin, lin, perNub: true, se: [SE, SE, SE] as RGB };
  });
}
const ALL = T0.map((_, i) => i);
const DEC13_BACK: [number, RGB][] = [
  [0, [0.07, -0.002, 0.019]],
  [1, [0.144, 0.097, -0.027]],
  [8, [0.002, 0.059, 0.157]],
];
const mode = process.argv[3] ?? 'all';
const N = Number(process.argv[2] ?? 2000);
const alpha = 0.05;
// exact-ish 95 % binomial interval (Clopper-Pearson-free: normal 2.5/97.5 % of Binomial(N, alpha), continuity-rounded)
const sd = Math.sqrt(N * alpha * (1 - alpha));
const lo = Math.floor(N * alpha - 1.96 * sd),
  hi = Math.ceil(N * alpha + 1.96 * sd);
if (mode !== 'power') {
  console.log(`false alarms, N=${N}, 95 % interval ${lo}-${hi}`);
  for (const [K, sigma] of [
    [2, SIGMA_B_PRIOR],
    [2, 0.03],
    [2, 0.08],
    [3, 0.03],
    [3, 0.08],
    [4, 0.03],
    [4, 0.08],
    [6, 0.03],
    [6, 0.08],
    [10, 0.03],
    [10, 0.08],
  ] as const) {
    const z = rng(100 + K + Math.round(sigma * 1000) * 7);
    let a = 0,
      g = 0;
    for (let r = 0; r < N; r++) {
      const c = combineMeasurements(
        Array.from({ length: K }, () => photo(z, sigma)),
        ALL,
      );
      if (c.dropped.length) a++;
      if (c.disagree.size) g++;
    }
    console.log(`K=${K} sigma_b=${sigma}: set-aside ${a}/${N}, G6 ${g}/${N}`);
  }
}
if (mode !== 'false') {
  console.log(
    `power on synthetic back light (Dec 13 offsets x scale; cells 1, 2, 9), N=${N}`,
  );
  for (const scale of [1, 2])
    for (const [K, sigma] of [
      [3, 0.03],
      [3, 0.08],
      [6, 0.03],
      [6, 0.08],
      [10, 0.03],
      [10, 0.08],
    ] as const) {
      const add = new Map<number, RGB>(
        DEC13_BACK.map(([i, v]) => [i, v.map((x) => scale * x) as RGB]),
      );
      const z = rng(900 + K + scale);
      const hit = [0, 0, 0];
      let any = 0;
      for (let r = 0; r < N; r++) {
        const ph = Array.from({ length: K }, (_, k) =>
          photo(z, sigma, k === 0 ? add : undefined),
        );
        const c = combineMeasurements(ph, ALL);
        [0, 1, 8].forEach((cell, j) => {
          if (
            c.dropped.some(
              (d) => d.cell === cell && d.photo === 1 && d.kind === 'back',
            )
          )
            hit[j]++;
        });
        if (c.dropped.some((d) => d.photo === 1 && d.kind === 'back')) any++;
      }
      console.log(
        `${scale}x K=${K} sigma_b=${sigma}: cell1 ${hit[0]}/${N}, cell2 ${hit[1]}/${N}, cell9 ${hit[2]}/${N}, any ${any}/${N}`,
      );
    }
}
