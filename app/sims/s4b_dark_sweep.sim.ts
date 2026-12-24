// S4b: paired-seed sweep of the continuous dark-lightness transition of muPrior. Pre-declaration:
// project/research/s4b-dark-l-continuity-prereg-2026-12-16.md. Synthetic only. Writes SIM_OUT/s4a_sweep.json and prints the
// summary. One variant per process (env VARIANT), so the variants run in parallel on the 4 cores.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { hexToLab, linToLab, deltaE00 } from '../src/lib/color';
import { modelFromSet, muPrior, type FilamentSet } from '../src/lib/filaments';
import {
  bakeSnapshot,
  bakeSnapshotRecipes,
} from '../src/lib/lightmodel/bakeCore';

const OUT = process.env.SIM_OUT ?? '/tmp/s4b';
const PHOTONS = Number(process.env.PHOTONS ?? 4000);
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const NULL_SEEDS = [9, 10, 11, 12, 13, 14, 15, 16];
const SPECS = [
  { comps: [0], ratios: [1] },
  { comps: [0, 1], ratios: [1, 1] },
  { comps: [0, 1], ratios: [1, 3] },
];
const WHITE = { slot: 2, name: 'White', hex: '#FFFFFF', td: 5 };

type Point = { label: string; hex: string; td: number };

/** entries (linear RGB of the three recipes) of the set [test filament, white] at one seed */
function run(p: Point, seed: number): number[][] {
  const set: FilamentSet = {
    id: 's4b',
    name: 's4b',
    filaments: [{ slot: 1, name: 'T', hex: p.hex, td: p.td }, WHITE],
  };
  const model = modelFromSet(set, {
    kernel: 'engine',
    seed,
    photons: PHOTONS,
  });
  return bakeSnapshotRecipes(bakeSnapshot(model), SPECS, {
    photons: PHOTONS,
    angles: [90],
    seed,
    engine90: { photons: PHOTONS },
  }).map((r) => r.lin![0]);
}

const meanEntries = (runs: number[][][]) =>
  SPECS.map((_, e) =>
    [0, 1, 2].map((c) => runs.reduce((s, r) => s + r[e][c], 0) / runs.length),
  );
const lab = (x: number[]) => linToLab(x as [number, number, number]);
const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)];
};

interface Pt {
  p: Point;
  mu: number;
  mean: number[][];
  nullMean?: number[][];
}
/** `nullEvery`: the unpaired null (seeds 9 to 16) is simulated at every n-th point only (cost) */
function sweep(points: Point[], nullEvery: number): Pt[] {
  return points.map((p, i) => ({
    p,
    mu: muPrior(p.hex, p.td),
    mean: meanEntries(SEEDS.map((s) => run(p, s))),
    nullMean:
      i % nullEvery === 0
        ? meanEntries(NULL_SEEDS.map((s) => run(p, s)))
        : undefined,
  }));
}
/** jump of every adjacent pair (max over entries) and the unpaired null noise (max over entries) at the null points */
function summarise(pts: Pt[]) {
  const jumps = pts.slice(1).map((b, i) => {
    const a = pts[i];
    return Math.max(
      ...SPECS.map((_, e) => deltaE00(lab(a.mean[e]), lab(b.mean[e]))),
    );
  });
  const nulls = pts
    .filter((a) => a.nullMean)
    .map((a) =>
      Math.max(
        ...SPECS.map((_, e) => deltaE00(lab(a.mean[e]), lab(a.nullMean![e]))),
      ),
    );
  return {
    maxJump: Math.max(...jumps),
    jumps,
    nullP95: quantile(nulls, 0.95),
    nullMax: Math.max(...nulls),
    nulls,
  };
}

/** consecutive 8-bit grey levels with L* from 19 to 31 */
function greyPoints(td: number): Point[] {
  const out: Point[] = [];
  for (let v = 0; v < 256; v++) {
    const hex = '#' + v.toString(16).padStart(2, '0').repeat(3);
    const L = hexToLab(hex)[0];
    if (L >= 19 && L <= 31) out.push({ label: hex, hex, td });
  }
  return out;
}
const VARIANT = process.env.VARIANT ?? 'td0.3';

it(`s4b sweep ${VARIANT}`, () => {
  mkdirSync(OUT, { recursive: true });
  const td = Number(VARIANT.slice(2));
  const pts = sweep(greyPoints(td), 2);
  const s = summarise(pts);
  const Ls = pts.map((a) => hexToLab(a.p.hex)[0]);
  // pair classes: wholly outside the interval (mu unchanged, only the grey spacing acts), the one straddling 25
  const cls = Ls.slice(1).map((b, i) => {
    const a = Ls[i];
    return b <= 20 || a >= 30 ? 'out' : a < 25 && b >= 25 ? 'straddle' : 'in';
  });
  const maxOf = (c: string) =>
    Math.max(...s.jumps.filter((_, i) => cls[i] === c), 0);
  const straddle = maxOf('straddle');
  const outside = maxOf('out');
  const lines = [
    `TD ${td}: ${pts.length} greys, L* ${Ls[0].toFixed(2)}..${Ls[Ls.length - 1].toFixed(2)}`,
    `L* ${Ls.map((x) => x.toFixed(1)).join(',')}`,
    `mu ${pts.map((a) => a.mu.toFixed(3)).join(',')}`,
    `jumps ${s.jumps.map((j) => j.toFixed(3)).join(',')}`,
    `classes ${cls.join(',')}`,
    `max jump: inside ${maxOf('in').toFixed(3)}, straddling 25 ${straddle.toFixed(3)}, outside (control) ${outside.toFixed(3)} dE00; null p95 ${s.nullP95.toFixed(3)} max ${s.nullMax.toFixed(3)}; pass ${straddle <= outside}`,
  ];
  // 8-seed mean L* of each entry along the filament L*: direction and worst violation against the null in L*
  const nullL = Math.max(
    ...pts
      .filter((a) => a.nullMean)
      .flatMap((a) =>
        SPECS.map((_, e) =>
          Math.abs(lab(a.mean[e])[0] - lab(a.nullMean![e])[0]),
        ),
      ),
  );
  const viol = SPECS.map((_, e) => {
    const L = pts.map((a) => lab(a.mean[e])[0]);
    const dir = Math.sign(L[L.length - 1] - L[0]) || 1;
    let worst = 0;
    for (let i = 1; i < L.length; i++)
      worst = Math.max(worst, -dir * (L[i] - L[i - 1]));
    return worst;
  });
  lines.push(
    `entry L* monotone violation ${viol.map((v) => v.toFixed(3)).join('/')} vs null L* ${nullL.toFixed(3)}`,
  );
  writeFileSync(
    join(OUT, `s4b_${VARIANT}.json`),
    JSON.stringify({ s, mus: pts.map((a) => a.mu), Ls, cls }),
  );
  writeFileSync(join(OUT, `s4b_${VARIANT}.txt`), lines.join('\n') + '\n');
  process.stdout.write(lines.join('\n') + '\n');
}, 3_600_000);
