import { describe, expect, it } from 'vitest';
import { linearToSrgb } from '../../color';
import { project } from './camera';
import { measureV3 } from './measure';
import { buildObservationsV3 } from './observations';
import {
  paperAt,
  paperNormalise,
  referenceMode,
  type PaperCell,
} from './paper';
import {
  cmykwPlan,
  exactClicks,
  regions,
  renderScene,
  sceneCamera,
  type Rgb,
} from './synth';
import type { V3, V3Photo } from './types';

const plan = cmykwPlan();
const PIECE = 0;
const PAPER_R = 0.5;
const enc = (lin: number): number => linearToSrgb(lin) * 255;

/** The true reflectance (relative to the scale the anchor defines) of a region: a fixed hash of its id. */
const hash = (id: string): number => {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
};
const trueLin = (id: string): [number, number, number] => {
  const h = hash(id);
  return [
    0.04 + (h % 90) / 250,
    0.04 + ((h >>> 8) % 90) / 250,
    0.04 + ((h >>> 16) % 90) / 250,
  ];
};
const midX = (q: V3[]): number => q.reduce((s, p) => s + p[0], 0) / q.length;

/** A top view of piece 0 with a left-to-right light falloff `fall` (right end over left end) and a paper strip. */
function scene(fall: number) {
  const { cam, width, height } = sceneCamera(plan, 'T', { piece: PIECE });
  const base = plan.pieces[PIECE].base;
  const gain = (x: number) =>
    1 + (fall - 1) * ((x - base.x0) / (base.x1 - base.x0));
  const ya = base.y1 + 4,
    yb = base.y1 + 14;
  const slices = 240;
  const overlays = Array.from({ length: slices }, (_, i) => {
    const x0 = base.x0 + ((base.x1 - base.x0) * i) / slices;
    const x1 = base.x0 + ((base.x1 - base.x0) * (i + 1)) / slices;
    const g = gain((x0 + x1) / 2);
    return {
      quad: [
        [x0, ya, 0],
        [x1, ya, 0],
        [x1, yb, 0],
        [x0, yb, 0],
      ] as V3[],
      colour: [enc(PAPER_R * g), enc(PAPER_R * g), enc(PAPER_R * g)] as Rgb,
    };
  });
  const image = renderScene(plan, 'T', cam, {
    piece: PIECE,
    width,
    height,
    bg: [200, 200, 200],
    colourOf: (r) => {
      const l = trueLin(r.id);
      const g = gain(midX(r.quad));
      return [enc(l[0] * g), enc(l[1] * g), enc(l[2] * g)] as Rgb;
    },
    overlays,
  });
  const P = (x: number, y: number) => project(cam, [x, y, 0]);
  const photo: V3Photo = {
    id: 'T',
    piece: PIECE,
    image,
    clicks: exactClicks(plan, 'T', cam, PIECE),
    paper: {
      quad: [P(base.x0, ya), P(base.x1, ya), P(base.x1, yb), P(base.x0, yb)],
    },
  };
  return photo;
}

