// Slow tier (`npm run test:slow`, own CI job): the full detector accuracy matrix, about 100 s.
// cardDetect.test.ts keeps one small case in the fast tier.
import { describe, expect, it } from 'vitest';
import { CARD_MIXES, planCard, planCardGrid } from './card';
import { pct } from './print';
import { planSwatch } from './swatch';
import { cardHomography, measureCard } from './cardMeasure';
import { fromDetector } from './cardDetectJob';
import { detectCard, type CardDetection } from './cardDetect';
import {
  renderNonCard,
  renderScene,
  SCENE_CELLS,
  upscale,
  type NonCard,
  type SceneOpts,
} from '../../../tests/helpers/cardScene';

const plan = planCard();

/** worst corner error in px; undefined when the detector refused */
function cornerError(
  d: CardDetection,
  truth: { x: number; y: number }[],
): number | undefined {
  if (!d.corners) return undefined;
  return Math.max(
    ...d.corners.map((p, i) => Math.hypot(p.x - truth[i].x, p.y - truth[i].y)),
  );
}

interface Case {
  name: string;
  opts: SceneOpts;
  /** allowed worst corner error, px */
  tol: number;
}

// Back-lit photos (APC_0057, 0059, 0060: the card seen from slightly above with a lamp behind it): beyond the face's
// top edge the top faces of the walls show as a band, lit more or less than the face; the white strips' last
// millimetre glows (the solid top shell behind the wall); the foot and the table shade the face's lower edge.
// The detector must put the card's edges on the face's own edges whatever the band beyond the top does, so the
// cases span the band's brightness from darker than the black strips to 2.5 times the face, its depth, the
// glow and shade, a dark table, blur, a small card, tilt and yaw. Tolerance 1 px like the front-lit cases (1.5 for
// blur 2 px as there); the scenes are not the photos.
const BL_TOP = { depth: 2, k: 1.8 };
const BL_GLOW = { depth: 1, k: 0.2 };
const BL_FOOT = { depth: 1, k: 0.35 };
const BL_ALL: SceneOpts = {
  topFace: BL_TOP,
  shellGlow: BL_GLOW,
  footShade: BL_FOOT,
  cardShade: { k: -0.3 },
};
const BACKLIT_CASES: Case[] = [
  {
    name: 'back-lit: top face 0.15 x the face',
    opts: { topFace: { depth: 2, k: 0.15 }, seed: 13 },
    tol: 1,
  },
  {
    name: 'back-lit: top face 0.6 x the face',
    opts: { topFace: { depth: 2, k: 0.6 } },
    tol: 1,
  },
  {
    name: 'back-lit: top face as bright as the face',
    opts: { topFace: { depth: 2, k: 1 } },
    tol: 1,
  },
  { name: 'back-lit: top face 1.8 x', opts: { topFace: BL_TOP }, tol: 1 },
  {
    name: 'back-lit: top face 2.5 x, foot shade',
    opts: {
      topFace: { depth: 1.5, k: 2.5 },
      footShade: { depth: 1, k: 0.4 },
      seed: 7,
    },
    tol: 1,
  },
  {
    name: 'back-lit: glow and foot shade',
    opts: { shellGlow: BL_GLOW, footShade: BL_FOOT },
    tol: 1,
  },
  { name: 'back-lit: all four', opts: BL_ALL, tol: 1 },
  {
    name: 'back-lit: top face 4 mm deep',
    opts: { topFace: { depth: 4, k: 1.8 }, footShade: BL_FOOT, seed: 9 },
    tol: 1,
  },
  {
    name: 'back-lit: dark table',
    opts: { ...BL_ALL, background: 'dark', seed: 12 },
    tol: 1,
  },
  {
    name: 'back-lit: blur 2 px',
    opts: { ...BL_ALL, blur: 2, seed: 14 },
    tol: 1.5,
  },
  {
    name: 'back-lit: small (card 30 % of width)',
    opts: { ...BL_ALL, size: 0.3, seed: 15 },
    tol: 2,
  },
  {
    name: 'back-lit: pitch 15',
    opts: { ...BL_ALL, pitch: 15, seed: 4 },
    tol: 1,
  },
  {
    name: 'back-lit: pitch -10, dim top, glow',
    opts: {
      topFace: { depth: 2.5, k: 0.8 },
      shellGlow: { depth: 1, k: 0.25 },
      pitch: -10,
      seed: 8,
    },
    tol: 1,
  },
  {
    name: 'back-lit: pitch 20, top face 3.5 mm',
    opts: {
      ...BL_ALL,
      topFace: { depth: 3.5, k: 1.5 },
      pitch: 20,
      seed: 11,
    },
    tol: 1,
  },
  {
    name: 'back-lit: yaw 20 roll 5',
    opts: { ...BL_ALL, yaw: 20, roll: 5, seed: 5 },
    tol: 1,
  },
  {
    name: 'back-lit: noise 3, JPEG q85',
    opts: { ...BL_ALL, noise: 3, jpegQuality: 85, seed: 6 },
    tol: 1,
  },
];

