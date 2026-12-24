// Per-nub black/white reference bands: plate plan and geometry, per-nub normalization on synthetic photos
// (gradient, shadow, glare, vertical light), the uniformity flag and the fallbacks.
import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab, srgbToLinear, type RGB } from '../color';
import { predictedLin } from '../optimizer';
import { STRIP, bandMarkerZ, nubParts, stripBoxes } from '../strip';
import {
  BAND_PATCH_MM,
  VERTICAL_TOL,
  W_BLEED,
  bandBoxes,
  measurePhoto,
  nubCenters,
  rowSpacing,
  type ImageLike,
  type RowMeasurement,
} from './measure';
import { planCalibration } from './print';
import { pinOwnerTable } from '../../../tests/helpers/ownerTable';

// historical expectations of the owner's 2026-12-10 table (tests/helpers/ownerTable.ts)
pinOwnerTable();

const dE = (a: RGB, b: RGB) => deltaE00(linToLab(a), linToLab(b));
const toSrgb = (l: number) =>
  Math.round(
    255 *
      Math.min(
        1,
        Math.max(
          0,
          l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055,
        ),
      ),
  );

describe('banded plate plan and geometry', () => {
  const plan = planCalibration();
  it('has bands: 18 mm wall, K 0-3, W 3-10, colour 10-18, cone 18-24', () => {
    expect(plan.bands).toEqual({
      kHeight: 3,
      wHeight: 7,
      kState: plan.nubs.length + 1,
      wState: plan.refs[0].white! + 1,
    });
    expect(plan.wallHeight).toBe(18);
    expect(STRIP.nubDiameter).toBe(12);
    expect(STRIP.pitch).toBe(14);
    expect(STRIP.rowPitch).toBe(14.5);
    expect(bandMarkerZ(plan)).toBe(14);
    const interior = plan.nubs.find((n) => n.role !== 'ref')!;
    const parts = nubParts(plan, interior);
    expect(parts.map((p) => [p.band, p.from, p.to, p.cone])).toEqual([
      ['k', 0, 3, false],
      ['w', 3, 10, false],
      ['colour', 10, 24, true],
    ]);
    expect(parts.map((p) => p.state)).toEqual([
      plan.bands!.kState,
      plan.bands!.wState,
      interior.index + 1,
    ]);
  });
  it('the K nub is all K, the W nub is K 0-3 then W through the cone', () => {
    const k = plan.nubs[plan.refs[0].black!];
    const w = plan.nubs[plan.refs[0].white!];
    expect(nubParts(plan, k).map((p) => [p.band, p.from, p.to])).toEqual([
      ['solid', 0, 24],
    ]);
    expect(
      nubParts(plan, w).map((p) => [p.band, p.from, p.to, p.state]),
    ).toEqual([
      ['k', 0, 3, plan.bands!.kState],
      ['solid', 3, 24, w.index + 1],
    ]);
  });
  it('tiers are 25 mm apart, the backdrop is as tall as the cone tips and nothing overlaps', () => {
    const back = plan.nubs.filter((n) => n.row === 0)[0];
    const front = plan.nubs.filter((n) => n.row === 1)[0];
    expect(back.z0 - front.z0).toBeCloseTo(25, 9);
    const boxes = stripBoxes(plan);
    const bd = boxes.find((b) => b.kind === 'backdrop')!;
    expect(bd.z1).toBeCloseTo(back.z0 + 24, 9);
    const nubBox = boxes.find((b) => b.kind === 'nub')!;
    expect(nubBox.z1 - nubBox.z0).toBe(24);
    // plate footprint is unchanged by the bands
    const old = planCalibration(undefined, { bands: false });
    expect(plan.width).toBe(old.width);
    expect(plan.depth).toBe(old.depth);
  });
  it('without a black or white role the bands fall back to the old design', () => {
    for (const p of [
      planCalibration([1, 2, 3, 5]),
      planCalibration([1, 2, 3, 4]),
      planCalibration(undefined, { blackRef: false }),
      planCalibration(undefined, { bands: false }),
    ]) {
      expect(p.bands).toBeUndefined();
      expect(p.wallHeight).toBe(10);
      expect(bandMarkerZ(p)).toBe(5);
      expect(nubParts(p, p.nubs[1])).toHaveLength(1);
    }
  });
  it('maps the three sample windows from mm to pixels with the nub pitch', () => {
    const pxMm = 4;
    const b = bandBoxes({ x: 100, y: 300 }, STRIP.pitch * pxMm, 14);
    // colour 13-17 is centred 1 mm above the click, W 5.5-7.5 is 7.5 mm below, K 0.4-1.6 is 13 mm below
    expect(b.colour.cy).toBeCloseTo(300 - 1 * pxMm, 9);
    expect(b.colour.halfH).toBeCloseTo(2 * pxMm, 9);
    expect(b.w.cy).toBeCloseTo(300 + 7.5 * pxMm, 9);
    expect(b.w.halfH).toBeCloseTo(pxMm, 9);
    expect(b.k.cy).toBeCloseTo(300 + 13 * pxMm, 9);
    expect(b.k.halfH).toBeCloseTo(0.6 * pxMm, 9);
    expect(b.colour.halfW).toBeCloseTo(0.2 * 12 * pxMm, 9);
    expect(b.wTop.cy).toBeLessThan(b.wBottom.cy);
    expect(BAND_PATCH_MM.w).toEqual([5.5, 7.5]);
  });
});

