import { describe, expect, it } from 'vitest';
import layout from '../../../../tests/fixtures/s3b-tops/job_layout_draft.json';
import geomJson from './topsGeometry.json';
import {
  BLACK_ALBEDO,
  BLACK_MUT,
  K_TRANSPORT_MM,
  deriveTopsGeometry,
  pinWindow,
  transportLength,
  unitWindows,
  type Layout,
  type TopsGeometry,
} from './topsGeometry';

const geom = geomJson as TopsGeometry;
const ang = (f: TopsGeometry['units'][0]['faces']['top']) => {
  const [a, , , d] = f.corners;
  return (Math.atan2(d[2] - a[2], d[1] - a[1]) * 180) / Math.PI;
};

describe('tops geometry', () => {
  it('the committed JSON is derived from the job layout', () => {
    expect(deriveTopsGeometry(layout as unknown as Layout)).toEqual(geom);
  });
  it('7 units, 9 pins, a K and a W pin beside every unit, 1 mm gaps', () => {
    expect(geom.units).toHaveLength(7);
    expect(geom.pins).toHaveLength(9);
    for (const u of geom.units) {
      expect(geom.pins.find((p) => p.id === u.pinK)?.material).toBe('K');
      expect(geom.pins.find((p) => p.id === u.pinW)?.material).toBe('W');
      for (const id of [u.pinK, u.pinW]) {
        const p = geom.pins.find((q) => q.id === id)!;
        const gap = Math.min(
          Math.abs(p.faces.wall.corners[0][0] - u.faces.wall.corners[1][0]),
          Math.abs(u.faces.wall.corners[0][0] - p.faces.wall.corners[1][0]),
        );
        expect(gap).toBeCloseTo(1, 9);
      }
    }
  });
  it('face angles and sizes', () => {
    const f = geom.units[0].faces;
    expect(f.wall.vLen).toBeCloseTo(4, 9);
    expect(ang(f.slope20)).toBeCloseTo(20, 6);
    expect(ang(f.top)).toBeCloseTo(0, 9);
    expect(ang(f.slope45)).toBeCloseTo(-45, 6);
    expect(f.top.vLen).toBeCloseTo(10, 9);
    expect(f.wall.corners[0][2]).toBe(1); // the base surface
    expect(geom.pins[0].faces.top.uLen).toBe(3);
    expect(geom.pins[1].faces.top.uLen).toBe(6);
  });
  it('unit windows (face plane): 3 x 4 mm top halves, about 1.3 mm slope halves, wall z 1-3', () => {
    const u = geom.units[0];
    const top = unitWindows(u, 'top');
    expect(top.map((w) => w.half)).toEqual(['A', 'B']);
    expect([top[0].u1 - top[0].u0, top[0].v1 - top[0].v0]).toEqual([3, 4]);
    expect(top[1].u0).toBe(12);
    const s20 = unitWindows(u, 'slope20')[0];
    expect(s20.v1 - s20.v0).toBeCloseTo(u.faces.slope20.vLen - 6, 9);
    expect(s20.v1 - s20.v0).toBeCloseTo(1.31, 2);
    const s45 = unitWindows(u, 'slope45');
    expect(s45).toHaveLength(1);
    expect(s45[0].u1 - s45[0].u0).toBe(12);
    expect(s45[0].v1 - s45[0].v0).toBeCloseTo(1.07, 2);
    const wall = unitWindows(u, 'wall')[0];
    expect([wall.v0, wall.v1, wall.u0, wall.u1]).toEqual([1, 3, 3, 15]);
  });
  it('pin windows: 3 mm along the pin, own transport length across it', () => {
    const k = geom.pins.find((p) => p.material === 'K')!;
    const w = geom.pins.find((p) => p.material === 'W')!;
    const wk = pinWindow(k, 'top'),
      ww = pinWindow(w, 'top');
    expect(ww.u1 - ww.u0).toBe(2);
    expect([ww.v0, ww.v1]).toEqual([3, 7]);
    expect(wk.u1 - wk.u0).toBeCloseTo(3 - 2 * K_TRANSPORT_MM, 12);
    expect(wk.u1 - wk.u0).toBeGreaterThan(2.9);
    // the pin wall window is the unit's wall window
    expect([pinWindow(k, 'wall').v0, pinWindow(k, 'wall').v1]).toEqual([1, 3]);
  });
  it("black's transport length from the fitted optics, and the same formula on white", () => {
    const L = BLACK_MUT.map((m, c) => transportLength(m, BLACK_ALBEDO[c]));
    expect(L.map((v) => +v.toFixed(4))).toEqual([0.0318, 0.0277, 0.0407]);
    expect(K_TRANSPORT_MM).toBeCloseTo(0.0407, 4);
    // white (mut 7.5/10/16, albedo 0.99928...): the design's 2 to 3 mm in red, shorter in blue
    expect(transportLength(7.5, 0.9992823201642784)).toBeGreaterThan(2);
  });
  it('a pin window of zero width stops the derivation', () => {
    const k = geom.pins.find((p) => p.material === 'K')!;
    expect(() => pinWindow(k, 'top', { K: 1.5, W: 2 })).toThrow(/no area/);
  });
});
