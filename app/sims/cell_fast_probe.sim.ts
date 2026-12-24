// Speed of cheaper cell settings against the default on the plate rows of one prior draw (E3 step 2): relative value
// difference (worst and median over row-channels) and time. Draws 91.. only. Env: TRUTH (91), STEP (every STEP-th cell row, 2).
import { it } from 'vitest';
import { cellSolve, type CellOptions } from '../src/lib/lightmodel/v2/cell2d';
import { cellSupports } from '../src/lib/lightmodel/v2/hybrid';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

const SETS: Record<string, CellOptions> = {
  default: {},
  'n6 p6 c3x6': { n: 6, nPhi: 6, coneNs: 3, conePh: 6 },
  'n6 p10 c4x8': { n: 6, nPhi: 10, coneNs: 4, conePh: 8 },
  'tauZ.15 tau0.2 hx.2': { tauZ: 0.15, tau0: 0.2, hx: 0.2 },
  'n8 p8 c3x6 tauZ.15 tau0.2 hx.2': {
    n: 8,
    nPhi: 8,
    coneNs: 3,
    conePh: 6,
    tauZ: 0.15,
    tau0: 0.2,
    hx: 0.2,
  },
  'n6 p10 c4x8 tauZ.15 tau0.2 hx.2': {
    n: 6,
    nPhi: 10,
    coneNs: 4,
    conePh: 8,
    tauZ: 0.15,
    tau0: 0.2,
    hx: 0.2,
  },
  'n6 p6 c3x6 tauZ.15 tau0.2 hx.2 tol1e-4': {
    n: 6,
    nPhi: 6,
    coneNs: 3,
    conePh: 6,
    tauZ: 0.15,
    tau0: 0.2,
    hx: 0.2,
    tol: 1e-4,
  },
};

it('cell fast settings', () => {
  const truth = anchorWhite(
    drawTruth(priorModel(), Number(process.env.TRUTH ?? 91)),
  );
  const sim = simulateObs({ truth, photons: 2000, noise: 0.004 });
  const seen = new Set<string>();
  const step = Number(process.env.STEP ?? 2);
  const rows = sim.obs
    .filter((o) => {
      const k = JSON.stringify([o.recipe, o.geometry]);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((o) => ({
      o,
      inps: [0, 1, 2].map(
        (ch) => buildKernelInput(truth, o.recipe, o.geometry, ch, 1, 0).input,
      ),
    }))
    .filter((r) => cellSupports(r.inps[0], false))
    .filter((_, i) => i % step === 0);
  const ref = rows.map((r) => r.inps.map((i) => cellSolve(i, {}).value));
  const lines: string[] = [];
  for (const [name, opts] of Object.entries(SETS)) {
    const t0 = performance.now();
    const diffs: number[] = [];
    rows.forEach((r, k) =>
      r.inps.forEach((inp, ch) =>
        diffs.push(Math.abs(cellSolve(inp, opts).value / ref[k][ch] - 1) * 100),
      ),
    );
    const ms = (performance.now() - t0) / diffs.length;
    diffs.sort((a, b) => a - b);
    lines.push(
      `${name}: ${ms.toFixed(0)} ms per row-channel, vs default worst ${diffs[diffs.length - 1].toFixed(3)} % median ${diffs[diffs.length >> 1].toFixed(3)} % (${diffs.length} row-channels)`,
    );
  }
  console.log(lines.join('\n'));
}, 3_600_000);