// ---- synthetic photos of a banded row ------------------------------------------------------------

const plan = planCalibration();
const PX = 5; // px per mm
const idx = plan.nubs.filter((n) => n.row === 0).map((n) => n.index);
const X0 = 60,
  PLINTH_Y = 240,
  SPACING = STRIP.pitch * PX,
  W_IMG = 60 + 13 * SPACING,
  H_IMG = 300;
const first = { x: X0, y: PLINTH_Y - 14 * PX };
const last = { x: X0 + 12 * SPACING, y: PLINTH_Y - 14 * PX };
const centers = nubCenters(first, last, 13);
const kLin = predictedLin(plan.nubs[plan.refs[0].black!].recipe, 90);
const wLin = predictedLin(plan.nubs[plan.refs[0].white!].recipe, 90);

interface Light {
  /** multiplicative gain at (x mm along the row, z mm above the plinth) */
  gain?: (x: number, z: number) => number;
  /** additive linear light at (x, z), added to every channel after the gain */
  add?: (x: number, z: number) => number;
}
/** Row photo: each nub is a K / W / colour stack lit by `light`. */
function render(
  light: Light = {},
  edit?: (i: number, z: number) => number | undefined,
) {
  const data = new Uint8ClampedArray(W_IMG * H_IMG * 4);
  for (let i = 0; i < W_IMG * H_IMG; i++)
    data.set([toSrgb(0.02), toSrgb(0.02), toSrgb(0.02), 255], i * 4);
  for (let col = 0; col < 13; col++) {
    const nub = plan.nubs[idx[col]];
    const cx = X0 + col * SPACING;
    for (let py = 0; py < H_IMG; py++) {
      const z = (PLINTH_Y - py) / PX;
      if (z < 0 || z >= 18) continue;
      let lin: RGB;
      if (nub.kind === 'black') lin = kLin;
      else if (z < 3) lin = kLin;
      else if (nub.kind === 'white') lin = wLin;
      else if (z < 10)
        lin = wLin.map((v) => v / W_BLEED) as RGB; // the W band reads ~1% low
      else lin = predictedLin(nub.recipe, 90);
      for (
        let px = Math.round(cx - 0.45 * 12 * PX);
        px <= cx + 0.45 * 12 * PX;
        px++
      ) {
        const xmm = (px - X0) / PX;
        const g = light.gain?.(xmm, z) ?? 1;
        const a = light.add?.(xmm, z) ?? 0;
        const e = edit?.(col, z);
        const o = (py * W_IMG + px) * 4;
        for (let c = 0; c < 3; c++) data[o + c] = toSrgb(e ?? lin[c] * g + a);
      }
    }
  }
  return { width: W_IMG, height: H_IMG, data } as ImageLike;
}
function measure(image: ImageLike, banded = true) {
  const res = measurePhoto({
    image,
    markerZ: banded ? bandMarkerZ(plan) : undefined,
    rows: [
      {
        nubIndices: idx,
        centers,
        refs: { black: plan.refs[0].black, white: plan.refs[0].white },
      },
    ],
  })[0] as RowMeasurement;
  expect(typeof res).toBe('object');
  return res;
}
const errs = (r: RowMeasurement) =>
  r.nubs
    .filter((n) => plan.nubs[n.index].role !== 'ref')
    .map((n) => dE(n.lin, predictedLin(plan.nubs[n.index].recipe, 90)))
    .sort((a, b) => a - b);
const med = (v: number[]) => v[Math.floor(v.length / 2)];
const p90 = (v: number[]) => v[Math.floor(v.length * 0.9)];

