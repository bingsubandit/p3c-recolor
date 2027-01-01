// The frozen Dec 13 targets-v1 and mask-v1 (stage 1 step 4).
//  1. Pin: the committed bytes hash to HASHES.md (always runs; no photo needed). Any later change is a new version.
//  2. Regeneration: the four accepted DNGs, decoded and measured with the current detector, give the committed
//     numbers within 1e-9 (skipped when the DNGs are Git LFS pointer files). Prints hashes, never a colour value.
import { ASSIGN_TARGETS_FILE } from './assign';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { realLfsFile } from '../../../tests/helpers/lfsFile';
import { DETECTOR_VERSION } from './intake';
import { TARGETS_V4_SHA256 } from './job1CaptureSets';
import { measureCard, MEASURE_VERSION_V1 } from './cardMeasureV1';
import {
  measureCard as measureCardV2,
  MEASURE_VERSION_V2,
} from './cardMeasureV2';
import {
  FROZEN_FILES,
  FROZEN_FILES_V2,
  FROZEN_FILES_V3,
  FROZEN_FILES_V4,
  FROZEN_PHOTOS,
  FROZEN_V4_COMMIT,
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
  // the live reader is card-rel-v4 and no longer rebuilds targets-v4 (read by card-rel-v3)
  it(`targets-v4 is unchanged; commit ${FROZEN_V4_COMMIT} rebuilds it from the photos`, () => {
    expect(
      sha256Hex(readFileSync(resolve(ROOT, FROZEN_FILES_V4.targets), 'utf8')),
    ).toBe(TARGETS_V4_SHA256);
    expect(FROZEN_V4_COMMIT).toBe('e39eb840');
  });

  it('the committed bytes hash to the recorded lines', () => {
    const f = loadFrozen(ROOT); // throws on any difference
    const hashes = parseHashes(
      readFileSync(resolve(ROOT, HASHES_FILE), 'utf8'),
    );
    expect([...hashes.keys()].sort()).toEqual(
      [
        ASSIGN_TARGETS_FILE,
        FROZEN_FILES.mask,
        FROZEN_FILES.targets,
        FROZEN_FILES_V2.mask,
        FROZEN_FILES_V2.targets,
        FROZEN_FILES_V3.mask,
        FROZEN_FILES_V3.targets,
        FROZEN_FILES_V4.mask,
        FROZEN_FILES_V4.targets,
      ].sort(),
    );
    expect(hashes.get(FROZEN_FILES.targets)).toBe(
      '751f34cbf75a97c10a73a4487e34f2b94b2fb1120475d96fef739122bdd909be',
    );
    expect(hashes.get(FROZEN_FILES.mask)).toBe(
      'ce6a99e618118e1baa53701f3d3605f667828c82971f926a486ded5c406f395a',
    );
    expect(hashes.get(FROZEN_FILES_V2.targets)).toBe(
      'c540bba67fc298fb8cd6fd864775b311fc3a818639d2ac81f39bfa92b4196272',
    );
    expect(hashes.get(ASSIGN_TARGETS_FILE)).toBe(
      'dc5f8ea27927cdbc6c699c961364cdbffd6bdd0f12a62e41acafe2888b7bfe9e',
    );
    expect(hashes.get(FROZEN_FILES_V2.mask)).toBe(
      '5d31ac82a6b36f4405a8a6aea8a1ac858bc4aed2877e0e9a5818ed7cd9908a86',
    );
    loadFrozen(ROOT, FROZEN_FILES_V2); // throws on any difference
    const v3 = JSON.parse(loadFrozen(ROOT, FROZEN_FILES_V3).targetsJson) as {
      header: { measureVersion: string };
    };
    expect(v3.header.measureVersion).toBe(MEASURE_VERSION_V2);
    const v4 = JSON.parse(loadFrozen(ROOT, FROZEN_FILES_V4).targetsJson) as {
      header: { measureVersion: string };
    };
    expect(v4.header.measureVersion).toBe('card-rel-v3');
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

  it('targets-v2 has the target values of targets-v1 bit for bit; only se and status differ', () => {
    const a = JSON.parse(loadFrozen(ROOT).targetsJson) as TargetTable;
    const b = JSON.parse(
      loadFrozen(ROOT, FROZEN_FILES_V2).targetsJson,
    ) as TargetTable;
    expect(b.schema).toBe('targets-v2');
    expect(b.regions.map((g) => g.regionId)).toEqual(
      a.regions.map((g) => g.regionId),
    );
    for (const [i, g] of a.regions.entries()) {
      const h = b.regions[i];
      expect(JSON.stringify(h.perPhoto)).toBe(JSON.stringify(g.perPhoto));
      expect(JSON.stringify(h.combined?.rel)).toBe(
        JSON.stringify(g.combined?.rel),
      );
      expect(JSON.stringify(h.combined?.spread)).toBe(
        JSON.stringify(g.combined?.spread),
      );
      expect(h.combined?.n).toBe(g.combined?.n);
    }
    expect(
      b.regions.filter((g) => g.status === 'disagree').length,
    ).toBeLessThan(a.regions.filter((g) => g.status === 'disagree').length);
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
      // versions 1 and 2 were read by card-rel-v1: its pinned copy
      const { built, builtV2 } = regenerate(ROOT, {
        measure: measureCard,
        measureVersion: MEASURE_VERSION_V1,
      });
      // version 3 was read by card-rel-v2: its pinned copy
      const v3 = regenerate(ROOT, {
        measure: measureCardV2,
        measureVersion: MEASURE_VERSION_V2,
      }).builtV2;
      expect(
        maxNumberDiff(
          JSON.parse(v3.targetsJson),
          JSON.parse(loadFrozen(ROOT, FROZEN_FILES_V3).targetsJson),
        ),
      ).toBeLessThanOrEqual(1e-9);
      const frozenV2 = loadFrozen(ROOT, FROZEN_FILES_V2);
      expect(
        maxNumberDiff(
          JSON.parse(builtV2.targetsJson),
          JSON.parse(frozenV2.targetsJson),
        ),
      ).toBeLessThanOrEqual(1e-9);
      expect(
        maxNumberDiff(
          JSON.parse(builtV2.maskJson),
          JSON.parse(frozenV2.maskJson),
        ),
      ).toBeLessThanOrEqual(1e-9);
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
