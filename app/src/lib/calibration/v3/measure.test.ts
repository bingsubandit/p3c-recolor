import { describe, expect, it } from 'vitest';
import { linearToSrgb, srgbToLinear } from '../../color';
import { project } from './camera';
import { layoutBoxes } from './layout';
import { measureV3, pinReference, verticalRatio } from './measure';
import { pinPlace } from './pins';
import {
  cmykwPlan,
  exactClicks,
  featureRegion,
  regions,
  renderScene,
  sceneCamera,
  type Rgb,
  type Region,
} from './synth';
import type { V3 } from './types';

const plan = cmykwPlan();
/** Pieces a photo type shows: the two rows for F, all three for T (the wedge strip is photographed from above). */
const piecesOf = (photo: 'F' | 'T'): number[] =>
  plan.pieces.flatMap((p, i) => (p.photos.includes(photo) ? [i] : []));

/** Distance from a point to a segment, and inside-ness against a convex polygon. */
function marginInside(
  poly: { x: number; y: number }[],
  p: { x: number; y: number },
): number {
  const area = poly.reduce((s, a, i) => {
    const n = poly[(i + 1) % poly.length];
    return s + (a.x * n.y - n.x * a.y);
  }, 0);
  const sgn = area >= 0 ? 1 : -1;
  let m = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    m = Math.min(
      m,
      (sgn * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x))) / len,
    );
  }
  return m;
}

const hash = (id: string): number => {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
};
const colourOfId = (id: string): Rgb => {
  const h = hash(id);
  return [40 + (h % 160), 40 + ((h >> 8) % 160), 40 + ((h >> 16) % 160)];
};

describe('box placement', () => {
  for (const photo of ['F', 'T'] as const)
    for (const piece of piecesOf(photo))
      for (const yaw of photo === 'F' ? [0, 9, -9] : [0])
        it(`every box lies inside its feature with at least 1 px margin (${photo}, piece ${plan.pieces[piece].id}, yaw ${yaw})`, () => {
          const { cam, width, height } = sceneCamera(plan, photo, {
            yawDeg: yaw,
            piece,
          });
          expect(width).toBe(2400);
          const camFit = measureV3(plan, {
            id: photo,
            piece,
            image: { width, height, data: new Uint8Array(width * height * 4) },
            clicks: exactClicks(plan, photo, cam, piece),
          }).camera;
          for (const c of [cam, camFit])
            for (const b of layoutBoxes(plan, photo, undefined, piece)) {
              const region = featureRegion(plan, photo, b.id).map((p) =>
                project(c, p),
              );
              for (const corner of b.corners3d)
                expect(
                  marginInside(region, project(c, corner)),
                  `${b.id}`,
                ).toBeGreaterThanOrEqual(1);
            }
        });
});

function paintAll(
  photo: 'F' | 'T',
  o: {
    piece?: number;
    overlays?: { quad: V3[]; colour: Rgb }[];
    pinSlices?: number;
    colourOf?: (r: Region) => Rgb | undefined;
    yaw?: number;
  } = {},
) {
  const piece = o.piece ?? 0;
  const { cam, width, height } = sceneCamera(plan, photo, {
    yawDeg: o.yaw,
    piece,
  });
  const image = renderScene(plan, photo, cam, {
    piece,
    width,
    height,
    colourOf: o.colourOf ?? ((r) => colourOfId(r.id)),
    pinSlices: o.pinSlices,
    overlays: o.overlays,
  });
  return {
    cam,
    width,
    height,
    image,
    clicks: exactClicks(plan, photo, cam, piece),
  };
}

