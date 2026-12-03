import { describe, expect, it } from 'vitest';
import { linearToSrgb, srgbToLinear } from '../../color';
import { project } from './camera';
import { layoutBoxes } from './layout';
import { measureV3, verticalRatio } from './measure';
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
    for (const yaw of photo === 'F' ? [0, 9, -9] : [0])
      it(`every box lies inside its feature with at least 1 px margin (${photo}, yaw ${yaw})`, () => {
        const { cam, width, height } = sceneCamera(plan, photo, {
          yawDeg: yaw,
        });
        expect(width).toBe(2400);
        const camFit = measureV3(plan, {
          id: photo,
          image: { width, height, data: new Uint8Array(width * height * 4) },
          clicks: exactClicks(plan, photo, cam),
        }).camera;
        for (const c of [cam, camFit])
          for (const b of layoutBoxes(plan, photo)) {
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
    overlays?: { quad: V3[]; colour: Rgb }[];
    pinSlices?: number;
    colourOf?: (r: Region) => Rgb | undefined;
    yaw?: number;
  } = {},
) {
  const { cam, width, height } = sceneCamera(plan, photo, { yawDeg: o.yaw });
  const image = renderScene(plan, photo, cam, {
    width,
    height,
    colourOf: o.colourOf ?? ((r) => colourOfId(r.id)),
    pinSlices: o.pinSlices,
    overlays: o.overlays,
  });
  return { cam, width, height, image, clicks: exactClicks(plan, photo, cam) };
}

describe('readings', () => {
  for (const photo of ['F', 'T'] as const)
    it(`constant-colour features read back exactly (${photo})`, () => {
      const s = paintAll(photo);
      const m = measureV3(plan, {
        id: photo,
        image: s.image,
        clicks: s.clicks,
      });
      expect(m.camera.rmsPx).toBeLessThan(0.05);
      const boxes = layoutBoxes(plan, photo);
      expect(m.readings).toHaveLength(boxes.length);
      for (const b of boxes) {
        const r = m.readings.find((q) => q.id === b.id)!;
        // pins carry the colour of their face; wedge and others their own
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
      expect(boxes.some((b) => b.stat === 'p30')).toBe(true);
      expect(boxes.some((b) => b.stat === 'median')).toBe(true);
    });

  it('rejects a specular stripe on a top with p30', () => {
    const unit = 3;
    const y = 14 + 4;
    const stripe: V3[] = [
      [plan.units[unit].x0, y + 1.0, 16],
      [plan.units[unit].x0 + 10.5, y + 1.0, 16],
      [plan.units[unit].x0 + 10.5, y + 1.0 + 0.72, 16],
      [plan.units[unit].x0, y + 1.0 + 0.72, 16],
    ];
    const s = paintAll('T', {
      overlays: [{ quad: stripe, colour: [255, 255, 255] }],
    });
    const m = measureV3(plan, { id: 'T', image: s.image, clicks: s.clicks });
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
    const gain = (z: number) => 1 + (0.05 * (z - 6)) / 4.5;
    const s = paintAll('F', {
      pinSlices: 60,
      colourOf: (r) => {
        if (r.z === undefined) return colourOfId(r.id);
        const v = 255 * linearToSrgb(0.5 * gain(r.z));
        return [v, v, v];
      },
    });
    const m = measureV3(plan, { id: 'F', image: s.image, clicks: s.clicks });
    for (const unit of [0, 7, 19]) {
      const v = verticalRatio(m.readings, unit)!;
      for (const c of v) expect(Math.abs(c / 1.05 - 1)).toBeLessThan(0.005);
    }
  });

  it('is undefined without readings', () => {
    expect(verticalRatio([], 0)).toBeUndefined();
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
