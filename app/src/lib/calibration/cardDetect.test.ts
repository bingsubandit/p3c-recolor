// Fast tier: one clean accuracy case and one refusal. The full matrix (rolls, yaw, pitch, glare, noise,
// JPEG, backgrounds, 12 MP, refusals) is cardDetect.slow.test.ts (slow tier).
import { describe, expect, it } from 'vitest';
import { planCard } from './card';
import { cardHomography } from './cardMeasure';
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
  it('refuses a card smaller than the minimum', () => {
    const sc = renderScene(plan, { size: 0.08, seed: 7 });
    expect(detectCard(sc.image, plan).corners).toBeUndefined();
  });
});
