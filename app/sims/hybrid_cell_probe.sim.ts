// Diagnostic of the cell route (E3 step 1-2): per geometry class of the synthetic plate v3, the route, the time per
// row-channel of the cell solver (value and adjoint, single thread) and, with MC_PHOTONS > 0, the cell's and the
// route's agreement with the WASM kernel at MC_PHOTONS photons (4 seeds). Env: TRUTH (default 91), MC_PHOTONS (0),
// MAX_PER_CLASS (0 = all rows), OUT_JSON. Draws other than 71..78 only (honest evaluation).
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import {
  adPredictGrad,
  CELL_FAST,
  cellPredictGrad,
  routeOf,
} from '../src/lib/lightmodel/v2/hybrid';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

const TRUTH = Number(process.env.TRUTH ?? 91);
const MC = Number(process.env.MC_PHOTONS ?? 0);
const MAXC = Number(process.env.MAX_PER_CLASS ?? 0);

const classOf = (g: {
  mode: string;
  theta: number;
  backing: unknown;
  window?: unknown;
}): string => {
  const b = g.backing as { kind?: string; zSplit?: number; then?: unknown };
  const kinds: string[] = [];
  let x: { kind?: string; then?: unknown } | undefined = b;
  if (b && 'zSplit' in b) kinds.push('zcore');
  else
    while (x && kinds.length < 6) {
      kinds.push(x.kind ?? '?');
      x = x.then as typeof x;
    }
  return `${g.mode}:${g.theta}:${kinds.join('>')}${g.window ? ':win' : ''}`;
};

it(`cell probe truth ${TRUTH}`, () => {
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, TRUTH));
  const sim = simulateObs({ truth, photons: 4000, noise: 0.004 });
  const seen = new Set<string>();
  const rows = sim.obs.filter((o) => {
    const k = JSON.stringify([o.recipe, o.geometry]);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const by = new Map<string, typeof rows>();
  for (const o of rows) {
    const c = `${routeOf(truth, o.recipe, o.geometry, {}, { cell: true })} ${classOf(o.geometry)}`;
    by.set(c, [...(by.get(c) ?? []), o]);
  }
  const out: Record<string, unknown>[] = [];
  let totalMs = 0;
  for (const [c, os] of [...by].sort()) {
    const sel = MAXC ? os.slice(0, MAXC) : os;
    let ms = 0;
    let worst = 0;
    let worstZ = 0;
    for (const o of sel) {
      const t0 = performance.now();
      if (c.startsWith('cell') || c.startsWith('ad ')) {
        const cv = c.startsWith('cell')
          ? cellPredictGrad(truth, o.recipe, o.geometry, {
              grad: true,
              ...(process.env.FAST === '1' ? { cell: CELL_FAST } : {}),
            })
          : adPredictGrad(truth, o.recipe, o.geometry, { grad: false });
        ms += performance.now() - t0;
        if (MC > 0) {
          const mcs = [1, 2, 3, 4].map(
            (s) =>
              predictObs(truth, o.recipe, o.geometry, { photons: MC, seed: s })
                .value,
          );
          for (let ch = 0; ch < 3; ch++) {
            const mean = mcs.reduce((a, v) => a + v[ch], 0) / mcs.length;
            const sd = Math.sqrt(
              mcs.reduce((a, v) => a + (v[ch] - mean) ** 2, 0) / 3 / mcs.length,
            );
            worst = Math.max(worst, Math.abs(cv.value[ch] / mean - 1));
            worstZ = Math.max(worstZ, Math.abs(cv.value[ch] - mean) / sd);
          }
        }
      }
    }
    const perRow =
      c.startsWith('cell') || c.startsWith('ad ') ? ms / sel.length : 0;
    totalMs += perRow * os.length;
    const line = `${c}: ${os.length} rows${perRow > 0 || c.startsWith('ad ') ? `, ${(perRow / 3).toFixed(0)} ms per row-channel (value+adjoint), worst |cell/MC-1| ${(100 * worst).toFixed(2)} %, worst z ${worstZ.toFixed(1)} (MC sd of the mean of 4 seeds)` : ''}`;
    console.log(line);
    out.push({ class: c, rows: os.length, msPerRow: perRow, worst, worstZ });
  }
  console.log(
    `cell rows total single-thread ${(totalMs / 1000).toFixed(0)} s; unique rows ${rows.length}`,
  );
  if (process.env.OUT_JSON)
    writeFileSync(process.env.OUT_JSON, JSON.stringify(out, null, 1));
}, 3_600_000);