// tolerance: 1 px on clean photos (the goal: strips are 3 mm = 3 to 25 px wide), a little more where noise,
// blur or glare act on the edges
const CASES: Case[] = [
  { name: 'clean', opts: {}, tol: 1 },
  { name: 'roll 30', opts: { roll: 30 }, tol: 1 },
  { name: 'roll 90', opts: { roll: 90, size: 0.55 }, tol: 1 },
  { name: 'roll 135', opts: { roll: 135, size: 0.55 }, tol: 1 },
  { name: 'roll 180 (upside down)', opts: { roll: 180 }, tol: 1 },
  { name: 'roll -45', opts: { roll: -45, size: 0.55 }, tol: 1 },
  { name: 'yaw 25', opts: { yaw: 25 }, tol: 1 },
  { name: 'yaw -25', opts: { yaw: -25 }, tol: 1 },
  { name: 'pitch 25', opts: { pitch: 25 }, tol: 1 },
  { name: 'pitch -25', opts: { pitch: -25 }, tol: 1 },
  {
    name: 'yaw 20 pitch 15 roll 40',
    opts: { yaw: 20, pitch: 15, roll: 40, size: 0.6 },
    tol: 1,
  },
  { name: 'small (card 30 % of width)', opts: { size: 0.3 }, tol: 2 },
  { name: 'large (card 92 % of width)', opts: { size: 0.92 }, tol: 1 },
  { name: 'off-centre', opts: { size: 0.5, cx: 0.3, cy: 0.7 }, tol: 1 },
  // 0.3 over the photo width is about the 26 % per 130 mm row the photo protocol allows for
  { name: 'strong light gradient', opts: { light: 0.3, lightDir: 70 }, tol: 1 },
  {
    name: 'glare on a cell',
    opts: { glare: { u: 37, v: 5, r: 4, k: 0.8 } },
    tol: 1,
  },
  {
    name: 'glare on a black strip',
    opts: { glare: { u: 30.5, v: 10, r: 5, k: 0.9 } },
    tol: 2,
  },
  { name: 'noise 5 levels', opts: { noise: 5 }, tol: 1.5 },
  { name: 'blur 2 px', opts: { blur: 2 }, tol: 1.5 },
  { name: 'JPEG q60', opts: { jpegQuality: 60 }, tol: 1.5 },
  {
    name: 'JPEG q40 + noise 3 + roll 20 + yaw 15',
    opts: { jpegQuality: 40, noise: 3, roll: 20, yaw: 15 },
    tol: 2,
  },
  { name: 'table texture', opts: { background: 'table', roll: 8 }, tol: 1 },
  {
    name: 'busy background (14 objects)',
    opts: { background: 'busy', roll: 12, yaw: 15 },
    tol: 1,
  },
  { name: 'dark table', opts: { background: 'dark' }, tol: 1 },
  { name: 'cell colours shifted', opts: { shift: true, roll: 5 }, tol: 1 },
  ...BACKLIT_CASES,
];

// The cells' colours are the scene's own (tests/helpers/cardScene.ts), not the shipped table's. Both palettes of the
// built-in set run the whole matrix: the detector must not depend on what the cells look like.
const PALETTES = Object.entries(SCENE_CELLS) as [string, readonly string[]][];

// Both suites below run the same scenes: each scene is rendered and detected once, by whichever test asks first.
const detections = new Map<
  string,
  { sc: ReturnType<typeof renderScene>; d: CardDetection; ms: number }
