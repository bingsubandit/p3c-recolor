// The automatic marking of the flat top print (READOUT-FREEZE.md, AMENDMENT2) on synthetic photos with known corners.
// The full validation is app/sims/s3b_flat_tops_automark.sim.ts.
import { describe, expect, it } from 'vitest';
import { hexToLin, type RGB } from '../../src/lib/color';
import { BUILTIN_SET } from '../../src/lib/filaments';
import type { Corners } from '../../src/lib/calibration/cardMeasure';
import { autoMark, fitLine } from '../../src/lib/calibration/tops/flatAutoMark';
import {
  cornerError,
  randomScene,
  renderAuto,
} from '../../src/lib/calibration/tops/flatAutoSynth';
import {
  markFlatPhoto,
  yellowMark,
} from '../../src/lib/calibration/tops/flatAutoRun';
import { clicksFromFile } from '../../src/lib/calibration/tops/flatScore';
import { FLAT_LAYOUT } from '../../src/lib/calibration/tops/flatReadout';
import {
  cornersPx,
  flatCamera,
  renderFlat,
} from '../../src/lib/calibration/tops/flatSynth';
import { clickSigma } from '../../src/lib/calibration/tops/topsReadout';
import { rng } from '../../src/lib/calibration/tops/topsSynth';

/** a plate in the filaments' published colours */
function render(seed: number) {
  const cam = flatCamera(FLAT_LAYOUT, { turn: 130 });
  cam.f *= 0.75;
  const tile = (id: string) =>
    FLAT_LAYOUT.tiles
      .find((t) => t.id === id)!
      .recipe.reduce(
        (sum, [slot, r]) => {
          const c = hexToLin(BUILTIN_SET.filaments[slot - 1].hex);
          return sum.map((v, i) => v + r * c[i]) as RGB;
        },
        [0, 0, 0] as RGB,
      );
  const image = renderFlat(
    cam,
    { tile, white: [0.7, 0.7, 0.7], black: [0.02, 0.02, 0.02] },
    rng(seed),
  );
  return { image, corners: cornersPx(cam) };
}

describe('fitLine', () => {
  it('fits any direction and ignores outliers', () => {
    for (const angle of [0, 0.4, Math.PI / 2, 2.5]) {
      const d = [Math.cos(angle), Math.sin(angle)];
      const rnd = rng(3);
      const points = Array.from({ length: 60 }, (_, i) => {
        const off = i % 10 ? 0.1 * (rnd() - 0.5) : 8;
        return { x: 5 + i * d[0] - off * d[1], y: 7 + i * d[1] + off * d[0] };
      });
      const l = fitLine(points);
      expect(Math.abs(l.nx * d[0] + l.ny * d[1])).toBeLessThan(1e-3);
      expect(Math.abs(l.nx * 5 + l.ny * 7 - l.c)).toBeLessThan(0.05);
    }
  });
});

describe('autoMark', () => {
  it('finds the outer corners of turned, blurred, rough, shaded and distorted plates, with its error', () => {
    let made = 0,
      said = 0;
    const n = 6;
    for (let k = 0; k < n; k++) {
      const rnd = rng(40 + k);
      const shot = renderAuto(randomScene(rnd, k), rnd);
      const mark = autoMark(shot.image, shot.lens);
      const e = cornerError(mark.rounds, shot.corners);
      // corners lie within a printed edge's wander (13 px per mm)
      expect(e.worst).toBeLessThan(2);
      made += e.meanSq;
      said +=
        clickSigma({
          first: mark.rounds[0] as Corners,
          repeat: mark.rounds[1] as Corners,
        }).sigmaMean ** 2;
    }
    expect(Math.sqrt(made / said)).toBeLessThan(1.2);
  });

  it('writes a click file the runner reads, confirmed only when told so', () => {
    const shot = render(41);
    const photo = { name: 'a.dng', sha256: 'x' };
    const m = markFlatPhoto(shot.image, undefined, photo, 'test', true);
    const read = clicksFromFile(m.file as never);
    expect(read.problem).toBeUndefined();
    expect(read.clicks!.first[0].x).toBeCloseTo(m.clicks.first[0].x, 2);
    expect(m.report.orientation).toBe(true);
    expect(m.report.oneNumberingPasses).toBe(true);
    // whatever corner the marking started from, the numbering ends on corner 1
    expect(
      Math.hypot(
        m.clicks.first[0].x - shot.corners[0].x,
        m.clicks.first[0].y - shot.corners[0].y,
      ),
    ).toBeLessThan(2);
    expect(m.outlines.length).toBeGreaterThan(0);
    expect(yellowMark(m.clicks)).toHaveLength(3);
    const not = markFlatPhoto(shot.image, undefined, photo, 'test', false);
    expect(clicksFromFile(not.file as never).problem).toBe(
      'the outlines were not confirmed',
    );
  });
});
