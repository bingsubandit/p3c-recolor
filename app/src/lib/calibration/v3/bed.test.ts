// Plate layout on the beds of the catalogue: the layout and the prime tower stay inside the usable area
// (bed minus bed_exclude_area), pieces stay within 130 mm, and the P3C keeps its old constants.
import { afterEach, describe, expect, it } from 'vitest';
import { bedOf } from '../../printers/bed';
import { listPrinterModels } from '../../printers/catalogue';
import {
  P3C_PROFILE,
  getActiveBed,
  setActivePrinter,
  type PrinterProfile,
} from '../../printers';
import { bedCenter } from '../../textured';
import { partBounds } from './mesh';
import {
  GEOM,
  MAX_PIECE_MM,
  buildCalibrationPrintV3,
  frameOrigin,
  planCalibrationV3,
} from './plate';

const profile = (modelId: string): PrinterProfile => ({
  ...P3C_PROFILE,
  id: modelId,
  builtin: false,
  modelId,
});
afterEach(() => setActivePrinter(P3C_PROFILE));

describe('bed parameters', () => {
  it('the P3C equals the old constants', () => {
    const b = getActiveBed();
    expect(b.usable).toEqual([0, 0, 256, 256]);
    expect(b.center).toEqual([128, 128]);
    expect(bedCenter()).toEqual([128, 128]);
    expect(frameOrigin(b.usable)).toEqual({ x: 0, y: 0 });
    expect(GEOM.BED_FRAME).toBe(256);
  });

  it('a profile without a model keeps the P3C bed', () => {
    expect(bedOf({}).model.id).toBe('bambu-p3c');
    expect(bedOf({ modelId: 'no-such' }).model.id).toBe('bambu-p3c');
  });

  it('the active printer decides the bed centre', () => {
    setActivePrinter(profile('bambu-h2d'));
    expect(bedCenter()).toEqual([175, 160]);
  });
});

describe.each([
  ['bambu-a1-mini', 180],
  ['bambu-p3c', 256],
  ['bambu-h2d', 350],
])('plate layout on %s (%i mm bed)', (id, width) => {
  it('fits the usable area, tower on the bed, pieces at most 130 mm', async () => {
    setActivePrinter(profile(id));
    const bed = getActiveBed();
    expect(bed.model.bed.size[0]).toBe(width);
    const [ux0, uy0, ux1, uy1] = bed.usable;
    const plan = planCalibrationV3();
    const { parts } = await buildCalibrationPrintV3(plan);
    const inUsable = (lo: number[], hi: number[]) =>
      lo[0] >= ux0 - 1e-6 &&
      lo[1] >= uy0 - 1e-6 &&
      hi[0] <= ux1 + 1e-6 &&
      hi[1] <= uy1 + 1e-6;
    for (const p of parts) {
      const { lo, hi } = partBounds(p);
      expect(inUsable(lo, hi), p.name).toBe(true);
      for (const e of bed.excludeAreas)
        expect(
          lo[0] < e[2] && hi[0] > e[0] && lo[1] < e[3] && hi[1] > e[1],
          p.name,
        ).toBe(false);
    }
    const { x, y } = plan.geometry.origin;
    const tx = plan.wipeTower.x + x,
      ty = plan.wipeTower.y + y;
    expect(
      inUsable([tx, ty], [tx + GEOM.TOWER_SIZE, ty + GEOM.TOWER_SIZE]),
    ).toBe(true);
    for (const pc of plan.pieces) {
      expect(pc.base.x1 - pc.base.x0).toBeLessThanOrEqual(MAX_PIECE_MM);
      expect(pc.base.y1 - pc.base.y0).toBeLessThanOrEqual(MAX_PIECE_MM);
    }
  });
});

describe('every catalogue model', () => {
  it('has a frame position for the plate (or says so)', () => {
    for (const m of listPrinterModels()) {
      const u = m.bed.usableBox;
      const fits = u[2] - u[0] >= MAX_PIECE_MM && u[3] - u[1] >= 172;
      if (fits) expect(() => frameOrigin(u), m.id).not.toThrow();
      else expect(() => frameOrigin(u), m.id).toThrow(/does not fit/);
    }
  });
});
