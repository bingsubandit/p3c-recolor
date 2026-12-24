// The orientation check of the flat top print, READOUT-FREEZE.md AMENDMENT3. The rehearsal against the old check is
// app/sims/s3b_flat_tops_orientation3.sim.ts.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hexToLin, type RGB } from '../../src/lib/color';
import { BUILTIN_SET } from '../../src/lib/filaments';
import type { Corners } from '../../src/lib/calibration/cardMeasure';
import {
  checkFlatOrientation,
  flatStart,
  orientationPairs,
} from '../../src/lib/calibration/tops/flatOrientation';
import {
  ARMS,
  FLAT_LAYOUT as L,
  checkOrientation,
  combineFlat,
  normaliseFlat,
  readFlatWindows,
  scoreFlat,
  type ArmName,
} from '../../src/lib/calibration/tops/flatReadout';
import {
  armModel,
  type FlatPredictionFile,
} from '../../src/lib/calibration/tops/flatScore';
import {
  clickFlat,
  flatCamera,
  renderFlat,
} from '../../src/lib/calibration/tops/flatSynth';
import type { WindowMeasure } from '../../src/lib/calibration/tops/topsReadout';
import { rng } from '../../src/lib/calibration/tops/topsSynth';

const BLACK: RGB = [0.02, 0.02, 0.02];
const WHITE: RGB = [0.7, 0.7, 0.7];
/** every tile with black at black level: the case the old check cannot tell apart */
const design = (id: string): RGB => {
  const t = L.tiles.find((x) => x.id === id)!;
  if (t.recipe.some(([s]) => s === 4)) return BLACK;
  return t.recipe.reduce(
    (sum, [slot, r]) => {
      const c = hexToLin(BUILTIN_SET.filaments[slot - 1].hex);
      return sum.map((v, i) => v + 0.6 * r * c[i]) as RGB;
    },
    [0, 0, 0] as RGB,
  );
};

const turned = (r: Corners, k: number, mirrored = false) =>
  [0, 1, 2, 3].map((i) => r[(k + (mirrored ? 4 - i : i)) % 4]) as Corners;

describe('orientationPairs', () => {
  it('pairs each pure tile with its half-turn place and the channel that one absorbs', () => {
    expect(orientationPairs()).toEqual([
      { pure: 'r5c3', opposite: 'r2c2', channel: 2 },
      { pure: 'r5c4', opposite: 'r2c1', channel: 2 },
      { pure: 'r6c1', opposite: 'r1c4', channel: 1 },
    ]);
  });
});

describe('checkFlatOrientation', () => {
  it('passes the right start only, also with a sheen that fools the old check', () => {
    for (const [k, turn] of [0, 45, 90, 200, 315].entries()) {
      const rnd = rng(11 + k);
      const cam = flatCamera(L, { turn, width: 900, height: 900 });
      cam.f *= 0.75;
      const image = renderFlat(
        cam,
        {
          tile: design,
          white: WHITE,
          black: BLACK,
          // more light towards one side: a little sheen
          sheen: (fx) => 0.02 * fx,
        },
        rnd,
      );
      const c = clickFlat(cam, rnd, 1);
      for (const mirrored of [false, true])
        for (let s = 0; s < 4; s++)
          expect(
            checkFlatOrientation(image, {
              first: turned(c.first, s, mirrored),
              repeat: turned(c.repeat, s, mirrored),
            }).pass,
            `turn ${turn} start ${s} mirrored ${mirrored}`,
          ).toBe(!mirrored && s === 0);
      for (let s = 0; s < 4; s++)
        expect(flatStart(image, turned(c.first, s))).toBe((4 - s) % 4);
    }
  });

  it('leaves window readings and scores as they were where the old check passed too', () => {
    const preds = JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          '../../../project/test-prints/s3b-flat-tops/predictions.json',
        ),
        'utf8',
      ),
    ) as FlatPredictionFile;
    const truth = (id: string) =>
      preds.arms.card.tiles.find((t) => t.id === id)!.top_ad;
    const reads = [0, 180, 90].map((turn, k) => {
      const rnd = rng(5 + k);
      const cam = flatCamera(L, { turn, width: 900, height: 900 });
      const image = renderFlat(
        cam,
        { tile: truth, white: WHITE, black: BLACK },
        rnd,
      );
      const clicks = clickFlat(cam, rnd, 1);
      expect(checkOrientation(image, clicks).pass).toBe(true);
      const old = readFlatWindows({ id: `p${k}`, image, clicks });
      return {
        old,
        now: { ...old, orientation: checkFlatOrientation(image, clicks) },
      };
    });
    expect(reads.every((r) => r.now.orientation.pass)).toBe(true);
    const score = (which: 'old' | 'now') => {
      const measures = {} as Record<ArmName, Record<string, WindowMeasure>>;
      const windows = ARMS.map((a) => {
        const r = reads.map((x) =>
          normaliseFlat(x[which], preds.arms[a].bases),
        );
        measures[a] = combineFlat(r);
        return r.map((x) => x.windows);
      });
      return {
        windows,
        scores: scoreFlat(measures, preds.arms, armModel(preds.arms.card)),
      };
    };
    expect(score('now')).toStrictEqual(score('old'));
  });
});
