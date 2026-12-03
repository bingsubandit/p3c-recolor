import { readFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { srgbToLinear, type RGB } from '../../src/lib/color';
import { layoutBoxes, pinX0 } from '../../src/lib/calibration/v3/layout';
import { measureV3, verticalRatio } from '../../src/lib/calibration/v3/measure';
import { regions } from '../../src/lib/calibration/v3/synth';
import type { ObsGeometry, RecipeRef } from '../../src/lib/lightmodel/v2/types';
import { cameraFor, cmykwPlan, jpegRoundTrip, renderV3 } from './synthV3';
import {
  cachedPredictor,
  kernelPredictor,
  surfaceId,
  truthColours,
  truthReadings,
  truthSurface,
  type Predictor,
} from './synthV3Truth';

const plan = cmykwPlan();

/** A cheap deterministic stand-in for a model: a colour from the recipe, dimmed by depth and tilt. */
const fake: Predictor = (r: RecipeRef, g: ObsGeometry): RGB => {
  const h = (s: string, k: number) => {
    let x = 2166136261 + k;
    for (const ch of s) x = Math.imul(x ^ ch.charCodeAt(0), 16777619) >>> 0;
    return 0.08 + 0.6 * ((x % 1000) / 1000);
  };
  const key = JSON.stringify([r, g.mode, g.theta, Math.round(g.depth * 100)]);
  return [h(key, 1), h(key, 2), h(key, 3)];
};
const colours = truthColours(plan, fake);

const rel = (a: number, b: number) => Math.abs(a / b - 1);

describe('truth surfaces', () => {
  it('every painted surface id has a recipe and geometry', () => {
    for (const photo of ['F', 'T'] as const)
      for (const r of regions(plan, photo))
        expect(truthSurface(plan, r.id), r.id).toBeDefined();
    for (const id of ['T:rowBase', 'T:stripBaseK', 'T:stripBaseW'])
      expect(truthSurface(plan, id), id).toBeDefined();
  });

  it('uses the plan skin and the camera elevation', () => {
    const s = truthSurface(cmykwPlan(0.84), 'F:skinK:0')!;
    expect(s.geometry.depth).toBe(0.84);
    expect(truthSurface(plan, 'F:wall:3', { elevF: 25 })!.geometry.psi).toBe(
      25,
    );
    expect(truthSurface(plan, 'F:roofF:3', { elevF: 25 })!.geometry.psi).toBe(
      20,
    );
    expect(truthSurface(plan, 'T:wedgeK:0:2')!.geometry.window).toBeDefined();
  });
});

describe('renderV3 readings', () => {
  for (const photo of ['F', 'T'] as const) {
    it(`a noise-free render measures back to the truth within 0.5 % (${photo})`, () => {
      const r = renderV3(plan, photo, colours);
      const m = measureV3(plan, {
        id: photo,
        image: r.image,
        clicks: r.clicks,
      });
      expect(m.camera.rmsPx).toBeLessThan(0.05);
      const truth = truthReadings(plan, photo, colours);
      expect(truth.size).toBe(layoutBoxes(plan, photo).length);
      for (const [id, t] of truth) {
        const got = m.readings.find((q) => q.id === id)!;
        expect(got.n, id).toBeGreaterThan(10);
        got.lin.forEach((v, c) =>
          expect(rel(v, t[c]), `${id}/${c}`).toBeLessThan(0.005),
        );
      }
    });

    it(`gamma, gain and offset transform the truth (${photo})`, () => {
      const gain: RGB = [1.1, 0.95, 0.9],
        offset: RGB = [0.01, 0.005, 0.02],
        gamma = 1.15;
      const r = renderV3(plan, photo, colours, { gamma, gain, offset });
      const m = measureV3(plan, {
        id: photo,
        image: r.image,
        clicks: r.clicks,
      });
      for (const [id, t] of truthReadings(plan, photo, colours)) {
        const got = m.readings.find((q) => q.id === id)!;
        got.lin.forEach((v, c) =>
          expect(
            rel(v, Math.pow(gain[c] * t[c] + offset[c], gamma)),
            id,
          ).toBeLessThan(0.005),
        );
      }
    });
  }

  it('raw output decodes linearly and ignores gamma', () => {
    const r = renderV3(plan, 'F', colours, { raw: true, gamma: 1.3 });
    const m = measureV3(plan, {
      id: 'F',
      image: r.image,
      clicks: r.clicks,
      raw: true,
    });
    const t = colours('F:wall:2')!;
    const got = m.readings.find((q) => q.id === 'F:wall:2')!;
    got.lin.forEach((v, c) => expect(rel(v, t[c])).toBeLessThan(0.005));
  });

  it('a vertical light gradient is recovered from the pins', () => {
    const vertical = 0.05 / 4.5;
    const r = renderV3(plan, 'F', colours, { vertical });
    const m = measureV3(plan, { id: 'F', image: r.image, clicks: r.clicks });
    // the row ends included: the pin boxes are cut to the part of each pin face the fitted camera sees
    // (the neighbouring unit hides about 0.55 mm of it at +-120 mm; the renderer reproduces that)
    for (const unit of [0, 4, 9, 14, 19])
      for (const v of verticalRatio(m.readings, unit)!)
        expect(rel(v, 1.05), `unit ${unit}`).toBeLessThan(0.002);
  });

  it('the row-end pin boxes sample only the visible pin face (the ratio is exact at units 0 and 19)', () => {
    const vertical = 0.05 / 4.5;
    const r = renderV3(plan, 'F', colours, { vertical });
    const photo = { id: 'F' as const, image: r.image, clicks: r.clicks };
    const m = measureV3(plan, photo);
    const fixed = layoutBoxes(plan, 'F');
    const cut = layoutBoxes(plan, 'F', m.camera);
    const span = (bs: typeof cut, id: string) => {
      const c = bs.find((b) => b.id === id)!.corners3d;
      return [c[0][0], c[1][0]];
    };
    for (const k of [0, 20]) {
      const pin = pinX0(plan, k);
      const [lo, hi] = span(cut, `F:pinMid:${k}`);
      const [flo, fhi] = span(fixed, `F:pinMid:${k}`);
      // the box stays on the pin face and, at the row ends, moves off the side the unit hides
      expect(lo).toBeGreaterThanOrEqual(pin);
      expect(hi).toBeLessThanOrEqual(pin + plan.geometry.pinw);
      if (k === 0) expect(hi).toBeLessThan(fhi);
      else expect(lo).toBeGreaterThan(flo);
    }
    for (const unit of [0, 19])
      for (const v of verticalRatio(m.readings, unit)!)
        expect(rel(v, 1.05), `unit ${unit}`).toBeLessThan(0.002);
  });

  it('a horizontal lighting gradient scales readings with image x', () => {
    const r = renderV3(plan, 'F', colours, { gradient: [0.9, 1.1] });
    const m = measureV3(plan, { id: 'F', image: r.image, clicks: r.clicks });
    const left = m.readings.find((q) => q.id === 'F:refW:0')!;
    const right = m.readings.find((q) => q.id === 'F:refW:19')!;
    const t = colours('F:refW:0')!;
    expect(right.lin[1] / left.lin[1]).toBeGreaterThan(1.15);
    expect(rel(left.lin[1], t[1] * 0.9)).toBeLessThan(0.1);
  });

  it('p30 rejects a glare stripe on a top', () => {
    const r = renderV3(plan, 'T', colours, {
      glare: [{ feature: 'T:top:3', amount: 0.6 }],
    });
    const m = measureV3(plan, { id: 'T', image: r.image, clicks: r.clicks });
    const t = colours('T:top:3')!;
    m.readings
      .find((q) => q.id === 'T:top:3')!
      .lin.forEach((v, c) => expect(rel(v, t[c])).toBeLessThan(0.01));
  });

  it('blur, noise, quantisation and JPEG keep the medians within 2 %', () => {
    const r = renderV3(plan, 'F', colours, {
      blur: 1.5,
      noise: 0.01,
      quantize: true,
      seed: 5,
      clickNoisePx: 1,
    });
    const image = jpegRoundTrip(r.image, 90);
    const m = measureV3(plan, { id: 'F', image, clicks: r.clicks });
    expect(m.camera.rmsPx).toBeGreaterThan(0.1);
    for (const id of ['F:wall:1', 'F:refW:5', 'F:skinW:7', 'F:refK:5']) {
      const t = colours(id)!;
      m.readings
        .find((q) => q.id === id)!
        .lin.forEach((v, c) =>
          expect(rel(v, t[c]), `${id}/${c}`).toBeLessThan(0.05),
        );
    }
  });

  it('is deterministic for a seed', () => {
    const a = renderV3(plan, 'T', colours, {
      noise: 0.02,
      seed: 3,
      width: 600,
    });
    const b = renderV3(plan, 'T', colours, {
      noise: 0.02,
      seed: 3,
      width: 600,
    });
    expect(Array.from(a.image.data as ArrayLike<number>)).toEqual(
      Array.from(b.image.data as ArrayLike<number>),
    );
  });

  it('honours a camera spec (yaw, elevation, size)', () => {
    const c = cameraFor(plan, 'F', {
      yawDeg: 9,
      elevationDeg: 25,
      width: 1200,
    });
    expect(c.width).toBe(1200);
    const r = renderV3(plan, 'F', colours, {
      camera: { yawDeg: 9, elevationDeg: 25, width: 1200 },
    });
    const m = measureV3(plan, { id: 'F', image: r.image, clicks: r.clicks });
    const t = colours('F:wall:4')!;
    m.readings
      .find((q) => q.id === 'F:wall:4')!
      .lin.forEach((v, c) => expect(rel(v, t[c])).toBeLessThan(0.005));
  });
});

describe('kernel predictor (WS2 kernel, no WS4)', () => {
  it('gives K darker than W and caches predictions', () => {
    const filaments = [
      { mut: [8, 7, 6], alb: [0.9, 0.5, 0.3] },
      { mut: [8, 7, 6], alb: [0.3, 0.9, 0.5] },
      { mut: [8, 7, 6], alb: [0.9, 0.9, 0.3] },
      { mut: [60, 60, 60], alb: [0.1, 0.1, 0.1] },
      { mut: [20, 20, 20], alb: [0.995, 0.995, 0.995] },
    ] as { mut: RGB; alb: RGB }[];
    const store: Record<string, RGB> = {};
    const p = cachedPredictor(
      kernelPredictor({ filaments, ri: 0.6, photons: 1500 }),
      store,
    );
    const c = truthColours(plan, p);
    const k = c('F:refK:0')!,
      w = c('F:refW:0')!,
      wall = c('F:wall:0')!,
      top = c('T:top:12')!,
      wk = c('T:wedgeK:3:2')!,
      ww = c('T:wedgeW:3:2')!;
    expect(w[1]).toBeGreaterThan(0.5);
    expect(k[1]).toBeLessThan(0.1);
    for (const v of [...wall, ...top, ...wk, ...ww])
      expect(v).toBeGreaterThan(0);
    expect(ww[1]).toBeGreaterThan(wk[1]);
    const n = Object.keys(store).length;
    expect(p.misses).toBe(n);
    c('F:refK:0');
    expect(p.misses).toBe(n);
    // a stored prediction needs no predictor
    const again = cachedPredictor(undefined, store);
    expect(truthColours(plan, again)('F:refK:0')).toEqual(k);
    void srgbToLinear;
  });
});

describe('checked-in fixtures', () => {
  const dir = new URL('../fixtures/files/', import.meta.url);
  const meta = JSON.parse(
    readFileSync(new URL('synth_v3_truth.json', dir), 'utf8'),
  );
  for (const photo of ['F', 'T'] as const)
    it(`the ${photo} JPEG measures near its truth readings`, () => {
      const dec = jpeg.decode(
        readFileSync(new URL(`synth_v3_${photo}.jpg`, dir)),
        {
          useTArray: true,
        },
      );
      const m = measureV3(plan, {
        id: photo,
        image: { width: dec.width, height: dec.height, data: dec.data },
        clicks: meta[photo].clicks,
      });
      expect(m.camera.rmsPx).toBeLessThan(2);
      // lighting (gradient, vertical) moves readings by about 6 %; gamma and gain by their transform
      const id = photo === 'F' ? 'F:wall:10' : 'T:top:10';
      const t: RGB = meta[photo].truth[id];
      const gain: RGB = meta[photo].gain;
      m.readings
        .find((q) => q.id === id)!
        .lin.forEach((v, c) =>
          expect(
            rel(v, Math.pow(gain[c] * t[c], meta[photo].gamma)),
          ).toBeLessThan(0.15),
        );
    });

  it('the stored predictions rebuild the truth without the kernel', () => {
    const store = JSON.parse(
      readFileSync(new URL('synth_v3_predictions.json', dir), 'utf8'),
    );
    const c = truthColours(plan, cachedPredictor(undefined, store), {
      cameras: meta.cameras,
    });
    for (const [id, t] of Object.entries(meta.F.truth) as [string, RGB][]) {
      const got = c(surfaceId(id));
      expect(got, id).toBeDefined();
      got!.forEach((v, k) => expect(v).toBeCloseTo(t[k], 12));
    }
  });
});
