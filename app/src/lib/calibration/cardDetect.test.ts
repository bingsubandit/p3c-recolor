// Fast tier: one clean accuracy case and one refusal. The full matrix (rolls, yaw, pitch, glare, noise,
// JPEG, backgrounds, 12 MP, refusals) is cardDetect.slow.test.ts (slow tier).
import { describe, expect, it, vi } from 'vitest';
import { planCard } from './card';
import { cardHomography, measureCard } from './cardMeasure';
import { fromDetector } from './cardDetectJob';
import { detectCard, quadraticMisfit, type CardDetection } from './cardDetect';
import { chi2Upper } from './guards';
import { renderScene } from '../../../tests/helpers/cardScene';

const plan = planCard();

describe('card detection (fast tier)', () => {
  it('finds a clean card within 1 px', () => {
    const sc = renderScene(plan, { seed: 3 });
    const d = detectCard(sc.image, plan);
    expect(d.corners).toBeDefined();
    const err = Math.max(
      ...d.corners!.map((p, i) =>
        Math.hypot(p.x - sc.corners[i].x, p.y - sc.corners[i].y),
      ),
    );
    expect(err).toBeLessThanOrEqual(1);
    const H = cardHomography(plan.width, plan.height, d.corners!)!;
    d.homography!.forEach((v, i) => expect(v).toBeCloseTo(H[i], 6));
    expect(d.confidence).toBeGreaterThan(0.5);
  });
  it("returns the corners' covariance (G3): symmetric, positive, a fraction of a pixel on a clean card, and every window inside its patch", () => {
    const sc = renderScene(plan, { seed: 3 });
    const d = detectCard(sc.image, plan);
    const C = d.cov!;
    expect(C).toHaveLength(8);
    for (let i = 0; i < 8; i++) {
      expect(C[i][i]).toBeGreaterThan(0);
      expect(Math.sqrt(C[i][i])).toBeLessThan(1);
      for (let j = 0; j < 8; j++) expect(C[i][j]).toBeCloseTo(C[j][i], 8);
    }
    const m = measureCard(
      {
        image: sc.image,
        corners: d.corners!.map(fromDetector) as never,
        cornerCov: C,
      },
      plan,
    );
    expect(m.guards.cov).toBe('detector');
    expect(m.guards.failedG3).toBe(0);
    expect(m.guards.maxU).toBeLessThan(1);
  });
  it('refuses a card smaller than the minimum', () => {
    const sc = renderScene(plan, { size: 0.08, seed: 7 });
    expect(detectCard(sc.image, plan).corners).toBeUndefined();
  });
});

describe('card detection: calls do not share state', () => {
  // the detector reuses typed work buffers inside a call; nothing may survive into the next call or reach the caller
  const noMs = (d: CardDetection): unknown => ({
    ...d,
    stats: d.stats && { ...d.stats, ms: 0 },
  });
  it('two detections in a row on different photos equal the same detections on a fresh module', async () => {
    const a = renderScene(plan, { seed: 3, roll: 25, yaw: 10 });
    const b = renderScene(plan, {
      seed: 8,
      size: 0.5,
      cx: 0.4,
      cy: 0.6,
      pitch: -12,
      background: 'table',
    });
    const first = noMs(detectCard(a.image, plan));
    const second = noMs(detectCard(b.image, plan));
    const again = noMs(detectCard(a.image, plan));
    expect(again).toEqual(first);
    for (const [img, want] of [
      [b.image, second],
      [a.image, first],
    ] as const) {
      vi.resetModules();
      const fresh = await import('./cardDetect');
      expect(noMs(fresh.detectCard(img, plan))).toEqual(want);
    }
    expect((first as CardDetection).corners).toBeDefined();
    expect((second as CardDetection).corners).toBeDefined();
    expect(first).not.toEqual(second);
  });
});

describe('card detection: light along the strips', () => {
  const xs = Array.from({ length: 8 }, (_, i) => (i + 0.5) * 0.6);
  const se = xs.map(() => 0.5);
  const limit = chi2Upper(5, 0.05 / 20);
  it('a quadratic leaves no misfit; a step anywhere in the bands does', () => {
    const smooth = xs.map((x) => 200 - 6 * x + 0.8 * x * x);
    expect(quadraticMisfit(xs, smooth, se)).toBeLessThan(1e-6);
    // a 10-level step (5 % of white) between any two bands: the true end or a shadow edge inside the bands
    for (let k = 1; k < xs.length; k++) {
      const step = xs.map((x, i) => 200 - 3 * x + (i < k ? 10 : 0));
      expect(quadraticMisfit(xs, step, se)).toBeGreaterThan(limit);
    }
  });
  it('passes smooth shading of 20 % along the strips; the old 4 % rule refused it', () => {
    const sc = renderScene(plan, { seed: 3, cardShade: { k: -0.2, q: 0.3 } });
    const d = detectCard(sc.image, plan);
    expect(d.reasons).toEqual([]);
    const err = Math.max(
      ...d.corners!.map((p, i) =>
        Math.hypot(p.x - sc.corners[i].x, p.y - sc.corners[i].y),
      ),
    );
    expect(err).toBeLessThanOrEqual(1);
    // and the cells are read: no white strip is refused as unevenly lit
    const m = measureCard(
      {
        image: sc.image,
        corners: d.corners!.map(fromDetector) as never,
        cornerCov: d.cov,
      },
      plan,
    );
    expect([...m.unreadable.values()].join('; ')).not.toMatch(/unevenly lit/);
  });
  it('refuses a shadow edge across every strip near an end', () => {
    const sc = renderScene(plan, { seed: 3, shadow: { v: 3, k: 0.25 } });
    const d = detectCard(sc.image, plan);
    expect(d.corners).toBeUndefined();
    expect(d.reasons.join('; ')).toMatch(/strips change along their length/);
  });
});
