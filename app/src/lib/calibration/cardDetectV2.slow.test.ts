// The next card finder on synthetic scenes: what real photos showed.
import { describe, expect, it } from 'vitest';
import { CARD, planCard } from './card';
import { detectCard, runSeedJob } from './cardDetectV2';
import { detectInPhoto, type PhotoDetection } from './cardDetectJob';
import { findSteps, runFind } from './cardFinder';
import type { CardLayout } from './cardDetect';
import { renderScene } from '../../../tests/helpers/cardScene';

const plan = planCard();
const scene = { width: 1200, height: 900, seed: 3 } as const;
const worst = (a: { x: number; y: number }[], b: { x: number; y: number }[]) =>
  Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));
/** the card's own grid cut to `cols` columns and `rows` rows */
const cut = (cols: number, rows: number): CardLayout => {
  const strips = plan.strips.slice(0, cols + 1);
  return { width: strips[cols].u1, height: rows * 10, rows, strips };
};

describe('next card finder', () => {
  it('finds a card seen from 30 degrees above', () => {
    const sc = renderScene(plan, {
      ...scene,
      solid: true,
      pitch: 30,
      size: 0.8,
    });
    const d = detectCard(sc.image, plan);
    expect(d.reasons).toEqual([]);
    expect(worst(d.corners!, sc.corners)).toBeLessThanOrEqual(1);
  }, 120_000);

  it('gives the same result with its coarse searches run elsewhere', () => {
    const sc = renderScene(plan, { ...scene, roll: 12 });
    const seen: number[] = [];
    let done: PhotoDetection | undefined;
    const run = runFind(findSteps(sc.image, plan), {
      progress: (f) => seen.push(f),
      done: (d) => (done = d),
      // as the helpers do: each job copied over, run on its own, handed back in order
      farm: (step) =>
        run.resume(step.jobs!.map((j) => runSeedJob(structuredClone(j)))),
    });
    run.resume();
    const direct = detectCard(sc.image, plan);
    expect(done!.corners).toBeDefined();
    // the app's pixel convention, half a pixel below the detector's
    expect(done!.corners![0].x).toBeCloseTo(direct.corners![0].x - 0.5, 9);
    expect(done!.cov).toEqual(direct.cov);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    // and the pinned finder reads the same card
    expect(
      worst(done!.corners!, detectInPhoto(sc.image, plan).corners!),
    ).toBeLessThan(1);
  }, 240_000);

  it('refuses a plan with fewer columns or rows than the card in the photo', () => {
    const sc = renderScene(plan, { ...scene });
    for (const l of [cut(7, 2), cut(6, 2), cut(8, 1)])
      expect(detectCard(sc.image, l).corners).toBeUndefined();
  }, 240_000);

  it('refuses two whole cards in one photo', () => {
    const sc = renderScene(plan, { ...scene, size: 0.7, cy: 0.25 });
    const other = renderScene(plan, { ...scene, size: 0.6, cy: 0.75 });
    const half = (sc.image.width * sc.image.height * 4) / 2;
    const data = Uint8ClampedArray.from(sc.image.data);
    for (let i = half; i < data.length; i++) data[i] = other.image.data[i];
    const d = detectCard({ ...sc.image, data }, plan);
    expect(d.corners).toBeUndefined();
    expect(d.reasons).toContain('there is a second card in the photo');
  }, 120_000);

  // Fur or cloth behind the card holds edges at about the strips' spacing and can pass for a faint second card: made
  // here from a second card broken up by random blocks, which leaves its strips and no plain patch.
  it('does not take clutter for a second card', () => {
    const sc = renderScene(plan, { ...scene, size: 0.7, cy: 0.65 });
    const other = renderScene(plan, { ...scene, size: 0.45, cy: 0.2 });
    const [tl, tr, br] = other.corners;
    const x0 = Math.round(tl.x) - 4,
      x1 = Math.round(tr.x) + 4,
      y0 = Math.round(tl.y) - 4,
      y1 = Math.round(br.y) + 4;
    const data = Uint8ClampedArray.from(sc.image.data);
    const at = (x: number, y: number) => (y * sc.image.width + x) * 4;
    for (let y = y0; y < y1; y++)
      for (let p = at(x0, y); p < at(x1, y); p++)
        data[p] = other.image.data[p] as number;
    let r = 1;
    const rand = () => (r = (r * 48271) % 2147483647) / 2147483647;
    const block = 4;
    for (let y = y0; y < y1; y += block)
      for (let x = x0; x < x1; x += block) {
        if (rand() >= 0.35) continue;
        const v = Math.floor(rand() * 255);
        for (let j = y; j < Math.min(y1, y + block); j++)
          for (let i = x; i < Math.min(x1, x + block); i++)
            data.fill(v, at(i, j), at(i, j) + 3);
      }
    const d = detectCard({ ...sc.image, data }, plan);
    expect(d.reasons).toEqual([]);
    expect(worst(d.corners!, sc.corners)).toBeLessThanOrEqual(1);
  }, 120_000);

  it('refuses a photo without the card, a card cut off and a card too small', () => {
    const scenes = [
      ...(['paper', 'table', 'busy', 'dark'] as const).map((background) =>
        renderScene(plan, { noCard: true, background, seed: 1 }),
      ),
      renderScene(plan, { size: 0.9, cx: 0.85, seed: 6 }),
      renderScene(plan, { size: 0.08, seed: 7 }),
    ];
    for (const sc of scenes)
      expect(detectCard(sc.image, plan).corners).toBeUndefined();
  }, 280_000);
});

describe('next card finder: which way up under a dark cloth', () => {
  // dark behind the card and its top face in sight: the top face's far edge and the dark look like a face end on a foot
  it('reads the card the right way up or says it cannot tell', () => {
    for (const pitch of [10, 25]) {
      const sc = renderScene(plan, {
        ...scene,
        solid: true,
        pitch,
        size: 0.8,
        background: 'dark',
        topFace: {
          depth: CARD.depth * Math.sin((pitch * Math.PI) / 180),
          k: 1.1,
        },
      });
      // the scene's focal length, 1.2 x its width, as the 35 mm tag would give it
      const f35 = (1.2 * 1200 * Math.hypot(36, 24)) / Math.hypot(1200, 900);
      const d = detectCard(sc.image, plan, { f35 });
      if (d.corners)
        expect(worst(d.corners, sc.corners)).toBeLessThanOrEqual(1.5);
      else
        expect(d.reasons).toContain('which way up the card is cannot be told');
    }
  }, 240_000);
});

describe('next card finder: a photo cropped to one side', () => {
  // the picture's centre is then not the lens's axis; a fit that took it for one would stretch the card's height
  it('finds the card where it is', () => {
    const sc = renderScene(plan, {
      ...scene,
      width: 1600,
      height: 1400,
      pitch: 25,
      size: 0.55,
      cx: 0.35,
      cy: 0.7,
    });
    const width = 1100,
      height = 500,
      x0 = 0,
      y0 = 1400 - 560;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width * 4; x++)
        data[4 * y * width + x] = sc.image.data[
          4 * (y0 + y) * 1600 + x
        ] as number;
    const truth = sc.corners.map((c) => ({ x: c.x - x0, y: c.y - y0 }));
    const f35 = (1.2 * 1600 * Math.hypot(36, 24)) / Math.hypot(1600, 1400);
    const d = detectCard({ width, height, data }, plan, { f35 });
    expect(d.reasons).toEqual([]);
    expect(worst(d.corners!, truth)).toBeLessThanOrEqual(1.5);
  }, 240_000);
});
