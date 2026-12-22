// Confirmation of the card detector on layouts whose strips are not half-turn symmetric, pre-registered in
// project/research/odd-column-detection-2026-12.md: synthetic scenes only. One variant per layout (LAY=2x3);
// N scenes (default 200) with seeds 83,000,000 + rows * 100,000 + cols * 10,000 + i.
import { appendFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import {
  arrangeGrid,
  CARD_MIXES,
  planCardGrid,
} from '../src/lib/calibration/card';
import {
  detectCard,
  quadHomography,
  type Quad,
} from '../src/lib/calibration/cardDetect';
import { fromDetector } from '../src/lib/calibration/cardDetectJob';
import { cardQuality, measureCard } from '../src/lib/calibration/cardMeasure';
import { invert } from '../src/lib/calibration/guards';
import { pct } from '../src/lib/calibration/print';
import {
  renderScene,
  SCENE_CELLS,
  type SceneOpts,
} from '../tests/helpers/cardScene';

const OUT = process.env.SIM_OUT ?? '.';
const LAY = process.env.LAY ?? '2x3';
const N = Number(process.env.N ?? 200);
const [rows, cols] = LAY.split('x').map(Number);
/** worst corner error a correct detection may have, card mm */
const CORRECT_MM = 0.9;

function rng(s: number) {
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scene(seed: number, i: number): SceneOpts {
  const r = rng(seed);
  const U = (a: number, b: number) => a + (b - a) * r();
  const roll = [0, 90, 180, 270][i % 4] + (i % 8 < 4 ? 0 : U(-15, 15));
  const background = (['paper', 'table', 'busy', 'dark'] as const)[
    Math.floor(r() * 4)
  ];
  const o: SceneOpts = {
    seed,
    roll,
    yaw: U(-20, 20),
    pitch: U(-15, 15),
    background,
    light: U(0.1, 0.35),
    lightDir: U(0, 360),
    blur: U(0.5, 1.8),
    noise: U(0, 3),
    size: i % 2 ? U(0.4, 0.6) : U(0.45, 0.75),
    cardShade: { k: U(-0.2, 0.2) },
    cells: SCENE_CELLS[r() < 0.5 ? 'fogra' : 'nominal'],
  };
  if (r() < 0.5) o.jpegQuality = Math.round(U(70, 95));
  if (r() < 0.25)
    Object.assign(o, {
      topFace: { depth: U(1, 3), k: U(0.4, 2) },
      shellGlow: { depth: 1, k: 0.2 },
      footShade: { depth: 1, k: 0.35 },
    });
  // short cards: keep the height in the frame
  if (cols < 4) o.size! *= 0.35 + 0.16 * cols;
  return o;
}

/** One-sided 95 % Clopper-Pearson upper bound of a binomial share: P(X <= k | n, p) = 0.05. */
function upper95(k: number, n: number): number {
  if (k >= n) return 1;
  let lo = 0,
    hi = 1;
  for (let it = 0; it < 60; it++) {
    const p = (lo + hi) / 2;
    let term = (1 - p) ** n,
      cdf = term;
    for (let x = 1; x <= k; x++) {
      term *= ((n - x + 1) / x) * (p / (1 - p));
      cdf += term;
    }
    if (cdf > 0.05) lo = p;
    else hi = p;
  }
  return hi;
}

it(`odd columns ${LAY}`, () => {
  const count = { ok: 0, refused: 0, wrong: 0 };
  let blockedCorrect = 0;
  for (let i = 0; i < N; i++) {
    const seed = 83_000_000 + rows * 100_000 + cols * 10_000 + i;
    const full = rows * cols;
    const n = (i >> 3) % 2 && rows > 1 ? full - 1 : full;
    const items = [...CARD_MIXES, ...CARD_MIXES]
      .slice(0, n)
      .map((m) => pct(...m));
    const plan = planCardGrid(
      [1, 2, 3, 4, 5],
      arrangeGrid(items, rows, cols),
      cols,
      { design: 'x' },
    );
    const o = scene(seed, i);
    const sc = renderScene(plan, o);
    const d = detectCard(sc.image, plan);
    const rec: Record<string, unknown> = {
      LAY,
      i,
      seed,
      n,
      roll: o.roll,
      bg: o.background,
      reasons: d.reasons,
    };
    let verdict: keyof typeof count = 'refused';
    if (d.corners) {
      const H = quadHomography(plan.width, plan.height, sc.corners as Quad)!;
      const Hi = invert([H.slice(0, 3), H.slice(3, 6), [H[6], H[7], 1]])!;
      const truth = [
        [0, 0],
        [plan.width, 0],
        [plan.width, plan.height],
        [0, plan.height],
      ];
      const err = Math.max(
        ...d.corners.map((p, k) => {
          const w = Hi[2][0] * p.x + Hi[2][1] * p.y + Hi[2][2];
          return Math.hypot(
            (Hi[0][0] * p.x + Hi[0][1] * p.y + Hi[0][2]) / w - truth[k][0],
            (Hi[1][0] * p.x + Hi[1][1] * p.y + Hi[1][2]) / w - truth[k][1],
          );
        }),
      );
      rec.errMm = err;
      verdict = err <= CORRECT_MM ? 'ok' : 'wrong';
      try {
        const m = measureCard(
          {
            image: sc.image,
            corners: d.corners.map(fromDetector) as Quad,
            cornerCov: d.cov,
          },
          plan,
        );
        rec.block = cardQuality(m, plan)
          .filter((q) => q.severity === 'block')
          .map((q) => q.code);
      } catch (e) {
        rec.block = [(e as Error).message];
      }
      if (verdict === 'ok' && (rec.block as string[]).length) blockedCorrect++;
    }
    count[verdict]++;
    appendFileSync(
      `${OUT}/odd_${LAY}.jsonl`,
      `${JSON.stringify({ ...rec, verdict })}\n`,
    );
  }
  const summary = {
    LAY,
    n: N,
    ...count,
    wrongUpper95: upper95(count.wrong, N),
    blockedCorrect,
  };
  writeFileSync(`${OUT}/summary_${LAY}.json`, JSON.stringify(summary));
  console.log(`SUMMARY ${JSON.stringify(summary)}`);
});
