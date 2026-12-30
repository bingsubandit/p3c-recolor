import { describe, expect, it } from 'vitest';
import { hexToLin, type RGB } from './color';
import { idealRow } from './idealPane';
import { BACK_W } from './lightmodel/v2/opacity';
import { slabLookup } from './lightmodel/v2/slabTable';
import { wantedPair } from './onestep/seeMatch';
import { composeLit, type LightCrossing, type LightRow } from './peelLight';

const scale = 0.85;
const onScale = (v: RGB) => v.map((x) => x * scale) as RGB;

/** what the peeled view composes straight through `mm` of a solid part, before a background of reflectance `b` */
function seen(row: LightRow, mm: number, b: number, table = false): RGB {
  const face = (dist: number, front: boolean): LightCrossing => ({
    dist,
    part: 0,
    front,
    cos: 1,
    light: front ? [1, 1, 1] : [b, b, b],
  });
  const got = composeLit(
    [face(0, true), face(mm, false)],
    [
      {
        solid: true,
        closed: true,
        row: table ? { ...row, slab: undefined } : row,
        chord: 2 * mm,
      },
    ],
    { wall: 1.2, infill: 0, around: [1, 1, 1] },
  );
  return got.color.map((c, i) => c + got.through[i] * b) as RGB;
}

const colours = [
  '#A9D4F0',
  '#1B2F7A',
  '#F4E02A',
  '#FFFFFF',
  '#1A1A1A',
  '#000000',
];

describe('the ideal pane of the Model view', () => {
  it.each(colours)(
    'shows %s exactly over white and black at its build',
    (hex) => {
      const lin = hexToLin(hex);
      for (const percent of [1, 10, 50, 90, 100]) {
        const want = wantedPair(lin, percent);
        const row = idealRow(onScale(lin), percent, 3, 1.2);
        for (let c = 0; c < 3; c++) {
          expect(seen(row, 3, BACK_W)[c]).toBeCloseTo(
            onScale(want.white)[c],
            5,
          );
          expect(seen(row, 3, 0)[c]).toBeCloseTo(onScale(want.black)[c], 5);
          // the GPU reads the table: within half an 8-bit step
          expect(seen(row, 3, BACK_W, true)[c]).toBeCloseTo(
            onScale(want.white)[c],
            2,
          );
          expect(seen(row, 3, 0, true)[c]).toBeCloseTo(
            onScale(want.black)[c],
            2,
          );
        }
      }
    },
  );

  it('shows less through with more thickness and more with more percent', () => {
    const lin = hexToLin('#A9D4F0');
    const through = (percent: number, mm: number) => {
      const row = idealRow(onScale(lin), percent, 3, 1.2);
      return seen(row, mm, BACK_W)[1] - seen(row, mm, 0)[1];
    };
    expect(through(50, 6)).toBeLessThan(through(50, 3));
    expect(through(50, 1.5)).toBeGreaterThan(through(50, 3));
    expect(through(90, 3)).toBeGreaterThan(through(50, 3));
    expect(through(50, 3)).toBeGreaterThan(through(10, 3));
  });

  it('is a physical layer at every node', () => {
    for (const percent of [0, 1, 50, 99, 100]) {
      const row = idealRow(onScale([1, 0.5, 0]), percent, 2, 1.2);
      for (const mm of [0, 0.05, 1, 2, 20, 512]) {
        const v = slabLookup(row.table, mm);
        for (let c = 0; c < 3; c++) {
          expect(v.r[c]).toBeGreaterThanOrEqual(0);
          expect(v.r[c] + v.t[c]).toBeLessThanOrEqual(1 + 1e-6);
        }
      }
    }
  });
});
