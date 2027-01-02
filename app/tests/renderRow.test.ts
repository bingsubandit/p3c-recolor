// The rows of the finder's rendered test set (sims/lib/renderRow.ts), on made-up pictures.
import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { find, judgeRow } from '../sims/lib/renderRow';
import { planCard } from '../src/lib/calibration/card';
import {
  layoutOf,
  type PhotoDetection,
} from '../src/lib/calibration/cardDetectJob';
import type { Corners } from '../src/lib/calibration/cardMeasure';
import { renderCardPhoto } from './helpers/cardPhoto';

const plan = planCard();
const shot = renderCardPhoto(plan);
const image = PNG.sync.read(shot.png);
// all white: every strip is clipped, so no reference is left
const washed = {
  width: image.width,
  height: image.height,
  data: new Uint8ClampedArray(image.data.length).fill(255),
};
const truth = shot.corners.map((c): [number, number] => [c.x, c.y]);
const PX = Math.hypot(truth[1][0] - truth[0][0], truth[1][1] - truth[0][1]);
const pxPerMm = PX / plan.width;

const accepted = (shiftMm = 0): PhotoDetection => ({
  confidence: 1,
  reasons: [],
  corners: shot.corners.map((c) => ({
    x: c.x + shiftMm * pxPerMm,
    y: c.y,
  })) as Corners,
});

const row = (det: PhotoDetection, photo: typeof washed | typeof image) =>
  judgeRow(det, 0, photo, plan, [truth], pxPerMm);

describe('a row of the rendered test set', () => {
  it('records a refused photo in the middle of a scene and reads on', () => {
    const rows = [image, washed, image].map((p) => row(accepted(), p));
    expect(rows.map((r) => r.found)).toEqual([true, true, true]);
    expect(rows[1].colourRefused).toMatch(/^No usable reference/);
    expect(rows[1].fit).toMatchObject({ mm: 0 });
    for (const r of [rows[0], rows[2]]) {
      expect(r.colourRefused).toBeUndefined();
      expect(r.readable).toBeGreaterThan(0);
    }
  });

  it('keeps a wrong outline wrong when the reading refuses it', () => {
    const r = row(accepted(3), washed);
    expect(r.found).toBe(true);
    expect((r.fit as { mm: number }).mm).toBeCloseTo(3);
    expect(r.colourRefused).toMatch(/^No usable reference/);
  });

  it('records corners that form no card as a refusal', () => {
    const det = accepted();
    det.corners = det.corners!.map(() => ({ x: 30, y: 30 })) as Corners;
    expect(row(det, image).colourRefused).toMatch(/do not form a card/);
  });

  it('fails on any other error, in the reading and in the search', () => {
    const broken = { ...washed, data: undefined as never };
    expect(() => row(accepted(), broken)).toThrow(TypeError);
    expect(() => find(broken, layoutOf(plan))).toThrow(TypeError);
  });
});
