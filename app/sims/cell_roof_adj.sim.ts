// Roof adjoint against central finite differences of the cell solver itself (no MC). Gate: gradient norm error <= 1%.
// ROOFS = comma list of classes (default the four roof classes); DRAWS = number of draws from 81 (default 8);
// OPTS = JSON CellOptions (default coarse). Output lines "ADJ ...".
import { it } from 'vitest';
import { cellSolve, type CellOptions } from '../src/lib/lightmodel/v2/cell2d';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { setupClasses } from '../tests/helpers/geometryClasses';
import { anchorWhite, drawTruth, priorModel } from '../tests/helpers/simObsV3';
import type { KernelInput } from '../src/lib/lightmodel/v2/types';

const expit = (x: number) => 1 / (1 + Math.exp(-x));
const logit = (p: number) => Math.log(p / (1 - p));
const norm = (v: number[]) => Math.sqrt(v.reduce((a, b) => a + b * b, 0));

it('roof adjoint vs FD', { timeout: 21_600_000 }, () => {
  const classes = (
    process.env.ROOFS ?? 'F:roofF:0,F:roofF:1,T:roofT:0,T:roofT:1'
  ).split(',');
  const nd = Number(process.env.DRAWS ?? 8);
  const opts: CellOptions = JSON.parse(
    process.env.OPTS ?? '{"n":6,"nPhi":6,"coneNs":3,"conePh":6}',
  );
  const { picks } = setupClasses();
  const prior = priorModel();
  for (const cls of classes) {
    const row = picks.find((p) => p.id === cls)!;
    let worst = 0;
    for (let d = 0; d < nd; d++) {
      const m = anchorWhite(drawTruth(prior, 81 + d), 4, 6000);
      m.deposit = 0.02;
      for (let ch = 0; ch < 3; ch++) {
        const inp = buildKernelInput(m, row.recipe, row.geometry, ch, 1, 0)
          .input;
        const r = cellSolve(inp, { ...opts, grad: true });
        const dm = r.dMut as Float64Array;
        const da = r.dAlb as Float64Array;
        const used: number[] = [];
        for (let k = 0; k < dm.length; k++)
          if (dm[k] !== 0 || da[k] !== 0) used.push(k);
        const ga: number[] = [];
        const gf: number[] = [];
        const f = (x: KernelInput) =>
          cellSolve(x, { ...opts, tol: 1e-10, meshMut: inp.materials.mut })
            .value;
        const mat = (
          k: number,
          kind: 'mut' | 'alb',
          s: number,
          h: number,
        ): KernelInput => {
          const mut = Float64Array.from(inp.materials.mut);
          const alb = Float64Array.from(inp.materials.alb);
          if (kind === 'mut') mut[k] *= 1 + s * h;
          else alb[k] = expit(logit(alb[k]) + s * h);
          return { ...inp, materials: { ...inp.materials, mut, alb } };
        };
        for (const k of used) {
          ga.push(dm[k] * inp.materials.mut[k]);
          gf.push(
            (f(mat(k, 'mut', 1, 1e-3)) - f(mat(k, 'mut', -1, 1e-3))) /
              (Math.log(1.001) - Math.log(0.999)),
          );
          const a = inp.materials.alb[k];
          ga.push(da[k] * a * (1 - a));
          gf.push(
            (f(mat(k, 'alb', 1, 0.01)) - f(mat(k, 'alb', -1, 0.01))) / 0.02,
          );
        }
        const rp = expit(logit(inp.ri) + 0.01);
        const rm = expit(logit(inp.ri) - 0.01);
        ga.push((r.dRi as number) * inp.ri * (1 - inp.ri));
        gf.push((f({ ...inp, ri: rp }) - f({ ...inp, ri: rm })) / 0.02);
        const err =
          norm(ga.map((x, i) => x - gf[i])) / Math.max(norm(gf), 1e-30);
        worst = Math.max(worst, err);
        if (process.env.VEC)
          console.log(
            'VEC',
            JSON.stringify(used),
            ga.map((x) => +x.toPrecision(5)).join(' '),
            '|',
            gf.map((x) => +x.toPrecision(5)).join(' '),
          );
        console.log(
          'ADJ',
          cls,
          81 + d,
          ch,
          'value',
          r.value.toFixed(6),
          'gradErr',
          (100 * err).toFixed(3) + '%',
          'fwd',
          r.msFwd.toFixed(0),
          'adj',
          r.msAdj.toFixed(0),
          err <= 0.01 ? 'ok' : 'MISS',
        );
      }
    }
    console.log(
      'ADJSUM',
      cls,
      'worst',
      (100 * worst).toFixed(3) + '%',
      worst <= 0.01 ? 'PASS' : 'FAIL',
    );
  }
});
