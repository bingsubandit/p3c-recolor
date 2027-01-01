// Gate 0 of the deterministic card fit (plan 3A.3 fit repair, draft registration): does the cell solver of the fine
// stage agree with the Monte Carlo kernel? Every mixed card cell of one set at 4 fresh parameter draws and one draw
// each at mu_t x 0.3 and x 3:
//   |solver - kernel at 3 million photons| <= max(3 standard errors, 0.5 %) per channel.
// If the 6 x 24 camera cone fails, 8 x 48 is run once. Not to be dispatched before the registration is committed.
//
// Environment: SET (brown | cmy | translucent | dark | matte), CONE (6x24 | 8x48), SIM_OUT. For rehearsals only:
// ONLY_DRAW and ONLY_CELL (indices), PHOTONS.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { DET_FINE } from '../src/lib/lightmodel/detfit/detFit';
import { engineModel, engineObs } from '../src/lib/lightmodel/engine';
import { cellSolve } from '../src/lib/lightmodel/v2/cell2d';
import { runKernel } from '../src/lib/lightmodel/v2/kernel';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import {
  drawOptics,
  syntheticCard,
  type CardCell,
} from '../tests/helpers/detFitSets';
import { commitId } from './lib/fitdet';
import type { Model } from '../src/lib/lightmodel/model';

// not 201 to 206: rehearsals computed cells of those draws before the registration
const DRAWS = [
  { seed: 211, scale: 1 },
  { seed: 212, scale: 1 },
  { seed: 213, scale: 1 },
  { seed: 214, scale: 1 },
  { seed: 215, scale: 0.3 },
  { seed: 216, scale: 3 },
];
const PHOTONS = 3_000_000;
const KERNEL_SEED = 20270101;
const SIGMAS = 3;
const RELATIVE_LIMIT = 0.005;

const only = (name: string, i: number) =>
  process.env[name] === undefined || Number(process.env[name]) === i;

function compare(
  model: Model,
  cell: CardCell,
  cone: number[],
  photons: number,
  seed: number,
) {
  const engine = engineModel(model);
  const { recipe, geom } = engineObs(engine, cell.slots, cell.ratios);
  return [0, 1, 2].map((c) => {
    const { input } = buildKernelInput(engine, recipe, geom, c, photons, seed);
    const solver = cellSolve(input, {
      ...DET_FINE,
      coneNs: cone[0],
      conePh: cone[1],
    }).value;
    const kernel = runKernel(input);
    const se = Math.sqrt(kernel.variance ?? 0);
    const difference = solver - kernel.value;
    return {
      solver,
      kernel: kernel.value,
      difference: difference / kernel.value,
      se: se / kernel.value,
      pass:
        Math.abs(difference) <=
        Math.max(SIGMAS * se, RELATIVE_LIMIT * kernel.value),
    };
  });
}

it('gate 0: the cell solver against the kernel', () => {
  const set = process.env.SET ?? 'brown';
  const coneName = process.env.CONE ?? '6x24';
  const cone = coneName.split('x').map(Number);
  const photons = Number(process.env.PHOTONS ?? PHOTONS);
  const out = process.env.SIM_OUT ?? '.';
  mkdirSync(out, { recursive: true });
  const file = join(out, `gate0-${set}-${coneName}.md`);
  writeFileSync(file, '');
  const print = (line: string) => {
    console.log(line);
    appendFileSync(file, `${line}\n`);
  };
  const { model, cells } = syntheticCard(set);
  print(
    '| set | draw | mu_t x | cell | slots | ratios | solver | kernel | solver - kernel % | se % | pass | s |',
  );
  print('|---|---|---|---|---|---|---|---|---|---|---|---|');
  let compared = 0;
  let failed = 0;
  DRAWS.forEach((draw, d) => {
    if (!only('ONLY_DRAW', d)) return;
    const drawn = drawOptics(model, draw.seed, draw.scale);
    cells.forEach((cell, i) => {
      if (cell.slots.length === 1 || !only('ONLY_CELL', i)) return;
      const t0 = performance.now();
      const seed = KERNEL_SEED + 100 * d + i;
      const ch = compare(drawn, cell, cone, photons, seed);
      const pass = ch.every((x) => x.pass);
      compared++;
      if (!pass) failed++;
      const list = (f: (x: (typeof ch)[number]) => string) =>
        ch.map(f).join(' ');
      print(
        `| ${set} | ${draw.seed} | ${draw.scale} | ${i} | ${cell.slots.join('+')} | ${cell.ratios.join('/')} | ` +
          `${list((x) => x.solver.toFixed(5))} | ${list((x) => x.kernel.toFixed(5))} | ` +
          `${list((x) => (100 * x.difference).toFixed(2))} | ${list((x) => (100 * x.se).toFixed(2))} | ` +
          `${pass ? 'yes' : 'NO'} | ${((performance.now() - t0) / 1000).toFixed(1)} |`,
      );
    });
  });
  print(
    `GATE0 ${set} cone ${coneName} photons ${photons} commit ${commitId()}: ${failed ? 'FAIL' : 'PASS'} (${failed} of ${compared} cells failed)`,
  );
});