describe('readings', () => {
  for (const photo of ['F', 'T'] as const)
    for (const piece of piecesOf(photo))
      it(`constant-colour features read back exactly (${photo}, piece ${plan.pieces[piece].id})`, () => {
        const s = paintAll(photo, { piece });
        const m = measureV3(plan, {
          id: photo,
          piece,
          image: s.image,
          clicks: s.clicks,
        });
        expect(m.piece).toBe(piece);
        expect(m.camera.rmsPx).toBeLessThan(0.05);
        const boxes = layoutBoxes(plan, photo, undefined, piece);
        expect(m.readings).toHaveLength(boxes.length);
        for (const b of boxes) {
          const r = m.readings.find((q) => q.id === b.id)!;
          // pin walls carry the colour of their face; wedge and others their own
          const key =
            b.feature === 'pinMid' || b.feature === 'pinLow'
              ? `F:pin:${b.unit}`
              : b.id;
          const want = colourOfId(key).map((v) => srgbToLinear(v / 255));
          expect(r.n, b.id).toBeGreaterThan(20);
          r.lin.forEach((v, c) =>
            expect(v, `${b.id} ch${c}`).toBeCloseTo(want[c], 9),
          );
          expect(r.clipFrac).toBe(0);
        }
        if (plan.pieces[piece].kind === 'row') {
          expect(boxes.some((b) => b.stat === 'p30')).toBe(true);
          // the front photo has median boxes; the overhead photo reads tops and roofs with p30 only
          expect(boxes.some((b) => b.stat === 'median')).toBe(photo === 'F');
        }
      });

  it('rejects a specular stripe on a top with p30', () => {
    const unit = 3;
    const y = plan.units[unit].y0 + 4;
    const z = plan.geometry.zTop;
    const stripe: V3[] = [
      [plan.units[unit].x0, y + 1.0, z],
      [plan.units[unit].x0 + 10.5, y + 1.0, z],
      [plan.units[unit].x0 + 10.5, y + 1.0 + 0.72, z],
      [plan.units[unit].x0, y + 1.0 + 0.72, z],
    ];
    const s = paintAll('T', {
      overlays: [{ quad: stripe, colour: [255, 255, 255] }],
    });
    const m = measureV3(plan, {
      id: 'T',
      piece: 0,
      image: s.image,
      clicks: s.clicks,
    });
    const r = m.readings.find((q) => q.id === `T:top:${unit}`)!;
    const want = colourOfId(`T:top:${unit}`).map((v) => srgbToLinear(v / 255));
    r.lin.forEach((v, c) =>
      expect(Math.abs(v / want[c] - 1)).toBeLessThan(0.01),
    );
    // a unit without the stripe is untouched
    const other = m.readings.find((q) => q.id === 'T:top:4')!;
    expect(other.lin[0]).toBeCloseTo(
      srgbToLinear(colourOfId('T:top:4')[0] / 255),
      9,
    );
  });
});

describe('vertical light ratio', () => {
  it('recovers a 5 % gradient with height from the pins', () => {
    // 5 % between the lower patches' height (z 3) and the wall's (z 7)
    const gain = (z: number) => 1 + (0.05 * (z - 3)) / 4;
    const s = paintAll('F', {
      pinSlices: 60,
      colourOf: (r) => {
        if (r.z === undefined) return colourOfId(r.id);
        const v = 255 * linearToSrgb(0.5 * gain(r.z));
        return [v, v, v];
      },
    });
    const m = measureV3(plan, {
      id: 'F',
      piece: 0,
      image: s.image,
      clicks: s.clicks,
    });
    // the white pins only: every unit has one next to it
    for (const unit of [0, 4, 7]) {
      const v = verticalRatio(plan, m.readings, unit)!;
      for (const c of v) expect(Math.abs(c / 1.05 - 1)).toBeLessThan(0.005);
    }
  });

  it('is undefined without readings', () => {
    expect(verticalRatio(plan, [], 0)).toBeUndefined();
  });
});

describe('regions', () => {
  it('cover every box id of the layout', () => {
    for (const photo of ['F', 'T'] as const) {
      const ids = new Set(regions(plan, photo).map((r) => r.id));
      for (const b of layoutBoxes(plan, photo)) {
        const key =
          b.feature === 'pinMid' || b.feature === 'pinLow'
            ? `F:pin:${b.unit}`
            : b.id;
        expect(ids.has(key), b.id).toBe(true);
      }
    }
  });
});

describe('pinReference centres', () => {
  it("uses each pin's own width: a 6 mm W pin beside a 3 mm K pin on a linear gradient", () => {
    // geometry A': W pins are 6 mm, K pins 3 mm, so their centres sit x0 + 3 and x0 + 1.5; taking x0 + pinw / 2 for
    // every pin put the white centres 1.5 mm off, 3 % of the reading at this 2 %/mm gradient
    const grad = (x: number): number => 0.2 * (1 + 0.02 * (x - 100));
    const read = (id: string) => {
      const k = Number(id.split(':').pop());
      const p = pinPlace(plan, k);
      const v = grad(p.x0 + p.w / 2);
      return {
        id,
        lin: [v, v, v] as [number, number, number],
        n: 100,
        clipFrac: 0,
        crushFrac: 0,
        spread: 0,
      };
    };
    for (const [colour, unit] of [
      ['W', 1],
      ['K', 2],
    ] as const) {
      const ref = pinReference(plan, read, 'F', 'pinMid', colour, unit)!;
      expect(ref.extrapolated).toBe(false);
      const want = grad(plan.units[unit].x0 + plan.geometry.uw / 2);
      expect(Math.abs(ref.reading.lin[0] / want - 1)).toBeLessThan(0.01);
    }
    expect(pinPlace(plan, 0).w).toBe(6);
    expect(pinPlace(plan, 1).w).toBe(3);
  });
});
