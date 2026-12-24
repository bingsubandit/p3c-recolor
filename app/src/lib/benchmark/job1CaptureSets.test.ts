import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { detectCard } from '../calibration/cardDetect';
import { detectInPhoto, layoutOf } from '../calibration/cardDetectJob';
import { planCard } from '../calibration/card';
import {
  clothPhotos,
  decodePng,
  registryText,
  syntheticCloth1,
} from '../../../tests/helpers/cloth1';
import { buildCloth1, clothDetect, turnUpright } from './cloth1';
import { decodeDngPhoto } from './intake';
import { job1CaptureSets } from './job1CaptureSets';
import { freeze, type Predictions } from './job1Analysis';
import type { RGB } from '../color';

const ROOT = resolve(__dirname, '../../../..');
const targetsText = readFileSync(
  resolve(ROOT, 'data/benchmark/production/targets/dec13/targets-v2.json'),
  'utf8',
);
const dec13 = ['0056', '0057', '0059', '0060'].map((n) =>
  resolve(ROOT, `data/photos/APC_${n}.dng`),
);
const present = dec13.every((f) => existsSync(f) && statSync(f).size > 1e6);

describe('the capture sets of job 1: two existing pairs and cloth1', () => {
  let text: string;
  beforeAll(() => {
    text = syntheticCloth1();
  }, 600_000);

  it('gives pairA, pairB, cloth1, each with 16 cells and photo hashes', () => {
    const sets = job1CaptureSets(text, targetsText);
    expect(sets.map((s) => s.id)).toEqual(['pairA', 'pairB', 'cloth1']);
    for (const s of sets) {
      expect(s.readings.map((r) => r.index)).toEqual([...Array(16).keys()]);
      for (const p of s.photos) expect(p.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(sets[0].photos.map((p) => p.name)).toEqual([
      'APC_0056.dng',
      'APC_0060.dng',
    ]);
    expect(sets[1].photos.map((p) => p.name)).toEqual([
      'APC_0057.dng',
      'APC_0059.dng',
    ]);
    expect(sets[2].photos).toHaveLength(2);
  });

  it('falls back to the two pairs when cloth1 does not read all 16 cells', () => {
    const c = JSON.parse(text);
    c.cells.pop();
    expect(
      job1CaptureSets(JSON.stringify(c), targetsText).map((s) => s.id),
    ).toEqual(['pairA', 'pairB']);
  });

  it('a photo judged off the card is refused, and the others still count', () => {
    const c = buildCloth1(clothPhotos(), {
      registryText: registryText(),
      decode: decodePng,
      offCard: ['APC_0061.dng'],
    });
    expect(c.photos.map((p) => p.status)).toEqual(['refused', 'accepted']);
    expect(c.counts).toBe(true);
    expect(c.cells.every((x) => x.n === 1)).toBe(true);
  }, 300_000);

  it('refuses unregistered inputs', () => {
    expect(() => job1CaptureSets(text, `${targetsText} `)).toThrow(
      /frozen targets-v2/,
    );
    const edit = (f: (c: any) => void) => {
      const c = JSON.parse(text);
      f(c);
      return () => job1CaptureSets(JSON.stringify(c), targetsText);
    };
    expect(edit((c) => (c.pieceId = 'another-card'))).toThrow(/card-2026/);
    expect(edit((c) => (c.detectorVersion = 'x'))).toThrow(/another detector/);
    expect(edit((c) => (c.photos[0].name = 'IMG_1.dng'))).toThrow(
      /unregistered/,
    );
    expect(() =>
      buildCloth1([{ name: 'APC_0070.dng', bytes: new Uint8Array(1) }], {
        registryText: registryText(),
      }),
    ).toThrow(/registered/);
  });

  it('the half-turn correction: a card returned turned comes back upright, with its covariance', () => {
    const plan = layoutOf(planCard());
    const { image } = decodePng(clothPhotos(1)[0].bytes);
    const good = detectInPhoto(image, plan);
    const perm = [2, 3, 0, 1];
    const at = (i: number) => 2 * perm[i >> 1] + (i & 1);
    const bad = {
      ...good,
      corners: perm.map((i) => good.corners![i]) as never,
      cov: good.cov!.map((_, r) =>
        good.cov!.map((__, c) => good.cov![at(r)][at(c)]),
      ),
    };
    const back = turnUpright(bad, plan);
    expect(back.corners).toEqual(good.corners);
    expect(back.cov).toEqual(good.cov);
    expect(turnUpright(good, plan)).toBe(good);
    expect(detectCard(image, plan).corners).toBeDefined();
  });

  // skipped when the DNGs are Git LFS pointer files
  it.skipIf(!present)(
    'leaves the four accepted Dec 13 photos bit-identical',
    () => {
      const plan = layoutOf(planCard());
      for (const f of dec13) {
        const { image } = decodeDngPhoto(new Uint8Array(readFileSync(f)));
        expect(clothDetect(image, plan)).toEqual(
          expect.objectContaining({
            ...detectInPhoto(image, plan),
            stats: expect.anything(),
          }),
        );
      }
    },
    600_000,
  );
});

describe('job 1 analysis with three and with two capture sets', () => {
  it.each([3, 2])('freezes spread and power with k = %i', (k) => {
    const preds: Predictions = Array.from({ length: k }, (_, s) =>
      Array.from({ length: 5 }, (_, z) =>
        Array.from({ length: 28 }, (_, r): RGB => {
          const v = 0.2 + 0.01 * r + 0.003 * s + 0.001 * z;
          return [v, v, v];
        }),
      ),
    );
    const out = freeze({
      predictions: { coord: preds, lmeb: preds, lmmap: preds },
      seeded24: [...Array(24).keys()],
      dark: [0, 1],
    });
    expect(Number.isFinite(out.spread.S.coord)).toBe(true);
    // with two sets, leaving one out leaves no pair of sets: the reported-only spread interval is not computable
    // (written as null)
    expect(Number.isFinite(out.spread.jackknife.coord.upper)).toBe(k === 3);
    expect(out.mde).toBeCloseTo(k === 3 ? 2.83 : 3.05, 1);
  });
});
