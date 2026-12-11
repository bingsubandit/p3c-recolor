// Plate A' piece B front view (B_F): the corners are the first and LAST UNIT (6 mm inside the ends of the piece, the
// white end pins are not part of them), the wall top (z 9) and the ridge (z 13, y + 4, the lower edge of the flat top;
// the topmost outline of the piece is the far edge of the flat top, 4 mm behind it).
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkErrors, fitCamera, project } from './camera';
import { checkTargets, fitTargets } from './clicks';
import { cmykwPlan } from './synth';

const plan = cmykwPlan();
const principal = { x: 1008, y: 756 };
const fit = (px: number[][]) =>
  fitCamera(
    fitTargets(plan, 'F', 1).map((world, i) => ({
      world,
      px: { x: px[i][0], y: px[i][1] },
    })),
    { principal },
  );

describe('B_F corner geometry', () => {
  it('the targets are the unit edges, not the ends of the piece', () => {
    const [t1, , t3, , t5] = fitTargets(plan, 'F', 1);
    const [c1, c2] = checkTargets(plan, 'F', 1);
    const unit0 = plan.units[plan.pieces[1].units[0]];
    expect(t1[0]).toBe(unit0.x0);
    expect(t1[0] - c1[0]).toBeGreaterThan(5);
    expect(c2[0] - t3[0]).toBeGreaterThan(5);
    expect(t5[1] - t1[1]).toBe(4);
    expect(t5[2]).toBe(plan.geometry.zTop);
  });

  const clicksPath = new URL(
    '../../../../../data/measurements/plate_v3_A/clicks_D.json',
    import.meta.url,
  );
  it.skipIf(!existsSync(clicksPath))(
    'the set D frames D15 to D17 still register (D17: about 0.25 px)',
    () => {
      const all = JSON.parse(readFileSync(clicksPath, 'utf8')) as {
        key: string;
        clicks: number[][];
      }[];
      const rms = (k: string) =>
        fit(all.find((e) => e.key === k)!.clicks).rmsPx;
      expect(rms('D17_F_B')).toBeLessThan(0.3);
      expect(rms('D16_F_B')).toBeLessThan(0.7);
      expect(rms('D15_F_B')).toBeLessThan(0.9);
    },
  );

  // APC_0021 (Set N), corners placed on the unit edges, the wall-top bend and the ridge; and the clicks of the failed
  // attempt (6 mm too far out, ridge on the far edge of the flat top), which must not fit.
  it('APC_0021: the unit-edge corners fit, the piece-end clicks do not', () => {
    const good = fit([
      [212, 741],
      [159, 670],
      [1829, 745],
      [1879, 671],
      [152, 586],
      [1887, 584],
    ]);
    expect(good.rmsPx).toBeLessThan(0.5);
    const cam = good;
    const [c1] = checkTargets(plan, 'F', 1);
    // the held-out base corner lands under the left end of the piece, 70 px below the foot
    expect(project(cam, c1).y - 741).toBeGreaterThan(40);
    expect(
      checkErrors(cam, [{ world: c1, px: project(cam, c1) }])[0],
    ).toBeLessThan(1e-6);
    const bad = fit([
      [121, 742],
      [70, 674],
      [1960, 752],
      [2003, 682],
      [72, 551],
      [1997, 557],
    ]);
    expect(bad.rmsPx).toBeGreaterThan(5);
  });
});
