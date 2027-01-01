// The white of the card reading (cardMeasure.ts): a white strip is judged on the row windows that are read, the
// white at a cell comes from the strips around it, and its own variance is part of the cell's standard error. Synthetic photos and synthetic strip readings only.
import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { linearToSrgb, srgbToLinear } from '../color';
import { mulberry32 } from '../rng';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import { planCard } from './card';
import { CARD } from './cardGeometry';
import {
  cardHomography,
  cornerCovOf,
  measureCard,
  project,
  readWin,
  stripWin,
  whiteAt,
  whiteRelVar,
  whiteWeights,
  type Corners,
  type WhitePoint,
} from './cardMeasure';
import { homogeneity, SNAPPED_CLICK_SIGMA_PX } from './guards';
import type { ImageLike } from './measure';

const plan = planCard();
const cornerCov = cornerCovOf(SNAPPED_CLICK_SIGMA_PX);
const whites = plan.strips
  .map((s, i) => ({ s, i }))
  .filter(({ s }) => s.kind === 'white');

/** A synthetic card photo whose linear values are multiplied by `f(u, v)` (card mm) inside the card face. */
function photo(f: (u: number, v: number) => number): {
  image: ImageLike;
  corners: Corners;
} {
  const { png, corners } = renderCardPhoto(plan);
  const p = PNG.sync.read(png);
  const H = cardHomography(plan.width, plan.height, corners)!;
  // the factor is set on a fine grid of card points and applied to the pixel each lands on
  const seen = new Uint8Array(p.width * p.height);
  for (let v = 0; v < plan.height; v += 0.05)
    for (let u = 0; u < plan.width; u += 0.05) {
      const q = project(H, u, v);
      const x = Math.round(q.x),
        y = Math.round(q.y);
      if (seen[y * p.width + x]) continue;
      seen[y * p.width + x] = 1;
      const i = (y * p.width + x) * 4;
      for (let c = 0; c < 3; c++)
        p.data[i + c] = Math.round(
          255 * linearToSrgb(srgbToLinear(p.data[i + c] / 255) * f(u, v)),
        );
    }
  return {
    image: { width: p.width, height: p.height, data: p.data },
    corners,
  };
}

/** a dark patch on one strip between the two rows' measuring windows (v 6.5 to 13.5 mm are read by no cell) */
const between =
  (strips: number[]) =>
  (u: number, v: number) =>
    strips.some((i) => u >= plan.strips[i].u0 && u < plan.strips[i].u1) &&
    v > 6.8 &&
    v < 10.2
      ? 0.5
      : 1;

const fullFails = (
  shot: ReturnType<typeof photo>,
  strip: number,
  windows: number,
) => {
  const H = cardHomography(plan.width, plan.height, shot.corners)!;
  const r = readWin(
    shot.image,
    H,
    stripWin(plan.strips[strip], CARD.patch / 2, plan.height - CARD.patch / 2),
  );
  return !homogeneity(r.luma, windows, r.pxPerSample, r.lumaLsb).pass;
};

const whiteOf = (shot: ReturnType<typeof photo>) => {
  const m = measureCard({ ...shot, cornerCov }, plan);
  return {
    m,
    w: m.nubs.filter((n) => n.index < plan.cells).map((n) => n.refW![1]),
  };
};

