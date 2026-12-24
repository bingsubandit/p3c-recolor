import { describe, expect, it } from 'vitest';
import { readFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import { planCard } from '../calibration/card';
import type { ImageLike } from '../calibration/measure';
import type { RGB } from '../color';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import { loadRegistry, type Piece } from './registry';
import {
  DETECTOR_VERSION,
  intakePhoto,
  type Decoder,
  type PhotoReading,
} from './intake';
import {
  fileCache,
  memoryCache,
  registrationKey,
  sha256Hex,
} from './registrationCache';
import { buildTargets, canonicalJson } from './targets';

const ROOT = resolve(__dirname, '../../../..');
const card = loadRegistry(
  readFileSync(resolve(ROOT, 'data/benchmark/production/pieces.json'), 'utf8'),
).pieces.find((p) => p.pieceId === 'card-2026-12-13')!;
const plan = planCard();

// three sets of bases: the owner fit, a generic estimate, and a sentinel far from both
const BASES: { whiteBase: RGB; blackBase: RGB }[] = [
  {
    whiteBase: [0.85, 0.85, 0.85],
    blackBase: [0.02213, 0.02226, 0.02546],
  },
  { whiteBase: [0.85, 0.85, 0.85], blackBase: [0.02, 0.02, 0.02] },
  {
    whiteBase: [0.425, 0.425, 0.425],
    blackBase: [0.05213, 0.05226, 0.05546],
  },
];

// one registration cache for the whole file: the detector runs once per photo (about 6 s each)
const shared = memoryCache();

const decodePng: Decoder = (bytes) => {
  const p = PNG.sync.read(Buffer.from(bytes));
  const image: ImageLike = { width: p.width, height: p.height, data: p.data };
  return { image, warnings: [] };
};
const shot = (gradientX: number) => {
  const { png } = renderCardPhoto(plan, { gradientX });
  return new Uint8Array(png);
};
const photoOf = (name: string, bytes: Uint8Array) => ({
  name,
  storedSha256: sha256Hex(bytes),
});

describe('synthetic card: targets do not depend on the bases', () => {
  const bytesA = shot(0.2);
  const bytesB = shot(0.1);
  const run = (bases: (typeof BASES)[number], cache = shared) => {
    const readings = [
      intakePhoto(card, photoOf('A.png', bytesA), bytesA, {
        plan,
        bases,
        decode: decodePng,
        cache,
      }),
      intakePhoto(card, photoOf('B.png', bytesB), bytesB, {
        plan,
        bases,
        decode: decodePng,
        cache,
      }),
    ];
    return { readings, built: buildTargets(card, readings) };
  };

  it('the plan matches the registered card', () => {
    expect(plan.cells).toBe(16);
  });

  it('targets and mask are byte-identical for the owner, generic and sentinel bases while lin differs', () => {
    const runs = BASES.map((b) => run(b));
    for (const r of runs) {
      expect(r.readings.every((x) => x.status === 'accepted')).toBe(true);
      expect(r.built.targets.regions.filter((x) => x.combined)).toHaveLength(
        16,
      );
    }
    for (const r of runs.slice(1)) {
      expect(r.built.targetsJson).toBe(runs[0].built.targetsJson);
      expect(r.built.maskJson).toBe(runs[0].built.maskJson);
      expect(r.built.targetsSha256).toBe(runs[0].built.targetsSha256);
      expect(r.built.maskSha256).toBe(runs[0].built.maskSha256);
    }
    // the swap took effect: the customer-scale lin is not the same
    const lin = (i: number) => runs[i].readings[0].fitInput.lin;
    expect(lin(1)).not.toEqual(lin(0));
    expect(lin(2)).not.toEqual(lin(0));
    expect(lin(2)[0].lin).not.toEqual(lin(0)[0].lin);
    // and the per-photo rel is exactly the same
    expect(runs[2].readings[0].cells).toEqual(runs[0].readings[0].cells);
  });

  it('a mutated fitInput changes nothing: targets read only the reference-relative cells', () => {
    const { readings, built } = run(BASES[0]);
    const mutated = readings.map(
      (r): PhotoReading => ({
        ...r,
        fitInput: { bases: {}, lin: [{ regionId: 'cell1', lin: [9, 9, 9] }] },
      }),
    );
    expect(buildTargets(card, mutated).targetsSha256).toBe(built.targetsSha256);
  });

  it('aggregates the two photos per region, with one entry per physical region', () => {
    const { built } = run(BASES[0]);
    const ids = built.targets.regions.map((r) => r.regionId);
    expect(new Set(ids).size).toBe(16);
    for (const r of built.targets.regions) {
      expect(r.perPhoto).toHaveLength(2);
      expect(r.combined!.n).toBe(2);
      expect(r.combined!.photos).toEqual(['A.png', 'B.png']);
      for (const c of [0, 1, 2]) {
        const v = r.perPhoto.map((o) => o.rel[c]);
        expect(r.combined!.rel[c]).toBeCloseTo((v[0] + v[1]) / 2, 12);
        expect(r.combined!.spread[c]).toBeCloseTo(Math.abs(v[0] - v[1]), 12);
      }
    }
  });

  it('every cell of the mask is valid; fit cells are not in the calibrated score, development cells are in the estimate score', () => {
    const { built } = run(BASES[0]);
    const cell = built.mask.regions.find((r) => r.regionId === 'cell1')!;
    expect(cell.calibrated).toMatchObject({
      role: 'fit',
      valid: true,
      inScore: false,
    });
    expect(cell.estimate).toMatchObject({
      role: 'development',
      valid: true,
      inScore: true,
    });
    const strip = built.mask.regions.find((r) => r.regionId === 'strip0')!;
    expect(strip.estimate.valid).toBe(false);
    expect(strip.estimate.inScore).toBe(false);
  });

  it('canonical JSON sorts keys and is hashed as written', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 1, c: 2 }] })).toBe(
      '{"a":[{"c":2,"d":1}],"b":1}\n',
    );
    const { built } = run(BASES[0]);
    expect(built.targetsSha256).toBe(sha256Hex(built.targetsJson));
    expect(JSON.parse(built.targetsJson)).toEqual(
      JSON.parse(JSON.stringify(built.targets)),
    );
  });
});

