import { describe, expect, it } from 'vitest';
import { genericShared } from './genericOptics';
import { lightRow } from './lightmodel/v2/slabTable';
import { transparentOptics } from './lightmodel/v2/transparent';
import { solidSwatch } from './seeThroughSolid';

const o = transparentOptics({ kind: 'tinted' }, '#F4EE2A');
const row = lightRow(
  {
    mut: Array.from(o.mut) as [number, number, number],
    alb: Array.from(o.alb) as [number, number, number],
    n: 1.459,
    ri: genericShared().ri,
  },
  1.2,
);

describe('solidSwatch', () => {
  it('is brighter with light through the sides than as an endless sheet', () => {
    const cube = solidSwatch(row, 20, (4 * 8000) / 2400, 1);
    // a slab of thickness t has the mean chord 2 t
    const sheet = solidSwatch(row, 20, 40, 1);
    for (const c of [0, 1]) expect(cube[c]).toBeGreaterThan(sheet[c]);
  });

  it('shows a darker background as darker', () => {
    const white = solidSwatch(row, 5, 3.3, 1);
    const dark = solidSwatch(row, 5, 3.3, 0.05);
    for (const c of [0, 1, 2]) expect(dark[c]).toBeLessThanOrEqual(white[c]);
  });
});
