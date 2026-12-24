import { describe, expect, it } from 'vitest';
import {
  CONDITIONS,
  LAYOUTS,
  runComparison,
} from '../../scripts/pin_layout_comparison';

describe('pin layout comparison harness', () => {
  it('runs on a small image and reports small errors for a clean render', async () => {
    const res = await runComparison({
      layouts: LAYOUTS.slice(0, 2),
      conditions: [CONDITIONS[0], CONDITIONS[2]],
      seeds: 1,
      width: 600,
      photons: 600,
    });
    expect(res).toHaveLength(4);
    const clean = res.filter((r) => r.condition === 'clean');
    for (const r of clean) expect(r.all.median).toBeLessThan(2);
    // the pairs layout makes a piece longer, so its photo has fewer pixels per patch
    // (9 units a piece, as on the wide-pins plate)
    expect(clean[1].pieceMm).toBeGreaterThan(clean[0].pieceMm);
    expect(clean[1].pieceMm).toBeLessThanOrEqual(130);
    expect(clean[1].pixels.unit).toBeLessThan(clean[0].pixels.unit);
  }, 120000);
});