describe('registration cache', () => {
  const bytes = shot(0.2);
  const opts = (cache: ReturnType<typeof memoryCache>) => ({
    plan,
    decode: decodePng,
    cache,
  });
  it('the second run hits the cache and gives the same registration and the same targets', () => {
    const cache = memoryCache();
    const a = intakePhoto(card, photoOf('A.png', bytes), bytes, opts(cache));
    const b = intakePhoto(card, photoOf('A.png', bytes), bytes, opts(cache));
    expect(a.cacheHit).toBe(false);
    expect(b.cacheHit).toBe(true);
    expect(b.registration).toEqual(a.registration);
    expect(buildTargets(card, [b]).targetsSha256).toBe(
      buildTargets(card, [a]).targetsSha256,
    );
    expect(a.registrationKey).toBe(
      sha256Hex(
        `${sha256Hex(bytes)}|${card.design!.sha256}|${DETECTOR_VERSION}`,
      ),
    );
  });
  it('a different design hash, photo or detector version is a different key', () => {
    const k = registrationKey(sha256Hex(bytes), card.design!.sha256, 'v1');
    expect(registrationKey(sha256Hex(bytes), 'f'.repeat(64), 'v1')).not.toBe(k);
    expect(
      registrationKey(sha256Hex(shot(0.3)), card.design!.sha256, 'v1'),
    ).not.toBe(k);
    expect(
      registrationKey(sha256Hex(bytes), card.design!.sha256, 'v2'),
    ).not.toBe(k);
    const cache = memoryCache();
    intakePhoto(card, photoOf('A.png', bytes), bytes, opts(cache));
    const other: Piece = {
      ...card,
      design: { ...card.design!, sha256: 'f'.repeat(64) },
    };
    expect(
      intakePhoto(other, photoOf('A.png', bytes), bytes, opts(cache)).cacheHit,
    ).toBe(false);
  });
  it('the file cache survives a new process and ignores a damaged entry', () => {
    const dir = mkdtempSync(join(tmpdir(), 'regcache-'));
    const first = intakePhoto(card, photoOf('A.png', bytes), bytes, {
      plan,
      decode: decodePng,
      cache: fileCache(dir),
    });
    expect(readdirSync(dir)).toHaveLength(1);
    const again = intakePhoto(card, photoOf('A.png', bytes), bytes, {
      plan,
      decode: decodePng,
      cache: fileCache(dir),
    });
    expect(again.cacheHit).toBe(true);
    expect(again.registration).toEqual(first.registration);
    expect(fileCache(dir).get('0'.repeat(64))).toBeUndefined();
  });
  it('refuses bytes that are not the stored photo', () => {
    expect(() =>
      intakePhoto(
        card,
        { name: 'A.png', storedSha256: '0'.repeat(64) },
        bytes,
        opts(memoryCache()),
      ),
    ).toThrow(/registry says/);
  });
});

