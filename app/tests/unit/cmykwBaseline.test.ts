// Stage 3A: CMYKW results of roof, print plan, export and optimizer must stay byte-equal to the outputs captured
// before the role fixes (tests/fixtures/cmykw/baseline.json). Regenerate only on purpose: UPDATE_CMYKW_BASELINE=1.
// these tests are about the old built-in spools: their set and its shipped table
import '../helpers/oldTable';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { expect, it } from 'vitest';
import {
  assignmentFor,
  getRoles,
  predictedLinWith,
  recipeText,
  slotLabel,
  slotName,
} from '../../src/lib/optimizer';
import { planCalibration } from '../../src/lib/calibration/print';
import {
  fitRoofWeight,
  type RoofObservation,
} from '../../src/lib/calibration/roof';
import { exportP3C } from '../../src/lib/threemf/export';
import { load } from '../../src/lib/threemf/load';
import type { Recipe } from '../../src/lib/types';
import { fixtureBytes } from '../helpers';

const FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/cmykw/baseline.json',
);

async function capture(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  // optimizer
  const recipes: Recipe[] = [
    { slots: [1], ratios: [1] },
    { slots: [4], ratios: [1] },
    { slots: [5], ratios: [1] },
    { slots: [2, 5], ratios: [0.5, 0.5] },
    { slots: [1, 3, 4], ratios: [0.5, 0.3, 0.2] },
  ];
  out.roles = getRoles();
  out.labels = [1, 2, 3, 4, 5].map((s) => [slotLabel(s), slotName(s)]);
  out.recipeText = recipes.map(recipeText);
  out.predicted = recipes.flatMap((r) =>
    [90, 60, 45, 20].flatMap((a) =>
      [0, 0.5, 1].map((w) => predictedLinWith(r, a, w)),
    ),
  );
  // print plan
  const plan = planCalibration();
  const plan2 = planCalibration([1, 2, 3, 4, 5], { noBlack: true } as never);
  out.plan = [plan, plan2].map((p) => JSON.parse(JSON.stringify(p)));
  // roof
  const obsFor = (norm: 'kw' | 'white' | 'black'): RoofObservation[] =>
    plan.nubs
      .filter((n) => n.index !== 0)
      .map((n, i) => ({
        recipe: n.recipe,
        measuredLin: predictedLinWith(n.recipe, 45, 0.4).map(
          (v) => v * (1 + 0.03 * Math.sin(i)),
        ) as [number, number, number],
        norm,
        whiteBase: [0.8, 0.79, 0.78],
        blackBase: [0.02, 0.021, 0.022],
      }));
  out.roof = (['kw', 'white', 'black'] as const).map((n) =>
    fitRoofWeight(obsFor(n)),
  );
  // export
  const exp: Record<string, string> = {};
  for (const f of ['painted_cube.3mf', 'unpainted_cube.3mf']) {
    const m = await load(fixtureBytes(f));
    const ext = m.usedExtruders.length ? m.usedExtruders : [1];
    const rs = [
      { slots: [1], ratios: [1] },
      { slots: [1, 3], ratios: [0.5, 0.5] },
      { slots: [2, 3, 5], ratios: [0.5, 0.3, 0.2] },
    ];
    const zip = await JSZip.loadAsync(
      await exportP3C(
        m,
        ext.map((e, i) => assignmentFor(e, rs[i % 3])),
      ),
    );
    for (const name of Object.keys(zip.files).sort()) {
      if (zip.files[name].dir) continue;
      exp[f + ':' + name] = createHash('sha256')
        .update(await zip.files[name].async('uint8array'))
        .digest('hex');
    }
  }
  out.export = exp;
  return JSON.parse(JSON.stringify(out));
}

it('CMYKW outputs equal the captured baseline', async () => {
  const now = await capture();
  if (process.env.UPDATE_CMYKW_BASELINE || !existsSync(FILE)) {
    writeFileSync(FILE, JSON.stringify(now));
    return;
  }
  expect(now).toEqual(JSON.parse(readFileSync(FILE, 'utf8')));
});
