// Purge volumes follow the filaments' colours where filaments share a nozzle; the P3C keeps the template's.
import { describe, expect, it } from 'vitest';
import P3C from '../../assets/p3c_project_settings.json';
import { BUILTIN_SET, GENERIC_SET, type FilamentSet } from '../filaments';
import { PRINTER_CATALOGUE } from '../printers/catalogue';
import { modelTemplate } from '../printers';
import { buildProjectSettings, type SlotPlan } from './export';
import { flushMatrix } from './flushVolumes';

const plan = {
  map: new Map(),
  mixed: [],
  total: 5,
  physical: 5,
} as unknown as SlotPlan;
const matrixOf = (modelId: string, set: FilamentSet) =>
  buildProjectSettings(modelTemplate(modelId), plan, set, true)
    .flush_volumes_matrix as string[];
const X1C = 'Bambu Lab X1 Carbon';
const [C, , Y, K, W] = GENERIC_SET.filaments.map((f) => f.hex);

describe('purge volumes by colour', () => {
  it('a preset pair is the measured value, more into a light colour than into a dark one', () => {
    const [same, cy, wk, kw] = [
      flushMatrix(X1C, [C, C])![1],
      flushMatrix(X1C, [C, Y])![1],
      flushMatrix(X1C, [W, K])![1],
      flushMatrix(X1C, [K, W])![1],
    ];
    // the command line's own numbers for these pairs (X1 Carbon, Studio 02.09.02.62)
    expect([same, cy, wk, kw]).toEqual(['167', '625', '187', '667']);
  });

  it('any other colour lies between its grid neighbours and follows the printer', () => {
    // black to a grey halfway between two grid greys
    const at = (grey: string, model = X1C) =>
      Number(flushMatrix(model, ['#000000', grey])![1]);
    const [lo, mid, hi] = [at('#555555'), at('#808080'), at('#AAAAAA')];
    expect(mid).toBeGreaterThan(Math.min(lo, hi));
    expect(mid).toBeLessThan(Math.max(lo, hi));
    expect(at('#808080', 'Bambu Lab A1')).toBe(mid - 15);
    expect(flushMatrix('Mine', [C, Y])).toBeUndefined();
  });

  it('every catalogue printer but the P3C has measurements', () => {
    for (const m of PRINTER_CATALOGUE.models)
      expect(flushMatrix(m.name, [C, Y]) !== undefined, m.name).toBe(
        m.id !== 'bambu-p3c',
      );
  });

  it('the matrix follows the filaments, not their slots', () => {
    const own = matrixOf('bambu-x1-carbon', GENERIC_SET);
    const order = [4, 3, 0, 1, 2];
    const turned = matrixOf('bambu-x1-carbon', {
      ...GENERIC_SET,
      filaments: order.map((i) => GENERIC_SET.filaments[i]),
    });
    expect(turned).toEqual(
      order.flatMap((i) => order.map((j) => own[i * 5 + j])),
    );
    expect(own).toEqual(
      flushMatrix(
        X1C,
        GENERIC_SET.filaments.map((f) => f.hex),
      ),
    );
  });

  it("the P3C keeps the template's matrix", () => {
    const template = [0, 1, 2, 3, 4].flatMap((i) =>
      P3C.flush_volumes_matrix.slice(i * 29, i * 29 + 5),
    );
    for (const set of [BUILTIN_SET, GENERIC_SET])
      expect(matrixOf('bambu-p3c', set)).toEqual(template);
  });
});
