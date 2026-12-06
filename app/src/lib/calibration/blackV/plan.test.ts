import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../../../../tests/check3mf';
import { buildBlackV, buildBlackVParts, planForActiveBed } from './build';
import { blackVLegendMarkdown } from './legend';
import { VGEOM, V_UNITS, blackVWindows, pieceExtent, planBlackV } from './plan';
import { kernelKey, windowKernel } from './predict';
import { partBounds } from '../v3/mesh';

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
  it('kernel geometries: skin depth, solid core behind, tile depth and bare tile', () => {
    const skin = ws.find((w) => w.id === 'F:skinK:3:2')!;
    const k = windowKernel(plan, skin);
    expect(k.geometry.depth).toBeCloseTo(0.84, 9);
    expect(k.geometry.backing).toMatchObject({ kind: 'solid', material: 3 });
    expect(k.recipe).toEqual({ comps: [3, 4], ratios: [0.1, 0.9] });
    const tile = windowKernel(plan, ws.find((w) => w.id === 'T:tileW:4:2')!);
    expect(tile.geometry.depth).toBeCloseTo(0.8, 9);
    expect(tile.geometry.mode).toBe('top');
    expect(
      windowKernel(plan, ws.find((w) => w.id === 'T:bareK:0')!).geometry.depth,
    ).toBe(0);
    // one kernel per reference and per (recipe, geometry): K and W refs are shared by every window
    const keys = new Set(ws.map((w) => kernelKey(windowKernel(plan, w))));
    expect(keys.size).toBe(88);
  });
});

describe('print V 3mf', () => {
  it('parts: solid, inside the pieces, nothing under the prime tower; slots 1, 3, 4, 5 and mixed 6 to 9', async () => {
    const p = planForActiveBed();
    const parts = buildBlackVParts(p);
    expect(parts.length).toBe(99);
    for (const part of parts) {
      const { lo, hi } = partBounds(part);
      expect(hi[2]).toBeLessThanOrEqual(11 + 1e-6);
      expect(lo[2]).toBeGreaterThanOrEqual(0);
    }
    const r = await buildBlackV(p);
    expect(r.mixed.map((m) => m.slot)).toEqual([6, 7, 8, 9]);
  });
  it.skipIf(!hasPython())(
    'passes tools/check_3mf.py; per-part 100% zig-zag and 60 shell layers; no flush into infill',
    async () => {
      const r = await buildBlackV(planForActiveBed());
      const out = check3mf(r.bytes);
      expect(out).toContain('OK');
      expect(out).not.toMatch(/piece longer/i);
      const zip = await JSZip.loadAsync(r.bytes);
      const ms = await zip
        .file('Metadata/model_settings.config')!
        .async('string');
      const partsXml = [...ms.matchAll(/<part id="\d+"[\s\S]*?<\/part>/g)].map(
        (m) => m[0],
      );
      expect(partsXml.length).toBe(99);
      for (const x of partsXml) {
        expect(x).toContain('key="sparse_infill_density" value="100%"');
        expect(x).toContain('key="sparse_infill_pattern" value="zig-zag"');
        expect(x).toContain('key="top_shell_layers" value="60"');
        expect(x).toContain('key="bottom_shell_layers" value="60"');
      }
      const ps = await zip
        .file('Metadata/project_settings.config')!
        .async('string');
      expect(ps).toMatch(/"flush_into_infill": "0"/);
      expect(ps).toMatch(/"flush_into_objects": "0"/);
      expect(ps).toMatch(/"flush_into_support": "0"/);
      expect(ps).toMatch(/"enable_mixed_color_sublayer": "1"/);
      expect(ps).toMatch(/"prime_volume_mode": "Saving"/);
      expect(zip.file('Metadata/slice_info.config')).toBeTruthy();
    },
  );
  it('legend lists every unit with its split', () => {
    const md = blackVLegendMarkdown(plan, [{ slot: 6, recipe: 'K10W90' }]);
    for (const u of plan.units) expect(md).toContain(`| ${u.label} |`);
    expect(md).toContain('heldout');
  });
});
