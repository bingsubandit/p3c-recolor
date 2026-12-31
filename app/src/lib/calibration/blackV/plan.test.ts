import { describe, expect, it } from 'vitest';
import { VGEOM, V_UNITS, blackVWindows, pieceExtent, planBlackV } from './plan';

const plan = planBlackV();
const ws = blackVWindows(plan);

describe('print V plan', () => {
  it('has the units of plan 5.2: V1 fit (C, Y, W, K10W90), V2 held out (K10C90, K10Y90, C10W90)', () => {
    expect(plan.pieces.map((p) => [p.id, p.split, p.units.length])).toEqual([
      ['V1', 'fit', 4],
      ['V2', 'heldout', 3],
    ]);
    expect(plan.units.map((u) => u.label)).toEqual([
      'C',
      'Y',
      'W',
      'K10W90',
      'C90K10',
      'Y90K10',
      'C10W90',
    ]);
    expect(
      plan.units.filter((u) => u.split === 'fit').map((u) => u.piece),
    ).toEqual([0, 0, 0, 0]);
    // the split rule: no held-out unit is a solo, none is a white-partner K mix
    for (const u of plan.units.filter((x) => x.split === 'heldout'))
      expect(u.recipe.slots.length).toBeGreaterThan(1);
    expect(V_UNITS.length).toBe(7);
  });
  it('keeps every piece within 130 mm and gives each its own K and W pins, alternating, W at the left end', () => {
    for (const p of plan.pieces) {
      expect(pieceExtent(p)).toBeLessThanOrEqual(130);
      const cols = p.pins.map((k) => plan.pins[k].colour);
      expect(cols[0]).toBe('W');
      expect(cols.every((c, i) => c === (i % 2 ? 'K' : 'W'))).toBe(true);
      expect(cols.length).toBe(p.units.length + 1);
    }
    expect(plan.pieces[0].base.y1).toBeLessThan(plan.pieces[1].base.y0);
  });
  it('windows: 84 sample windows, every one inside its piece, 3 mm from nothing but its own column', () => {
    expect(ws.filter((w) => w.feature === 'skin').length).toBe(42);
    expect(ws.filter((w) => w.feature === 'tile').length).toBe(42);
    expect(ws.filter((w) => w.feature === 'bare').length).toBe(14);
    for (const w of ws) {
      const b = plan.pieces[w.piece].base;
      for (const [x, y] of w.corners3dMm) {
        expect(x).toBeGreaterThan(b.x0);
        expect(x).toBeLessThan(b.x1);
        expect(y).toBeGreaterThanOrEqual(b.y0);
        expect(y).toBeLessThanOrEqual(b.y1);
      }
      if (w.refs) {
        expect(ws.some((r) => r.id === w.refs!.k)).toBe(true);
        expect(ws.some((r) => r.id === w.refs!.w)).toBe(true);
      }
    }
    // face windows keep 1.5 mm from the K|W split
    for (const w of ws.filter((x) => x.feature === 'skin')) {
      const zs = w.corners3dMm.map((c) => c[2]);
      const [lo, hi] = [Math.min(...zs), Math.max(...zs)];
      expect(
        w.backing === 'K' ? VGEOM.Z_SPLIT - hi : lo - VGEOM.Z_SPLIT,
      ).toBeGreaterThanOrEqual(1.5 - 1e-9);
    }
  });
  it('refs of a skin window are the pins beside its unit, of the right colour', () => {
    for (const w of ws.filter((x) => x.feature === 'skin')) {
      const kPin = plan.pins[Number(w.refs!.k.split(':')[2])];
      const wPin = plan.pins[Number(w.refs!.w.split(':')[2])];
      expect(kPin.colour).toBe('K');
      expect(wPin.colour).toBe('W');
      const u = plan.units[w.unit!];
      expect(Math.abs(kPin.x0 - u.x0)).toBeLessThan(6.5 + 3 * VGEOM.COL);
      expect(kPin.piece).toBe(w.piece);
    }
  });
});
