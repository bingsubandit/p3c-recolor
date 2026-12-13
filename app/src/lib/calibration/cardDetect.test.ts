// Fast tier: one clean accuracy case and one refusal. The full matrix (rolls, yaw, pitch, glare, noise,
// JPEG, backgrounds, 12 MP, refusals) is cardDetect.slow.test.ts (slow tier).
import { describe, expect, it } from 'vitest';
import { planCard } from './card';
import { cardHomography, measureCard } from './cardMeasure';
import { fromDetector } from './cardDetectJob';
import { detectCard } from './cardDetect';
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