>();
function detectScene(palette: string, cells: readonly string[], c: Case) {
  const key = `${palette}/${c.name}`;
  let r = detections.get(key);
  if (!r) {
    const sc = renderScene(plan, { seed: 3, cells, ...c.opts });
    const t = performance.now();
    const d = detectCard(sc.image, plan);
    r = { sc, d, ms: performance.now() - t };
    detections.set(key, r);
  }
  return r;
}

describe.each(PALETTES)(
  'card detection: synthetic photos (%s cells)',
  (palette, cells) => {
    const rows: string[] = [];
    for (const c of CASES)
      it(c.name, () => {
        const { sc, d, ms } = detectScene(palette, cells, c);
        const err = cornerError(d, sc.corners);
        rows.push(
          `${c.name.padEnd(40)} ${err === undefined ? 'REFUSED ' + d.reasons.join('; ') : err.toFixed(2) + ' px'}  conf ${d.confidence.toFixed(2)}  ${ms.toFixed(0)} ms`,
        );
        expect(
          d.reasons.filter((r) => !r.startsWith('card orientation')),
        ).toEqual([]);
        expect(err).toBeDefined();
        expect(err!).toBeLessThanOrEqual(c.tol);
        // the homography is the card homography of the corners
        const H = cardHomography(plan.width, plan.height, d.corners!)!;
        d.homography!.forEach((v, i) => expect(v).toBeCloseTo(H[i], 6));
        expect(d.confidence).toBeGreaterThan(0.5);
      });
    it('prints the table', () => {
      console.log(
        'card detection, worst corner error vs truth:\n' + rows.join('\n'),
      );
    });
  },
);

// Guard G3 with the detector's own covariance (cardDetect.ts `cov`): every sample window of every case must lie inside
// its patch by more than z u + 2 px, u the 1-sigma position error propagated from the corners' covariance.
describe.each(PALETTES)(
  'card detection: G3 with the detector covariance (%s cells)',
  (palette, cells) => {
    const rows: string[] = [];
    for (const c of CASES)
      it(c.name, () => {
        const { sc, d } = detectScene(palette, cells, c);
        expect(d.cov).toBeDefined();
        const m = measureCard(
          {
            image: sc.image,
            corners: d.corners!.map(fromDetector) as never,
            cornerCov: d.cov,
          },
          plan,
        );
        rows.push(
          `${c.name.padEnd(40)} G3 failed ${m.guards.failedG3}/${m.guards.windows}  max u ${m.guards.maxU.toFixed(2)} px  unreadable ${m.unreadable.size}`,
        );
        expect(m.guards.failedG3).toBe(0);
      });
    it('prints the table', () => {
      console.log('card G3 with the detector covariance:\n' + rows.join('\n'));
    });
  },
);

describe('card detection: orientation', () => {
  it('returns the corners in card orientation whatever the roll', () => {
    for (const roll of [0, 90, 180, 270, 35, 215]) {
      const sc = renderScene(plan, { roll, size: 0.55, seed: 5 });
      const d = detectCard(sc.image, plan);
      expect(cornerError(d, sc.corners)).toBeLessThan(1);
    }
  });
});

// An odd number of columns: black strip at one end, white at the other, so the strips set the orientation.
describe('card detection: odd numbers of columns', () => {
  for (const [rows, cols] of [
    [2, 3],
    [2, 5],
    [2, 7],
    [3, 5],
  ]) {
    const items = Array.from({ length: rows * cols }, (_, i) =>
      pct(...CARD_MIXES[i % CARD_MIXES.length]),
    );
    const odd = planCardGrid(
      [1, 2, 3, 4, 5],
      Array.from({ length: rows }, (_, r) =>
        items.slice(r * cols, (r + 1) * cols),
      ),
      cols,
    );
    for (const roll of [0, 90, 180, 270])
      it(`${rows}x${cols} at roll ${roll}`, () => {
        const sc = renderScene(odd, { roll, size: 0.55, seed: 5 });
        const d = detectCard(sc.image, odd);
        expect(d.reasons).toEqual([]);
        expect(cornerError(d, sc.corners)).toBeLessThan(1.5);
      });
  }
});

