import { describe, expect, it } from 'vitest';
import { genericShared } from './genericOptics';
import { lightRow } from './lightmodel/v2/lightRow';
import { BACK_W } from './lightmodel/v2/opacity';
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

  it('is black before black and white before white, also where the part only scatters', () => {
    const clear = transparentOptics({ kind: 'clear' }, '#E4E7E5');
    const sheet = lightRow(
      {
        mut: Array.from(clear.mut) as [number, number, number],
        alb: Array.from(clear.alb) as [number, number, number],
        n: 1.459,
        ri: genericShared().ri,
      },
      1.2,
    );
    const chord = (4 * 8000) / 2400;
    const white = solidSwatch(sheet, 20, chord, BACK_W);
    const black = solidSwatch(sheet, 20, chord, 0);
    // only the part's own back-scattering is left before black
    expect(white[0] - black[0]).toBeGreaterThan(0.2);
    // a sheet of nothing shows what is behind it
    const thin = solidSwatch(sheet, 1e-3, chord, BACK_W);
    expect(thin[0]).toBeGreaterThan(0.75);
    expect(solidSwatch(sheet, 1e-3, chord, 0)[0]).toBeLessThan(0.05);
  });
});
