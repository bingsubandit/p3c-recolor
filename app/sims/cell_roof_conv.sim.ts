// Roof convergence table (cell vs its own fine reference, no MC). ROOFS = classes. Output lines "CONV ...".
import { it } from 'vitest';
import { cellSolve, type CellOptions } from '../src/lib/lightmodel/v2/cell2d';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { setupClasses } from '../tests/helpers/geometryClasses';
import { anchorWhite, drawTruth, priorModel } from '../tests/helpers/simObsV3';

const B: CellOptions = { n: 6, nPhi: 6, coneNs: 3, conePh: 6 };
const FINE: CellOptions = {
  n: 16,
  nPhi: 16,
  coneNs: 6,
  conePh: 12,
  tau0: 0.05,
  tauZ: 0.05,
  hx: 0.05,
  hz: 0.02,
  tol: 1e-9,
};
const variants: [string, CellOptions][] = [
  ['base 6/6/3x6', B],
  ['default', {}],
  ['n 4', { ...B, n: 4 }],
  ['n 8', { ...B, n: 8 }],
  ['nPhi 4', { ...B, nPhi: 4 }],
  ['nPhi 8', { ...B, nPhi: 8 }],
  ['cone 2x4', { ...B, coneNs: 2, conePh: 4 }],
  ['cone 4x8', { ...B, coneNs: 4, conePh: 8 }],
  ['tau0 0.2', { ...B, tau0: 0.2 }],
  ['tauZ 0.2', { ...B, tauZ: 0.2 }],
  ['tauZ 0.05', { ...B, tauZ: 0.05 }],
  ['hx 0.2', { ...B, hx: 0.2 }],
  ['rho 1.6', { ...B, rho: 1.6 }],
  ['tol 1e-4', { ...B, tol: 1e-4 }],
  ['tol 1e-3', { ...B, tol: 1e-3 }],
];
it('roof conv', { timeout: 21_600_000 }, () => {
  const classes = (
    process.env.ROOFS ?? 'F:roofF:0,F:roofF:1,T:roofT:0,T:roofT:1'
  ).split(',');
  const { picks } = setupClasses();
  const m = anchorWhite(drawTruth(priorModel(), 81), 4, 6000);
  m.deposit = 0.02;
  const extra: [string, CellOptions][] = process.env.EXTRA
    ? JSON.parse(process.env.EXTRA)
    : [];
  const only = !!process.env.ONLYEXTRA;
  for (const cls of classes) {
    const row = picks.find((p) => p.id === cls)!;
    for (let ch = 0; ch < 3; ch++) {
      const inp = buildKernelInput(m, row.recipe, row.geometry, ch, 1, 0).input;
      const ref = cellSolve(inp, FINE).value;
      console.log('CONV', cls, 'ch', ch, 'fine', ref.toFixed(6));
      for (const [name, o] of only ? extra : [...variants, ...extra]) {
        const r = cellSolve(inp, o);
        console.log(
          'CONV',
          cls,
          'ch',
          ch,
          name.padEnd(14),
          r.value.toFixed(6),
          'vs fine',
          ((100 * (r.value - ref)) / ref).toFixed(3) + '%',
          (r.msSetup + r.msFwd).toFixed(0),
          'ms it',
          r.iters,
          'mesh',
          r.nx + 'x' + r.nz,
          'ord',
          r.nOrd,
        );
      }
    }
  }
});
