import { describe, expect, it } from 'vitest';
import { queueUtilisation, threadUtilisation } from './laneModel';

describe('lane model', () => {
  it('equal photons keep every lane busy in both variants', () => {
    const s = new Array(256).fill(10);
    expect(threadUtilisation(s, 128)).toBeCloseTo(1, 12);
    expect(queueUtilisation(s, 128)).toBeCloseTo(1, 12);
  });
  it('one long photon idles the thread kernel, the queue absorbs it', () => {
    const s = new Array(6400).fill(10);
    s[5] = 500;
    const t = threadUtilisation(s, 64);
    const q = queueUtilisation(s, 6400);
    expect(t).toBeLessThan(0.7);
    expect(q).toBeGreaterThan(0.95);
  });
});
