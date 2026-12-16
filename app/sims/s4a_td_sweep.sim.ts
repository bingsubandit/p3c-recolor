// S4a: paired-seed sweep of the continuous TD transition of muPrior. Pre-declaration:
// project/research/s4a-td-continuity-prereg-2026-12-16.md. Synthetic only. Writes SIM_OUT/s4a_sweep.json and prints the
// summary. One variant per process (env VARIANT), so the variants run in parallel on the 4 cores.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { hexToLab, labToHex, linToLab, deltaE00 } from '../src/lib/color';
import { modelFromSet, muPrior, type FilamentSet } from '../src/lib/filaments';
import {
  bakeSnapshot,
  bakeSnapshotRecipes,
} from '../src/lib/lightmodel/bakeCore';

const OUT = process.env.SIM_OUT ?? '/tmp/s4a';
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
    id: 's4a',
    name: 's4a',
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

const HEXES: Record<string, string> = { mid: '#9FC8F0', dark: '#0D110E' };
const VARIANT = process.env.VARIANT ?? 'mid_fine';

it(`s4a sweep ${VARIANT}`, () => {
  mkdirSync(OUT, { recursive: true });
  const lines: string[] = [];
  const log = (s: string) => lines.push(s);
  let result: unknown;
  const [kind, arg] = VARIANT.split('_');
  if (kind === 'mid' || kind === 'dark') {
    const hex = HEXES[kind];
    const name = kind;
    if (arg === 'fine') {
      // 9.9..10.1 in steps of 0.01; null at every 4th point
      const fine = sweep(
        Array.from({ length: 21 }, (_, i) => ({
          label: `td${(9.9 + 0.01 * i).toFixed(2)}`,
          hex,
          td: 9.9 + 0.01 * i,
        })),
        4,
      );
      const fs = summarise(fine);
      log(
        `${name} fine 9.9-10.1: max adjacent jump ${fs.maxJump.toFixed(3)} dE00; null noise p95 ${fs.nullP95.toFixed(3)} max ${fs.nullMax.toFixed(3)}; pass ${fs.maxJump <= fs.nullP95}`,
      );
      result = { fs, mu: fine.map((a) => [a.p.td, a.mu]) };
    } else {
      // 13 points equally spaced in ln TD over 7.5..13 (every second point of the declared 25 is dropped, cost);
      // null at every 3rd point
      const n = 13;
      const coarse = sweep(
        Array.from({ length: n }, (_, i) => {
          const td = Math.exp(
            Math.log(7.5) + (i * Math.log(13 / 7.5)) / (n - 1),
          );
          return { label: `td${td.toFixed(2)}`, hex, td };
        }),
        3,
      );
      const cs = summarise(coarse);
      const nullL = Math.max(
        ...coarse
          .filter((a) => a.nullMean)
          .flatMap((a) =>
            SPECS.map((_, e) =>
              Math.abs(lab(a.mean[e])[0] - lab(a.nullMean![e])[0]),
            ),
          ),
      );
      const viol = SPECS.map((_, e) => {
        const L = coarse.map((a) => lab(a.mean[e])[0]);
        const dir = Math.sign(L[L.length - 1] - L[0]) || 1;
        let worst = 0;
        for (let i = 1; i < L.length; i++)
          worst = Math.max(worst, -dir * (L[i] - L[i - 1]));
        return worst;
      });
      log(
        `${name} coarse 7.5-13 (13 pts): max adjacent jump ${cs.maxJump.toFixed(3)} dE00 (null p95 ${cs.nullP95.toFixed(3)}, max ${cs.nullMax.toFixed(3)}); L* monotone violation per entry ${viol.map((v) => v.toFixed(3)).join('/')} vs null L* ${nullL.toFixed(3)}; pass ${Math.max(...viol) <= nullL}`,
      );
      log(
        `${name} mu at 7.5, 8, 10, 12.5, 13: ${[7.5, 8, 10, 12.5, 13].map((t) => muPrior(hex, t).toFixed(4)).join(' ')}`,
      );
      result = {
        cs,
        nullL,
        viol,
        mu: coarse.map((a) => [a.p.td, a.mu]),
      };
    }
  } else {
    // dark-L boundary: grey filaments around L* 25 at TD arg
    const td = Number(arg);
    const pts = sweep(
      [24, 24.5, 25.5, 26].map((L) => ({
        label: `L${L}`,
        hex: labToHex([L, 0, 0]),
        td,
      })),
      1,
    );
    const s = summarise(pts);
    log(
      `L sweep TD ${td}: L* ${pts.map((a) => hexToLab(a.p.hex)[0].toFixed(2)).join(',')}; mu ${pts.map((a) => a.mu.toFixed(4)).join(',')}; adjacent jumps ${s.jumps.map((j) => j.toFixed(3)).join(',')} dE00 (the 24.5 to 25.5 step crosses the boundary; the greys also differ in colour); null ${s.nulls.map((j) => j.toFixed(3)).join(',')}`,
    );
    result = { s, mus: pts.map((a) => a.mu) };
  }
  writeFileSync(join(OUT, `s4a_${VARIANT}.json`), JSON.stringify(result));
  writeFileSync(join(OUT, `s4a_${VARIANT}.txt`), lines.join('\n') + '\n');
  process.stdout.write(lines.join('\n') + '\n');
}, 3_600_000);
