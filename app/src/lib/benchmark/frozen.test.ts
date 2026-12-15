// The frozen Dec 13 targets-v1 and mask-v1 (stage 1 step 4).
//  1. Pin: the committed bytes hash to HASHES.md (always runs; no photo needed). Any later change is a new version.
//  2. Regeneration: the four accepted DNGs, decoded and measured with the current detector, give the committed
//     numbers within 1e-9 (skipped when the DNGs are Git LFS pointer files). Prints hashes, never a colour value.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { realLfsFile } from '../../../tests/helpers/lfsFile';
import { DETECTOR_VERSION } from './intake';
import {
  FROZEN_FILES,
  FROZEN_PHOTOS,
  HASHES_FILE,
  loadFrozen,
  maxNumberDiff,
  parseHashes,
  regenerate,
} from './frozen';
import { sha256Hex } from './registrationCache';
import { TARGETS_SCHEMA, MASK_SCHEMA, type TargetTable } from './targets';

const ROOT = resolve(__dirname, '../../../..');

describe('frozen files are pinned by HASHES.md', () => {
  it('the committed bytes hash to the recorded lines', () => {
    const f = loadFrozen(ROOT); // throws on any difference
    const hashes = parseHashes(
      readFileSync(resolve(ROOT, HASHES_FILE), 'utf8'),
    );
    expect([...hashes.keys()].sort()).toEqual(
      [FROZEN_FILES.mask, FROZEN_FILES.targets].sort(),
    );
    expect(sha256Hex(f.targetsJson)).toBe(hashes.get(FROZEN_FILES.targets));
    expect(sha256Hex(f.maskJson)).toBe(hashes.get(FROZEN_FILES.mask));
  });

  it('records the four accepted photos, the design and the versions', () => {
    const t = JSON.parse(loadFrozen(ROOT).targetsJson) as TargetTable;
    expect(t.schema).toBe(TARGETS_SCHEMA);
    expect(t.header.photos.map((p) => p.name)).toEqual([...FROZEN_PHOTOS]);
    expect(t.header.photos.every((p) => p.status === 'accepted')).toBe(true);
    expect(t.header.detectorVersion).toBe(DETECTOR_VERSION);
    const md = readFileSync(resolve(ROOT, HASHES_FILE), 'utf8');
    for (const p of t.header.photos) expect(md).toContain(p.storedSha256);
    expect(md).toContain(t.header.designSha256);
  });

  it('the mask marks every card cell calibrated: fit, estimate: development', () => {
    const m = JSON.parse(loadFrozen(ROOT).maskJson) as {
      schema: string;
      regions: {
        regionId: string;
        estimate: { role: string };
        calibrated: { role: string };
      }[];
    };
    expect(m.schema).toBe(MASK_SCHEMA);
    const cells = m.regions.filter((r) => /^cell\d+$/.test(r.regionId));
    expect(cells.length).toBe(16);
    for (const c of cells) {
      expect(c.calibrated.role).toBe('fit');
      expect(c.estimate.role).toBe('development');
    }
  });

  it('maxNumberDiff sees a number change and a structure change', () => {
    expect(maxNumberDiff({ a: [1, 2] }, { a: [1, 2] })).toBe(0);
    expect(maxNumberDiff({ a: [1, 2] }, { a: [1, 2.5] })).toBe(0.5);
    expect(maxNumberDiff({ a: 1 }, { b: 1 })).toBe(Infinity);
    expect(maxNumberDiff({ a: 'x' }, { a: 'y' })).toBe(Infinity);
  });
});

const present = FROZEN_PHOTOS.every((n) =>
  realLfsFile(resolve(ROOT, 'data/photos', n)),
);

describe.skipIf(!present)('regeneration from the four accepted DNGs', () => {
  it('equals the committed targets and mask within 1e-9 (twice: deterministic)', () => {
    const frozen = loadFrozen(ROOT);
    for (let run = 0; run < 2; run++) {
      const { built } = regenerate(ROOT);
      const dt = maxNumberDiff(
        JSON.parse(built.targetsJson),
        JSON.parse(frozen.targetsJson),
      );
      const dm = maxNumberDiff(
        JSON.parse(built.maskJson),
        JSON.parse(frozen.maskJson),
      );
      console.log(
        `regeneration ${run}: max |number difference| targets ${dt}, mask ${dm}; ` +
          `bytes equal ${built.targetsJson === frozen.targetsJson && built.maskJson === frozen.maskJson}; ` +
          `sha256 targets ${built.targetsSha256} mask ${built.maskSha256}`,
      );
      expect(dt).toBeLessThanOrEqual(1e-9);
      expect(dm).toBeLessThanOrEqual(1e-9);
    }
  }, 600_000);
});
