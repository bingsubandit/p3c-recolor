// The pixel-convention conversion and the worker message protocol of the card detector (unit tier: one small
// 1200 x 420 synthetic photo, no worker). The heavy detection cases are cardDetect.slow.test.ts.
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { planCard } from './card';
import { cardHomography } from './cardMeasure';
import { detectCard } from './cardDetect';
import {
  detectInPhoto,
  fromDetector,
  handleDetectRequest,
  layoutOf,
  plainReason,
  refusalMessage,
  toDetector,
  type DetectRequest,
} from './cardDetectJob';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';

const plan = planCard();
const { png, corners } = renderCardPhoto(plan);
const dec = PNG.sync.read(png);
const photo = { width: dec.width, height: dec.height, data: dec.data };
const err = (a: { x: number; y: number }[], b: { x: number; y: number }[]) =>
  Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));

describe('card detector pixel convention', () => {
  it('converts by exactly half a pixel and back', () => {
    expect(fromDetector({ x: 10.5, y: 20.5 })).toEqual({ x: 10, y: 20 });
    expect(toDetector({ x: 10, y: 20 })).toEqual({ x: 10.5, y: 20.5 });
    const p = { x: 123.37, y: 4.9 };
    const q = fromDetector(toDetector(p));
    expect(q.x).toBeCloseTo(p.x, 12);
    expect(q.y).toBeCloseTo(p.y, 12);
  });

  it('finds the corners of renderCardPhoto (pixel centres at integers) within 0.5 px, in the app convention', () => {
    const d = detectInPhoto(photo, plan);
    expect(d.corners).toBeDefined();
    // the same image through the raw detector is half a pixel further out per axis, which is what the conversion removes
    const raw = detectCard(photo, plan).corners!;
    expect(err(raw, corners)).toBeGreaterThan(0.6);
    expect(err(d.corners!, corners)).toBeLessThan(0.5);
    const H = cardHomography(plan.width, plan.height, d.corners!)!;
    d.homography!.forEach((v, i) => expect(v).toBeCloseTo(H[i], 9));
  });

  it('re-aligns from corners given in the app convention (the same answer from 4 px off)', () => {
    const off = corners.map((p, i) => ({
      x: p.x + [4, -4, 3, -3][i],
      y: p.y + [-3, 4, -4, 3][i],
    })) as typeof corners;
    const d = detectInPhoto(photo, plan, off);
    expect(d.corners).toBeDefined();
    expect(err(d.corners!, corners)).toBeLessThan(0.5);
  });
});

describe('card detector worker protocol', () => {
  const req: DetectRequest = { id: 7, photo, layout: layoutOf(plan) };
  it('answers with the request id and a detection in the app convention', () => {
    const r = handleDetectRequest(req);
    expect(r.id).toBe(7);
    expect(r.ok).toBe(true);
    if (r.ok) expect(err(r.detection.corners!, corners)).toBeLessThan(0.5);
  });
  it('carries only plain data (it can be structured-cloned)', () => {
    const r = handleDetectRequest(req);
    expect(() => structuredClone(r)).not.toThrow();
    expect(() => structuredClone(req)).not.toThrow();
    expect(Object.keys(req.layout).sort()).toEqual([
      'height',
      'rows',
      'strips',
      'width',
    ]);
  });
  it('answers a refusal with reasons and no corners', () => {
    const blank = {
      width: 300,
      height: 200,
      data: new Uint8ClampedArray(300 * 200 * 4).fill(128),
    };
    const r = handleDetectRequest({ ...req, id: 8, photo: blank });
    expect(r.id).toBe(8);
    expect(r.ok && r.detection.corners).toBeFalsy();
    expect(r.ok && r.detection.reasons.length).toBeGreaterThan(0);
  });
  it('answers an error instead of throwing', () => {
    const r = handleDetectRequest({ ...req, id: 9, photo: undefined as never });
    expect(r).toMatchObject({ id: 9, ok: false });
  });
});

describe('refusal in plain language', () => {
  it('translates the detector reasons', () => {
    expect(plainReason('the card reaches past the edge of the photo')).toBe(
      'part of it is outside the photo',
    );
    expect(
      refusalMessage(['the card reaches past the edge of the photo']),
    ).toBe("Couldn't find the card: part of it is outside the photo.");
    expect(refusalMessage(['no straight edges in the photo'])).toMatch(
      /^Couldn't find the card: no clear/,
    );
  });
  it('passes an unknown reason on and survives an empty list', () => {
    expect(refusalMessage(['something new'])).toBe(
      "Couldn't find the card: something new.",
    );
    expect(refusalMessage([])).toBe("Couldn't find the card.");
  });
  it('does not repeat a reason', () => {
    expect(refusalMessage(['photo too small', 'photo too small'])).toBe(
      "Couldn't find the card: the photo is too small.",
    );
  });
});
