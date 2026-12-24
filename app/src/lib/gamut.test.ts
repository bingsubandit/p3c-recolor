import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab, type Lab, type RGB } from './color';
import {
  axisInterval,
  buildBoundary,
  buildSmgbd,
  contains,
  fromSpace,
  makeGamutMap,
  smgbdHeldOutError,
  toSpace,
  type BoundaryKind,
  type GamutMethod,
  type GamutSpace,
} from './gamut';
import { cam16FromXyz, xyzFromCam16 } from './onestep/metrics';

// The sRGB cube sampled on a 7 x 7 x 7 grid, in CIELAB: realistic targets. The test gamut is the cube shrunk
// to 60% about L 50, so many targets lie outside it.
const targets: Lab[] = [];
for (let r = 0; r <= 6; r++)
  for (let g = 0; g <= 6; g++)
    for (let b = 0; b <= 6; b++)
      targets.push(linToLab([r / 6, g / 6, b / 6] as RGB));
const cube: Lab[] = targets.map((p) => [
  50 + 0.6 * (p[0] - 50),
  0.6 * p[1],
  0.6 * p[2],
]);

const hueOf = (space: GamutSpace, lab: Lab): number => {
  const v = toSpace(space, lab);
  return (Math.atan2(v[2], v[1]) * 180) / Math.PI;
};
const hueDiff = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

const combos: [GamutSpace, GamutMethod, BoundaryKind][] = [];
for (const kind of ['smgbd', 'hull'] as const) {
  combos.push(['cam16ucs', 'hpminde', kind], ['lab', 'hpminde', kind]);
  combos.push(['lab', 'sclip', kind]);
}

const outsideOf = (b: ReturnType<typeof buildBoundary>): Lab[] =>
  targets.filter(
    (t) => Math.hypot(t[1], t[2]) > 20 && !contains(b, toSpace(b.space, t)),
  );

describe('colour spaces', () => {
  it('CAM16 inverse recovers the forward model', () => {
    for (const xyz of [
      [41, 21, 2],
      [20, 30, 50],
      [95.047, 100, 108.883],
      [5, 6, 7],
    ] as RGB[]) {
      const c = cam16FromXyz(xyz);
      const back = xyzFromCam16(c.J, c.M, c.h);
      back.forEach((x, i) => expect(x).toBeCloseTo(xyz[i], 6));
    }
  });
  it('CAM16-UCS and CIELAB round trips', () => {
    for (const lab of targets.filter((_, i) => i % 7 === 0))
      for (const sp of ['lab', 'cam16ucs'] as const) {
        const back = fromSpace(sp, toSpace(sp, lab));
        expect(deltaE00(lab, back)).toBeLessThan(1e-5);
      }
  });
});

describe('gamut maps', () => {
  for (const [space, method, kind] of combos) {
    const name = `${method} ${space} ${kind}`;
    const b = buildBoundary(cube, space, kind, 16);
    const map = makeGamutMap(b, method);
    it(`${name}: an in-gamut colour is unchanged`, () => {
      const [lo, hi] = axisInterval(b);
      expect(lo).toBeLessThan(hi);
      for (const lab of cube) {
        const inner = fromSpace(space, [
          b.centre + 0.5 * (toSpace(space, lab)[0] - b.centre),
          0.5 * toSpace(space, lab)[1],
          0.5 * toSpace(space, lab)[2],
        ]);
        expect(contains(b, toSpace(space, inner))).toBe(true);
        expect(map(inner)).toEqual(inner);
      }
    });
    it(`${name}: idempotent`, () => {
      const out = outsideOf(b);
      expect(out.length).toBeGreaterThan(20);
      for (const t of out) {
        const m = map(t);
        expect(deltaE00(m, map(m))).toBeLessThan(0.1);
        expect(deltaE00(t, m)).toBeGreaterThan(0);
      }
    });
    it(`${name}: hue is preserved`, () => {
      for (const t of outsideOf(b))
        expect(hueDiff(hueOf(space, t), hueOf(space, map(t)))).toBeLessThan(
          0.01,
        );
    });
  }

  it('HPMINDE is never farther than SCLIP in the same space and boundary', () => {
    for (const kind of ['smgbd', 'hull'] as const) {
      const b = buildBoundary(cube, 'lab', kind, 16);
      const hp = makeGamutMap(b, 'hpminde'),
        sc = makeGamutMap(b, 'sclip');
      for (const t of outsideOf(b))
        expect(deltaE00(t, hp(t))).toBeLessThanOrEqual(
          deltaE00(t, sc(t)) + 0.05,
        );
    }
  });

  it('neutrals beyond the axis interval map along the axis', () => {
    for (const [space, method, kind] of combos) {
      const b = buildBoundary(cube, space, kind, 16);
      const map = makeGamutMap(b, method);
      const [, hi] = axisInterval(b);
      const t = fromSpace(space, [hi + 8, 0, 0]);
      const m = map(t);
      expect(toSpace(space, m)[0]).toBeCloseTo(hi, 3);
      expect(Math.hypot(...toSpace(space, m).slice(1))).toBeLessThan(1e-3);
    }
  });

  it('SCLIP is continuous at the neutral axis', () => {
    for (const kind of ['smgbd', 'hull'] as const) {
      const b = buildBoundary(cube, 'lab', kind, 16);
      const sc = makeGamutMap(b, 'sclip');
      for (const L of [0, 5, 40, 99, 100])
        for (let h = 0; h < 360; h += 45) {
          const t: Lab = [
            L,
            1e-3 * Math.cos((h * Math.PI) / 180),
            1e-3 * Math.sin((h * Math.PI) / 180),
          ];
          expect(deltaE00(sc([L, 0, 0]), sc(t))).toBeLessThan(0.05);
        }
    }
  });

  it('SMGBD reports empty segments and a held-out error', () => {
    expect(buildSmgbd(cube, 'lab', 32).emptyShare).toBeGreaterThan(0);
    const e = smgbdHeldOutError(cube, 'lab', 16);
    expect(e).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(e)).toBe(true);
    expect(smgbdHeldOutError(cube, 'lab', 16)).toBe(e);
  });
});
