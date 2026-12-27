// The black at a cell (cardMeasure.ts, job 1 Amendment 7): ln K interpolated between the two black strips that enclose
// it. Synthetic cards with known truth: light added to the card (surface sheen), in linear values. The old reader
// (each cell's own black strip alone) is the pinned copy cardMeasureV2.ts.
import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import { measureCard as measureOwn } from '../benchmark/cardMeasureV2';
import { deltaE00, hexToLin, linToLab, srgbToLinear, type RGB } from '../color';
import { activeSlots } from './print';
import { blackStripCheck } from '../benchmark/job1BlackCheck';
import { planCard, planCardGrid, type CardPlan } from './card';
import {
  blackAt,
  blackVariogram,
  cardHomography,
  cornerCovOf,
  measureCard,
  project,
  type BlackPoint,
  type CardMeasurement,
} from './cardMeasure';
import { SNAPPED_CLICK_SIGMA_PX } from './guards';
import { normalizeLin, W_BLEED, type ImageLike } from './measure';

const LIGHT = 0.82;
const flatLight = { gradientX: 0, gradientY: 0 };
type Veil = (u: number, v: number) => number;

/** A flat-lit synthetic card in linear values, with `veil(u, v)` (card mm) of light added on the card face. */
function scene(plan: CardPlan, veil: Veil) {
  const { png, corners } = renderCardPhoto(plan, flatLight);
  const p = PNG.sync.read(png);
  const H = cardHomography(plan.width, plan.height, corners)!;
  const dataF32 = Float32Array.from(p.data, (v, i) =>
    i % 4 === 3 ? 1 : srgbToLinear(v / 255),
  );
  const seen = new Uint8Array(p.width * p.height);
  for (let v = 0; v < plan.height; v += 0.05)
    for (let u = 0; u < plan.width; u += 0.05) {
      const q = project(H, u, v);
      const i = Math.round(q.y) * p.width + Math.round(q.x);
      if (seen[i]) continue;
      seen[i] = 1;
      const add = veil(u, v);
      for (let c = 0; c < 3; c++) dataF32[i * 4 + c] += add;
    }
  const image: ImageLike = {
    width: p.width,
    height: p.height,
    data: p.data,
    linear: true,
    dataF32,
  };
  return { image, corners, cornerCov: cornerCovOf(SNAPPED_CLICK_SIGMA_PX) };
}

/** dE00 of each cell read against the colour it was rendered from, by cell index. */
function errors(plan: CardPlan, m: CardMeasurement): Map<number, number> {
  const lit = (hex: string, f = 1) =>
    hexToLin(hex).map((c) => c * LIGHT * f) as RGB;
  const strip = (kind: 'black' | 'white') =>
    plan.nubs.find((n) => n.kind === kind)!.hex;
  const lab = (l: RGB) => linToLab(l.map((v) => Math.max(0, v)) as RGB);
  return new Map(
    m.nubs
      .filter((n) => n.index < plan.cells)
      .map((n) => {
        const truth = normalizeLin(lit(plan.nubs[n.index].hex), 'kw', {
          black: lit(strip('black')),
          white: lit(strip('white'), W_BLEED),
          whiteBase: n.whiteBase,
          blackBase: n.blackBase,
        });
        return [n.index, deltaE00(lab(n.lin), lab(truth))];
      }),
  );
}

const rms = (v: number[]) =>
  Math.sqrt(v.reduce((a, x) => a + x * x, 0) / Math.max(1, v.length));

const plan = planCard();
/** the cells beside the two end strips, and all the others */
const ends = plan.nubs
  .slice(0, plan.cells)
  .filter((n) => n.col === 0 || n.col === plan.cols - 1)
  .map((n) => n.index);
const read = (veil: Veil, of = measureCard, p = plan) => {
  const shot = scene(p, veil);
  return of(shot, p);
};
const split = (p: CardPlan, m: CardMeasurement) => {
  const e = errors(p, m);
  return {
    ends: rms(ends.filter((i) => e.has(i)).map((i) => e.get(i)!)),
    rest: rms([...e].filter(([i]) => !ends.includes(i)).map(([, x]) => x)),
  };
};

const width = plan.width;
const end = plan.strips.at(-1)!;
const lobe =
  (mm: number): Veil =>
  (u) =>
    0.04 * Math.exp((u - (width - 1.5)) / mm);
const onStrip =
  (s: { u0: number; u1: number }, a: number): Veil =>
  (u) =>
    u >= s.u0 && u < s.u1 ? a : 0;