describe('paper normalisation (coupon-A method)', () => {
  const photo = scene(1.8);
  const regs = regions(plan, 'T', 1, PIECE);
  const plain = measureV3(plan, photo);
  const ids = plain.readings.filter(
    (r) => r.n > 0 && regs.some((g) => g.id === r.id),
  );

  it('the raw readings carry the 1.8x falloff', () => {
    const lo = ids.reduce(
      (m, r) => Math.min(m, r.lin[1] / trueLin(r.id)[1]),
      9,
    );
    const hi = ids.reduce(
      (m, r) => Math.max(m, r.lin[1] / trueLin(r.id)[1]),
      0,
    );
    console.log('raw gain spread', hi / lo);
    expect(hi / lo).toBeGreaterThan(1.5);
  });

  it('recovers the true ratios within 1% after the paper division and an anchor scale', () => {
    const anchorId = ids[Math.floor(ids.length / 2)].id;
    const m = measureV3(plan, photo, {
      reference: 'paper',
      anchor: { ids: [anchorId], predicted: trueLin(anchorId) },
    });
    expect(m.normalisation?.mode).toBe('paper');
    console.log('falloff measured', m.normalisation?.falloff);
    expect(m.normalisation!.falloff).toBeGreaterThan(1.6);
    let worst = 0;
    let n = 0;
    for (const r of m.readings) {
      if (!regs.some((g) => g.id === r.id) || !r.n) continue;
      const t = trueLin(r.id);
      for (let c = 0; c < 3; c++)
        worst = Math.max(worst, Math.abs(r.lin[c] / t[c] - 1));
      n++;
    }
    console.log(
      'paper path worst relative error',
      worst,
      'over',
      n,
      'readings',
    );
    expect(n).toBeGreaterThan(10);
    expect(worst).toBeLessThan(0.01);
  });

  it('without an anchor the result is relative to the paper (scale 1)', () => {
    const m = measureV3(plan, photo, { reference: 'paper' });
    expect(m.normalisation!.scale).toEqual([1, 1, 1]);
    const r = m.readings.find((x) => x.id === ids[0].id)!;
    expect(r.lin[1] / (trueLin(r.id)[1] / PAPER_R) - 1).toBeLessThan(0.01);
  });

  it('paper mode needs a marked strip', () => {
    expect(() =>
      measureV3(plan, { ...photo, paper: undefined }, { reference: 'paper' }),
    ).toThrow(/white paper/);
  });

  it('the default (pair) path does not touch the readings', () => {
    expect(plain.normalisation).toBeUndefined();
    expect(measureV3(plan, photo, { reference: 'pair' }).readings).toEqual(
      plain.readings,
    );
  });

  it('observations of a paper-normalised piece use no pin pair', () => {
    const m = measureV3(plan, photo, { reference: 'paper' });
    const { obs } = buildObservationsV3(plan, { T: m });
    expect(obs.length).toBeGreaterThan(0);
    for (const o of obs.filter((x) => x.unit !== undefined))
      expect(o.ref).toBeNull();
    const pair = buildObservationsV3(
      { ...plan, refTranslucent: true },
      { T: plain },
    ).obs;
    expect(pair.some((o) => o.unit !== undefined && o.ref !== null)).toBe(true);
  });
});

describe('paperAt and paperNormalise', () => {
  const cell = (x: number, v: number): PaperCell => ({
    x,
    reading: {
      id: 'p',
      lin: [v, 2 * v, 3 * v],
      n: 9,
      clipFrac: 0,
      crushFrac: 0,
      spread: 0,
    },
  });
  it('interpolates linearly and extends the end slope past the ends', () => {
    const cs = [cell(0, 1), cell(10, 2)];
    expect(paperAt(cs, 5)).toEqual([1.5, 3, 4.5]);
    expect(paperAt(cs, -3)[0]).toBeCloseTo(0.7, 9);
    expect(paperAt(cs, 99)[0]).toBeCloseTo(10.9, 9);
    // a falling trend never goes below zero: held at the end cell
    expect(paperAt([cell(0, 1), cell(10, 0.5)], 40)).toEqual([0.5, 1, 1.5]);
  });
  it('throws without a usable cell', () => {
    expect(() => paperAt([], 0)).toThrow();
    expect(() =>
      paperNormalise({ piece: 0, features: [], readings: [] } as never, []),
    ).toThrow();
  });
});

describe('referenceMode', () => {
  const hex: Record<number, string> = {
    1: '#00AEEF',
    2: '#EC008C',
    3: '#FFF200',
    4: '#101010',
    5: '#F5F5F5',
  };
  it('keeps the pair path for a set with a black and a white', () => {
    expect(referenceMode(plan, (s) => hex[s])).toBe('pair');
  });
  it('falls back to paper when K and W are alike', () => {
    expect(
      referenceMode({ ...plan, refK: 1, refW: 2 }, (s) =>
        s === 1 ? '#808080' : '#909090',
      ),
    ).toBe('paper');
    expect(referenceMode({ ...plan, refK: 1, refW: 1 }, (s) => hex[s])).toBe(
      'paper',
    );
  });
});