describe('card white line: strips judged on the windows that are read', () => {
  const clean = whiteOf(photo(() => 1));

  it('a shadow at the foot, below both rows of windows, changes nothing', () => {
    // the light falls steeply near the foot: half at the foot's edge, back to full 2 mm above the lower windows
    const shot = photo((_, v) =>
      v > 17.5 ? 1 - (0.5 * (v - 17.5)) / (plan.height - 17.5) : 1,
    );
    const shaded = whiteOf(shot);
    expect([...shaded.m.unreadable]).toEqual([...clean.m.unreadable]);
    shaded.w.forEach((w, k) => expect(w).toBeCloseTo(clean.w[k], 3));
  });

  it('strips 1 and 3 flawed between the rows are still read: the white keeps all four', () => {
    const flawed = [whites[0].i, whites[2].i];
    const shot = photo(between(flawed));
    // the reader of card-rel-v1 dropped both: their full-height windows fail the edge guard
    for (const i of flawed)
      expect(fullFails(shot, i, clean.m.guards.windows)).toBe(true);
    const r = whiteOf(shot);
    expect([...r.m.unreadable]).toEqual([]);
    r.w.forEach((w, k) => expect(w).toBeCloseTo(clean.w[k], 3));
  });

  it('a strip flawed inside one row window loses the cells beside it in that row only', () => {
    const { s, i } = whites[1];
    // a step across the strip's window in the upper row
    const shot = photo((u, v) =>
      u >= (s.u0 + s.u1) / 2 && u < s.u1 && v > 3 && v < 7 ? 0.5 : 1,
    );
    const { m } = whiteOf(shot);
    const beside = plan.nubs
      .filter((n) => n.index < plan.cells && n.row === 0)
      .filter((n) => n.col === i - 1 || n.col === i)
      .map((n) => n.index);
    expect([...m.unreadable.keys()]).toEqual(beside);
  });

  it('a lamp gradient along the card leaves the cells as they were', () => {
    // the light falls by 24 % from one end of the card to the other
    const lamp = whiteOf(photo((u) => 1 - 0.002 * u));
    expect([...lamp.m.unreadable]).toEqual([]);
    const a = clean.m.nubs.filter((n) => n.index < plan.cells);
    for (const [k, n] of lamp.m.nubs
      .filter((n) => n.index < plan.cells)
      .entries())
      expect(n.rel![1]).toBeCloseTo(a[k].rel![1], 2);
  });

  it('a reflection on one white strip leaves the cells away from it as they were', () => {
    const { s, i } = whites[0];
    const lit = whiteOf(photo((u) => (u >= s.u0 && u < s.u1 ? 1.15 : 1)));
    const next = (whites[1].s.u0 + whites[1].s.u1) / 2;
    let away = 0;
    plan.nubs
      .filter((n) => n.index < plan.cells)
      .forEach((n, k) => {
        if ((n.u0 + n.u1) / 2 < next || n.col === i - 1 || n.col === i) return;
        away++;
        expect(lit.w[k]).toBeCloseTo(clean.w[k], 3);
      });
    expect(away).toBeGreaterThan(0);
  });

  it('a black strip over the limit widens the error of cells away from it', () => {
    const { s } = { s: plan.strips[0] };
    // lit to well over MAX_NUB_BLACK: not subtracted anywhere, but counted in the black's error
    const lit = whiteOf(photo((u) => (u >= s.u0 && u < s.u1 ? 12 : 1)));
    const far = plan.nubs.filter((n) => n.index < plan.cells && n.col >= 2);
    for (const { index } of far) {
      const at = (m: typeof lit.m) => m.nubs.find((n) => n.index === index)!;
      expect(at(lit.m).refK).toEqual(at(clean.m).refK);
      expect(at(lit.m).relSe![1]).toBeGreaterThan(at(clean.m).relSe![1]);
    }
    expect(far.length).toBeGreaterThan(0);
  });

  it("the cell's standard error holds the white's variance", () => {
    // strips off a straight line by +-3 %: their differences from their neighbours' line are not zero, every cell's relSe grows
    const off = photo((u) => {
      const k = whites.findIndex(({ s }) => u >= s.u0 && u < s.u1);
      return k < 0 ? 1 : [0.97, 1, 1, 0.97][k];
    });
    const a = clean.m.nubs.filter((n) => n.index < plan.cells);
    const b = whiteOf(off).m.nubs.filter((n) => n.index < plan.cells);
    for (const [k, n] of b.entries()) {
      expect(n.relSe![1]).toBeGreaterThan(a[k].relSe![1]);
      expect(n.se![1]).toBeGreaterThan(a[k].se![1]);
    }
  });
});

describe('whiteRelVar against synthetic truth', () => {
  const us = [16, 45, 74, 103];
  // the model's own data: a gradient, a field with a linear variogram (independent steps, variance sigma^2 per mm)
  // and the strips' sampling error
  const sigma = 0.003,
    noise = 0.004,
    drift = -0.0004;
  const rng = mulberry32(7);
  const gauss = () =>
    Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

  /** one row: its strips and the true white at `at` */
  const row = (at: number) => {
    const xs = [...new Set([...us, at])].sort((a, b) => a - b);
    let field = 0,
      last = xs[0];
    const truth = new Map(
      xs.map((u) => {
        field += sigma * Math.sqrt(u - last) * gauss();
        last = u;
        return [u, Math.exp(drift * u + field)];
      }),
    );
    const pts: WhitePoint[] = us.map((u) => {
      const y = truth.get(u)! * (1 + noise * gauss());
      return { u, rgb: [y, y, y], relErr: noise };
    });
    return { pts, truth: truth.get(at)! };
  };

  it('its mean equals the error variance of the white between the strips and beyond them', () => {
    const N = 20000;
    const seen: number[] = [];
    for (const at of [8, 59.5, 111]) {
      let empirical = 0,
        predicted = 0;
      for (let t = 0; t < N; t++) {
        const rows = [row(at), row(at)];
        const est = whiteAt(
          rows[0].pts.map((p) => ({ u: p.u, y: p.rgb[0] })),
          at,
        );
        empirical += (est / rows[0].truth - 1) ** 2 / N;
        predicted +=
          whiteRelVar(
            rows.map((r) => r.pts),
            rows[0].pts,
            at,
          )[0] / N;
      }
      // sigma^2 is not let below 0, which raises its mean a little
      expect(predicted / empirical).toBeGreaterThan(0.93);
      expect(predicted / empirical).toBeLessThan(1.07);
      seen.push(empirical);
    }
    // and beyond the ends the error is the larger one
    expect(seen[0]).toBeGreaterThan(sigma ** 2 * 7.25);
    expect(seen[2]).toBeGreaterThan(sigma ** 2 * 7.25);
  });

  it('two strips leave no difference to judge: only the sampling error is carried through', () => {
    const rows: WhitePoint[][] = [
      [
        { u: 16, rgb: [0.5, 0.5, 0.5], relErr: 0.01 },
        { u: 45, rgb: [0.6, 0.6, 0.6], relErr: 0.01 },
      ],
    ];
    const w = whiteWeights(rows[0], 103);
    expect(whiteRelVar(rows, rows[0], 103)[0]).toBeCloseTo(
      1e-4 * (w[0] ** 2 + w[1] ** 2),
      12,
    );
    // beyond the strips the carried-through error is larger than between them
    expect(whiteRelVar(rows, rows[0], 103)[0]).toBeGreaterThan(
      whiteRelVar(rows, rows[0], 30)[0],
    );
  });
});