describe('invalid observations are kept outside the score', () => {
  it('a refused photo and an unreadable cell appear in `rejected` with their reasons and not in the targets', () => {
    const bytes = shot(0.2);
    const ok = intakePhoto(card, photoOf('A.png', bytes), bytes, {
      plan,
      decode: decodePng,
      cache: shared,
    });
    const refused: PhotoReading = {
      ...ok,
      photo: 'R.png',
      status: 'refused',
      reasons: ['only 80 % of the strip edges were found'],
      cells: [],
    };
    const partial: PhotoReading = {
      ...ok,
      photo: 'P.png',
      cells: ok.cells.filter((c) => c.regionId !== 'cell6'),
      unreadable: [
        { regionId: 'cell6', planIndex: 5, reason: 'straddles an edge' },
      ],
    };
    const b = buildTargets(card, [ok, refused, partial]);
    expect(b.targets.rejected).toEqual([
      {
        photo: 'R.png',
        regionId: null,
        reason: 'only 80 % of the strip edges were found',
      },
      { photo: 'P.png', regionId: 'cell6', reason: 'straddles an edge' },
    ]);
    const c6 = b.targets.regions.find((r) => r.regionId === 'cell6')!;
    expect(c6.perPhoto.map((o) => o.photo)).toEqual(['A.png']);
    expect(c6.status).toBe('single');
    expect(
      b.targets.regions.every(
        (r) => !r.perPhoto.some((o) => o.photo === 'R.png'),
      ),
    ).toBe(true);
    // a region that no photo reads has no target and is masked out
    const none = buildTargets(card, [
      { ...ok, cells: ok.cells.filter((c) => c.regionId !== 'cell6') },
    ]);
    expect(
      none.targets.regions.find((r) => r.regionId === 'cell6')!.status,
    ).toBe('none');
    expect(
      none.mask.regions.find((r) => r.regionId === 'cell6')!.estimate,
    ).toMatchObject({ valid: false, inScore: false });
  });
  it('photos that disagree beyond their errors are flagged, and a black-only reading is rejected', () => {
    const bytes = shot(0.2);
    const ok = intakePhoto(card, photoOf('A.png', bytes), bytes, {
      plan,
      decode: decodePng,
      cache: shared,
    });
    const moved: PhotoReading = {
      ...ok,
      photo: 'M.png',
      cells: ok.cells.map((c) => ({
        ...c,
        rel: c.rel.map((v) => v + 0.2) as RGB,
      })),
    };
    const b = buildTargets(card, [ok, moved]);
    expect(b.targets.regions.every((r) => r.status === 'disagree')).toBe(true);
    const blackOnly: PhotoReading = {
      ...ok,
      photo: 'K.png',
      cells: ok.cells.map((c) => ({ ...c, norm: 'black' })),
    };
    const k = buildTargets(card, [blackOnly]);
    expect(k.targets.regions.every((r) => r.combined === null)).toBe(true);
    expect(k.targets.rejected).toHaveLength(16);
  });
});