describe('blackAt and blackVariogram', () => {
  const k = (u: number, v: number): BlackPoint => ({ u, rgb: [v, v, v] });
  it('interpolates ln K with a Brownian bridge variance', () => {
    const r = blackAt(k(30, 0.04), k(1, 0.01), 8.25, [0.29, 0.29, 0.29]);
    // a quarter of the way from the strip at 1 to the strip at 30
    expect(r.black[0]).toBeCloseTo(0.01 * 4 ** 0.25, 12);
    expect(r.relVar[0]).toBeCloseTo(0.29 * 29 * 0.25 * 0.75, 12);
  });
  it('takes the own strip alone, with the variance of its distance', () => {
    const r = blackAt(k(30, 0.04), undefined, 24, [0.01, 0.02, 0.03]);
    expect(r.black).toEqual([0.04, 0.04, 0.04]);
    expect(r.relVar).toEqual([0.06, 0.12, 0.18]);
    // an own reading without a logarithm
    expect(blackAt(k(30, 0), k(1, 0.01), 24, [0, 0, 0]).black[0]).toBe(0);
  });
  it('gives no variance without a variogram', () => {
    expect(blackVariogram([[k(1, 0.01)], []])).toBeUndefined();
    expect(blackAt(k(30, 0.04), undefined, 24, undefined).relVar).toEqual([
      0, 0, 0,
    ]);
  });
  it('is the mean squared step per mm, a gap counted by its length', () => {
    const f = Math.exp(0.5);
    const v = blackVariogram([
      [k(30, 0.01 * f), k(1, 0.01)],
      [k(1, 0.01), k(59, 0.01 * f)],
    ])!;
    expect(v[0]).toBeCloseTo((0.25 / 29 + 0.25 / 58) / 2, 12);
  });
});

describe('a card under added light', () => {
  const SCENES: [string, Veil][] = [
    ['none', () => 0],
    ['flat veil', () => 0.02],
    ['ramp', (u) => (u / width) * 0.03],
    ['steep lobe at one end', lobe(12)],
    ['wide lobe at one end', lobe(25)],
    ['on the end strip alone', onStrip(end, 0.01)],
  ];
  it.each(SCENES)('reads no worse than the own strip: %s', (_, veil) => {
    const [was, now] = [read(veil, measureOwn), read(veil)];
    // the same cells are read
    expect([...now.unreadable.keys()]).toEqual([...was.unreadable.keys()]);
    const own = split(plan, was);
    const got = split(plan, now);
    // a tenth of a just noticeable difference of rounding
    expect(got.ends).toBeLessThanOrEqual(own.ends + 0.1);
    expect(got.rest).toBeLessThanOrEqual(own.rest + 0.1);
  });

  it('keeps every cell and leaves out a strip that reads too bright', () => {
    const s = plan.strips[2];
    const veil = onStrip(s, 0.3);
    const got = read(veil);
    const own = read(veil, measureOwn);
    expect([...got.unreadable.keys()]).toEqual([...own.unreadable.keys()]);
    // strip 2 is the other black strip of columns 0 and 3: they take their own strip alone
    const at = (m: CardMeasurement, i: number) =>
      m.nubs.find((n) => n.index === i)!;
    const alone = plan.nubs
      .slice(0, plan.cells)
      .filter((n) => n.col === 0 || n.col === 3);
    expect(alone.length).toBe(2 * plan.rows);
    for (const { index } of alone)
      expect(at(got, index).refK).toEqual(at(own, index).refK);
  });

  it('states a larger error where the strips differ', () => {
    const calm = read(() => 0.02);
    const steep = read(lobe(12));
    const se = (m: CardMeasurement) =>
      m.nubs.find((n) => n.index === ends[1])!.relSe![0];
    expect(se(steep)).toBeGreaterThan(se(calm));
  });
});

describe('the report on the black reference', () => {
  it('predicts each inner black strip from its two neighbours', () => {
    const calm = blackStripCheck(
      scene(plan, () => 0.02),
      plan,
    );
    // three inner strips on two rows
    expect(calm.n).toBe(6);
    expect(calm.rms).toBeLessThan(0.05);
    const lit = blackStripCheck(
      scene(plan, onStrip(plan.strips[4], 0.02)),
      plan,
    );
    expect(lit.rms).toBeGreaterThan(calm.rms);
    expect(lit.stated).toBeGreaterThan(calm.stated);
  });
});

describe('small cards', () => {
  const item = (i: number) => ({
    recipe: plan.nubs[i].recipe,
    usedBy: [],
    role: plan.nubs[i].role,
  });
  it.each([1, 2, 3])('%i column(s): every cell is read', (cols) => {
    const p = planCardGrid(
      activeSlots(),
      [Array.from({ length: cols }, (_, i) => item(i))],
      cols,
    );
    const got = read(() => 0.02, measureCard, p);
    const own = read(() => 0.02, measureOwn, p);
    const e = errors(p, got);
    expect(e.size).toBe(p.cells);
    expect(Math.max(...e.values())).toBeLessThan(1);
    // one black strip: nothing to interpolate and no variogram, so the reading is the own-strip reading
    if (cols === 1) {
      expect(got.nubs[0].lin).toEqual(own.nubs[0].lin);
      expect(got.nubs[0].relSe).toEqual(own.nubs[0].relSe);
    }
  });
});
