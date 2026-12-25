// Which way round the see-through faces were marked (registration Amendment 1), on synthetic sessions: a rightly
// marked session passes every check, and a half turn, a mirrored order, a quarter turn or swapped boards do not.
import { describe, expect, it } from 'vitest';
import {
  defaultRig,
  materialsOf,
  predictPiece,
  transmissionAt,
} from '../../src/lib/benchmark/s3cModel';
import { PIECES } from '../../src/lib/benchmark/s3cPlate';
import {
  FACES,
  checkOrientation,
  drawBelief,
  turned,
} from '../../src/lib/calibration/s3c/s3cOrientation';
import type { PlateManifest } from '../../src/lib/calibration/s3c/s3cPlateReadout';
import { plateSession } from '../../src/lib/calibration/s3c/s3cPlateSynth';
import type { Corners } from '../../src/lib/calibration/cardMeasure';
import type { FaceClicks } from '../../src/lib/calibration/tops/topsReadout';
import type { RGB } from '../../src/lib/color';
import { estimate } from '../../sims/lib/s3cPlateSteps';

const e = estimate();
const RD: RGB = [0.72, 0.7, 0.66];
const mats = materialsOf({ muaClear: 0.04, musClear: 0.45, tint: 1 }, e.hex, {
  cyan: e.today.cyan,
  white: e.today.white,
});
const all = new Map(
  PIECES.map((p) => [p.id, predictPiece(mats, p, defaultRig('S1', e.ri))]),
);
const truth = {
  refl: (id: string, over: 'K' | 'W') => all.get(id)![over],
  T: (id: string) => transmissionAt(all.get(id)!.T, RD),
  rd: RD,
};

const mirrored = (c: FaceClicks, order: number[]): FaceClicks => {
  const r = (p: Corners) => order.map((i) => p[i]) as Corners;
  return { first: r(c.first), repeat: r(c.repeat) };
};
const WRONG: Record<string, (c: FaceClicks) => FaceClicks> = {
  'half turn': (c) => turned(c, 2),
  'mirrored left to right': (c) => mirrored(c, [1, 0, 3, 2]),
  'mirrored top to bottom': (c) => mirrored(c, [3, 2, 1, 0]),
  'quarter turn': (c) => turned(c, 1),
  'three quarter turn': (c) => turned(c, 3),
};

describe('which way round the see-through faces were marked', () => {
  const sessions = [1, 2, 3].map((seed) =>
    plateSession(truth, { seed, noise: 0.004, clickSigma: 1, gradient: 0.25 }),
  );
  const run = (i: number, m: PlateManifest = sessions[i].manifest) =>
    checkOrientation(m, (p) => sessions[i].images.get(p.id)!);

  it('passes rightly marked sessions', () => {
    for (let i = 0; i < sessions.length; i++) {
      const checks = run(i);
      // 4 front photos of 2 faces, the lamp photo's 3, two frames with pieces, three against photo 6
      expect(checks).toHaveLength(16);
      expect(checks.filter((c) => !c.pass)).toEqual([]);
    }
  }, 120_000);

  it.each(Object.keys(WRONG))(
    'fails every face marked with a %s',
    (name) => {
      for (let i = 0; i < sessions.length; i++) {
        const m = structuredClone(sessions[i].manifest);
        // photo 6 keeps its corners: the empty and dark frames are compared with them
        for (const p of m.photos)
          if (p.id !== '6-on')
            for (const face of Object.keys(p.clicks))
              p.clicks[face] = WRONG[name](p.clicks[face]);
        const passed = run(i, m).filter(
          (c) => c.pass && c.photo !== '6-on' && c.face !== 'grey',
        );
        expect(passed).toEqual([]);
      }
    },
    120_000,
  );

  it('fails photo 6 marked a half turn or mirrored, and swapped boards', () => {
    for (const name of ['half turn', 'mirrored left to right']) {
      const m = structuredClone(sessions[0].manifest);
      const six = m.photos.find((p) => p.id === '6-on')!;
      six.clicks.mask = WRONG[name](six.clicks.mask);
      expect(run(0, m).some((c) => c.photo === '6-on' && !c.pass)).toBe(true);
    }
    const m = structuredClone(sessions[0].manifest);
    const one = m.photos[0];
    one.clicks = {
      ...one.clicks,
      'board:K': one.clicks['board:W'],
      'board:W': one.clicks['board:K'],
    };
    expect(run(0, m).filter((c) => c.photo === one.id && !c.pass)).toHaveLength(
      2,
    );
  }, 120_000);

  it('draws the believed numbers on the face', () => {
    const { manifest, images } = sessions[0];
    const img = images.get('9-lamp')!;
    for (const face of Object.keys(FACES) as (keyof typeof FACES)[]) {
      const rgb = new Uint8Array(3 * img.width * img.height);
      drawBelief(
        rgb,
        img.width,
        img.height,
        face,
        manifest.photos.at(-1)!.clicks[face],
      );
      expect(rgb.some((v) => v === 255)).toBe(true);
    }
  });
});
