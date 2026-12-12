import { describe, expect, it } from 'vitest';
import { candidateRecipes } from '../optimizer';
import { scoreB0 } from './b0';
import { buildHull, caseGeometry } from './diagnostics';
import { generateCase } from './testset';

const cands = candidateRecipes().map((c) => c.lab);
const hull = buildHull(cands);

describe('baseline scorer B0', () => {
  it('scores a flats case with consistent metrics', () => {
    const c = generateCase('A', 1101, 1);
    const g = caseGeometry(c, cands, hull);
    const m = scoreB0(c, g, 4, 1);
    expect(m.paletteSize).toBeGreaterThan(0);
    expect(m.paletteSize).toBeLessThanOrEqual(4);
    expect(m.meanDe).toBeGreaterThanOrEqual(m.reachFloorMean - 1e-9);
    expect(m.gapToFloor).toBeCloseTo(m.meanDe - m.reachFloorMean, 12);
    expect(m.p95De).toBeGreaterThanOrEqual(m.meanDe * 0.5);
    expect(m.wasted).toBeGreaterThanOrEqual(0);
    expect(m.rampOutJump).toBeUndefined();
  });
  it('a ramp reports the continuity of the output and of the input', () => {
    const c = generateCase('A', 1101, 4);
    const m = scoreB0(c, caseGeometry(c, cands, hull), 8, 1);
    expect(m.rampOutJump).toBeGreaterThan(0);
    expect(m.rampInJump).toBeGreaterThan(0);
  });
  it('more palette entries do not raise the error much (N = 24 at most 1 above N = 4)', () => {
    const c = generateCase('A', 1102, 1);
    const g = caseGeometry(c, cands, hull);
    expect(scoreB0(c, g, 24, 0).meanDe).toBeLessThan(
      scoreB0(c, g, 4, 0).meanDe + 1,
    );
  });
});