describe('card detection: other layouts and sizes', () => {
  it('finds a swatch card with three rows', () => {
    const colors = [1, 2, 3]
      .flatMap((c) =>
        Array.from({ length: 5 }, (_, i) => ({
          slots: [c, 5],
          ratios: [(i + 1) * 0.15, 1 - (i + 1) * 0.15],
        })),
      )
      .map((recipe, i) => ({ id: i + 1, recipe, area: 0.1 }));
    const p3 = planSwatch(colors as never)!.cards[0].plan;
    expect(p3.rows).toBe(3);
    const sc = renderScene(p3, { roll: 20, yaw: 10, size: 0.45, seed: 2 });
    const d = detectCard(sc.image, p3);
    expect(cornerError(d, sc.corners)).toBeLessThan(1.5);
  });
  it('finds a back-lit swatch card with three rows', () => {
    // the rows have a colour change in most columns (colours 1 to 3 over the rows), as the row boundaries need
    const colors = [1, 2, 3]
      .flatMap((c) =>
        Array.from({ length: 5 }, (_, i) => ({
          slots: [c, 5],
          ratios: [(i + 1) * 0.15, 1 - (i + 1) * 0.15],
        })),
      )
      .map((recipe, i) => ({ id: i + 1, recipe, area: 0.1 }));
    const p3 = planSwatch(colors as never)!.cards[0].plan;
    const sc = renderScene(p3, {
      ...BL_ALL,
      roll: 20,
      yaw: 10,
      size: 0.45,
      seed: 2,
    });
    const d = detectCard(sc.image, p3);
    expect(cornerError(d, sc.corners)).toBeLessThan(1.5);
  });
  it('a 12 MP photo is detected accurately', () => {
    const sc = renderScene(plan, {
      width: 2000,
      height: 1500,
      roll: 17,
      yaw: 12,
      size: 0.6,
      background: 'table',
      noise: 2,
      seed: 4,
    });
    const big = upscale(sc.image, 2);
    expect(big.width * big.height).toBeGreaterThanOrEqual(12_000_000);
    detectCard(sc.image, plan); // warm-up (JIT)
    const t = performance.now();
    const d = detectCard(big, plan);
    const ms = performance.now() - t;
    const err = cornerError(
      d,
      sc.corners.map((p) => ({ x: p.x * 2, y: p.y * 2 })),
    );
    console.log(
      `12 MP: ${ms.toFixed(0)} ms, corner error ${err?.toFixed(2)} px`,
    );
    expect(err).toBeLessThan(2);
    // the runtime is not asserted (wall clock on a shared runner is not a correctness test): the
    // bench job reports it (cardDetect.bench.ts, npm run bench:card)
  });
});

describe('card detection: refusal', () => {
  const kinds: NonCard[] = [
    'noise',
    'gradient',
    'stripes',
    'barcode',
    'checker',
    'grid',
    'blocks',
    'paper',
    'table',
  ];
  it('refuses images without a card', () => {
    const out: string[] = [];
    let n = 0,
      accepted = 0;
    for (const k of kinds)
      for (const seed of [1, 2]) {
        const d = detectCard(renderNonCard(k, seed), plan);
        n++;
        if (d.corners) accepted++;
        out.push(`${k}#${seed}: ${d.corners ? 'ACCEPTED' : d.reasons[0]}`);
      }
    for (const bg of ['paper', 'table', 'busy', 'dark'] as const)
      for (const seed of [1]) {
        const sc = renderScene(plan, { noCard: true, background: bg, seed });
        const d = detectCard(sc.image, plan);
        n++;
        if (d.corners) accepted++;
        out.push(
          `scene without card ${bg}#${seed}: ${d.corners ? 'ACCEPTED' : d.reasons[0]}`,
        );
      }
    console.log(`refusal: ${n - accepted} of ${n} refused\n` + out.join('\n'));
    expect(accepted).toBe(0);
  });
  it('refuses a card that is cut off by the photo edge', () => {
    const sc = renderScene(plan, { size: 0.9, cx: 0.85, seed: 6 });
    const d = detectCard(sc.image, plan);
    expect(d.corners).toBeUndefined();
    expect(d.reasons.length).toBeGreaterThan(0);
  });
  it('refuses a card smaller than the minimum', () => {
    const sc = renderScene(plan, { size: 0.08, seed: 7 });
    expect(detectCard(sc.image, plan).corners).toBeUndefined();
  });
});
