// D on worker threads (the test's jobs run it so) gives the bytes of D on one thread.
import { describe, expect, it } from 'vitest';
import { rowPool } from '../../sims/lib/fitdetPool';
import { fitAllDet } from '../../src/lib/lightmodel/detfit/detFit';
import { solveRowsHere } from '../../src/lib/lightmodel/detfit/rows';
import type { CellOptions } from '../../src/lib/lightmodel/v2/cell2d';
import { FREE, syntheticCard } from '../helpers/detFitSets';

const MESH: CellOptions = {
  n: 4,
  nPhi: 2,
  coneNs: 2,
  conePh: 3,
  tauZ: 0.4,
  hz: 0.1,
  tau0: 0.4,
  rho: 1.8,
  hx: 0.4,
  tol: 1e-6,
};

describe('deterministic card fit on worker threads', () => {
  it('gives the same bytes as on one thread', async () => {
    const { model, cells } = syntheticCard('dark');
    const observations = cells.map((cell, i) => ({
      ...cell,
      angle: 90,
      measuredLin: [0.05 + 0.002 * i, 0.06, 0.04] as [number, number, number],
    }));
    const pool = rowPool(2);
    const run = (solveRows: typeof solveRowsHere) =>
      fitAllDet(model, observations, {
        meshes: [MESH, MESH],
        free: FREE,
        maxSteps: 3,
        solveRows,
      });
    try {
      const here = await run(solveRowsHere);
      expect(JSON.stringify(await run(pool.solve))).toBe(JSON.stringify(here));
    } finally {
      await pool.close();
    }
  }, 60_000);
});
