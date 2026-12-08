// Richardson-style (Aitken) error estimate of roof cell settings: three refinement levels in mesh, polar, azimuth
// and cone together. Output "RICH" lines; error of each level against the extrapolated value.
import { it } from 'vitest';
import { cellSolve, type CellOptions } from '../src/lib/lightmodel/v2/cell2d';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { setupClasses } from '../tests/helpers/geometryClasses';
import { anchorWhite, drawTruth, priorModel } from '../tests/helpers/simObsV3';

const LV: CellOptions[] = [
  {
    n: 6,
    nPhi: 10,
    coneNs: 4,
    conePh: 8,
    tau0: 0.1,
    hx: 0.1,
    rho: 1.3,
    hz: 0.03,
    tol: 1e-8,
  },
  {
    n: 8,
    nPhi: 14,
    coneNs: 5,
    conePh: 11,
    tau0: 0.07,
    hx: 0.07,
    rho: 1.2,
    hz: 0.02,
    tol: 1e-8,
  },
  {
    n: 11,
    nPhi: 20,
    coneNs: 7,
    conePh: 15,
    tau0: 0.05,
    hx: 0.05,
    rho: 1.13,
    hz: 0.014,
    tol: 1e-8,
  },
];
it('rich', { timeout: 21_600_000 }, () => {
  const classes = (
    process.env.ROOFS ?? 'F:roofF:0,F:roofF:1,T:roofT:0,T:roofT:1'
  ).split(',');
  const nd = Number(process.env.DRAWS ?? 2);
  const { picks } = setupClasses();
  const prior = priorModel();
  for (const cls of classes) {
    const row = picks.find((p) => p.id === cls)!;
    for (let d = 0; d < nd; d++) {
      const m = anchorWhite(drawTruth(prior, 81 + d), 4, 6000);
      m.deposit = 0.02;
      for (let ch = 0; ch < 3; ch++) {
        const inp = buildKernelInput(m, row.recipe, row.geometry, ch, 1, 0)
          .input;
        const v = LV.map((o) => cellSolve(inp, o).value);
        const d1 = v[1] - v[0];
        const d2 = v[2] - v[1];
        const mono = d1 * d2 > 0 && Math.abs(d2) < Math.abs(d1);
        const vinf = mono ? v[2] - (d2 * d2) / (d2 - d1) : NaN;
        const pct = (x: number) => ((100 * (x - vinf)) / vinf).toFixed(3);
        console.log(
          'RICH',
          cls,
          81 + d,
          ch,
          'L0',
          v[0].toFixed(6),
          'L1',
          v[1].toFixed(6),
          'L2',
          v[2].toFixed(6),
          'mono',
          mono,
          'extrap',
          vinf.toFixed(6),
          'errL0',
          pct(v[0]) + '%',
          'errL1',
          pct(v[1]) + '%',
          'errL2',
          pct(v[2]) + '%',
        );
      }
    }
  }
});