describe('per-nub normalization on synthetic photos', () => {
  it('is accurate under even light and uses every nub own bands', () => {
    const r = measure(render());
    expect(r.method).toBe('kw');
    const interior = r.nubs.filter((n) => plan.nubs[n.index].role !== 'ref');
    expect(interior.every((n) => n.perNub)).toBe(true);
    expect(r.nubs.filter((n) => n.warning)).toEqual([]);
    expect(med(errs(r))).toBeLessThan(1.5); // 8-bit quantization of dark nubs
    expect(r.verticalCorrection).toBeUndefined();
  });
  it('removes a strong lighting gradient along the row that row-level references cannot', () => {
    const img = render({ gain: (x) => 1 - 0.0045 * x }); // -27% over the row
    const per = errs(measure(img));
    const row = errs(measure(img, false));
    expect(med(per)).toBeLessThan(1.6);
    expect(med(row)).toBeGreaterThan(3 * med(per));
    expect(p90(row)).toBeGreaterThan(3 * p90(per));
  });
  it('removes a soft shadow over part of the row', () => {
    // 45% dark behind x > 70 mm with a 12 mm penumbra, everywhere in z (a shadow edge between nubs)
    const gain = (x: number) =>
      1 - 0.45 * Math.min(1, Math.max(0, (x - 64) / 12));
    const img = render({ gain });
    const per = errs(measure(img));
    const row = errs(measure(img, false));
    expect(med(per)).toBeLessThan(1.7);
    expect(med(row)).toBeGreaterThan(2 * med(per));
  });
  it('cancels veiling glare that adds the same light to a whole nub', () => {
    const img = render({ add: (x) => 0.01 + 0.0002 * x });
    const per = errs(measure(img));
    expect(med(per)).toBeLessThan(1.8);
  });
  it('corrects a vertical light gradient from the white nub when it exceeds 1.5%', () => {
    const gain = (_x: number, z: number) => 1 + 0.01 * (z - 6.5); // 1 %/mm
    const img = render({ gain });
    const r = measure(img);
    const v = r.verticalCorrection!;
    expect(v).toBeTruthy();
    // W at colour height (15) vs band height (6.5): about +8.5%
    for (const c of v) expect(c).toBeGreaterThan(1.05);
    expect(med(errs(r))).toBeLessThan(1.8);
  });
  it('ignores a vertical ratio within 1.5%', () => {
    // ~0.5% between the two heights. The photo is 8-bit and a sRGB step near white is ~1% in linear light, so any
    // injected gradient reads as a whole number of steps (0, 1, 2 ...). 0.5% rounds to at most one step (1.0%),
    // inside VERTICAL_TOL (1.5%) whatever level the model's white lands on; 1.2% could round to two steps (2.0%).
    const k = 0.005 / (15 - 6.5);
    const r = measure(render({ gain: (_x, z) => 1 + k * (z - 6.5) }));
    expect(Math.abs(1 + k * 8.5 - 1)).toBeLessThan(VERTICAL_TOL);
    expect(r.verticalCorrection).toBeUndefined();
  });
});

describe('uniformity and glare flags', () => {
  it('flags a nub whose white band has a shadow edge through it and falls back to the row references', () => {
    // shadow below z = 6.5 on nub 5 only: top half bright, bottom half 30% darker
    const col = 5;
    const img = render({ gain: () => 1 }, undefined);
    const shadowed = render({
      gain: (x, z) =>
        Math.abs(x - col * STRIP.pitch) < 7 && z < 6.5 && z > 3 ? 0.7 : 1,
    });
    expect(measure(img).nubs.every((n) => !n.warning)).toBe(true);
    const r = measure(shadowed);
    const bad = r.nubs[col];
    expect(bad.warning).toMatch(/unevenly lit/);
    expect(bad.perNub).toBe(false);
    expect(r.nubs.filter((n) => n.warning)).toHaveLength(1);
    // other nubs stay per-nub
    expect(r.nubs.filter((n) => n.perNub).length).toBe(10);
  });
  it('flags a glared black band', () => {
    const col = 3;
    const r = measure(
      render({
        add: (x, z) => (Math.abs(x - col * STRIP.pitch) < 7 && z < 3 ? 0.3 : 0),
      }),
    );
    expect(r.nubs[col].warning).toMatch(/black band reads too bright/);
    expect(r.nubs[col].perNub).toBe(false);
  });
  it('flags a clipped white band and a white band not brighter than black', () => {
    const clip = measure(
      render({}, (c, z) => (c === 7 && z >= 3 && z < 10 ? 1 : undefined)),
    );
    expect(clip.nubs[7].warning).toMatch(/clipped/);
    const dark = measure(
      render({}, (c, z) =>
        c === 8 && z >= 3 && z < 10 ? srgbToLinear(0) + kLin[0] : undefined,
      ),
    );
    expect(dark.nubs[8].warning).toMatch(/not clearly brighter/);
  });
});

describe('row-level fallbacks', () => {
  it('an old-plate shot (no markerZ) uses the row references only', () => {
    const r = measure(render(), false);
    expect(r.nubs.every((n) => n.perNub === undefined)).toBe(true);
  });
  it('a row with an unusable white reference falls back wholesale to the black reference', () => {
    // clipped white nub, no paper: only the black reference is left (offset only)
    const clipped = measure(render({}, (c) => (c === 12 ? 1 : undefined)));
    expect(clipped.method).toBe('black');
    expect(clipped.reasons.join()).toContain('clipped');
    expect(clipped.nubs.every((n) => !n.perNub)).toBe(true);
    const none = measurePhoto({
      image: render(),
      markerZ: 14,
      rows: [
        {
          nubIndices: idx,
          centers,
          refs: {
            black: plan.refs[0].black,
            white: plan.refs[0].white,
            missing: { white: true, black: true },
          },
        },
      ],
    })[0];
    expect(typeof none).toBe('string'); // nothing usable, no paper
  });
  it('rowSpacing is the pixel distance between neighbouring nubs', () => {
    expect(rowSpacing(centers)).toBeCloseTo(SPACING, 6);
    expect(rowSpacing([{ x: 1, y: 1 }])).toBe(0);
  });
});
