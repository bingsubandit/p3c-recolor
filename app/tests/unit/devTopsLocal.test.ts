import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readDngFile } from '../../src/lib/calibration/raw/file';
import {
  TOPS_MANIFEST_SCHEMA,
  facesFromClicks,
} from '../../src/lib/calibration/tops/topsScore';
import { MAX_PX, decodeDngPhoto } from '../../src/lib/benchmark/intake';
import { devPlate } from '../../src/lib/devTasks';
import { TOPS_GEOMETRY, topsElements, topsSteps } from '../../src/lib/devTops';
import {
  buildTopsManifest,
  localTopsTask,
  parseTopsPhotoName,
  topsSlotChoices,
} from '../../src/lib/devTopsLocal';
import {
  buildClicksFile,
  sha256Hex,
} from '../../src/lib/calibration/v3/clicks';

const here = dirname(fileURLToPath(import.meta.url));
const dngBytes = new Uint8Array(
  readFileSync(join(here, '..', 'fixtures', 'dng', 'iphone12pro-crop.dng')),
);

describe('local tops photo: names, slots and the task made in memory', () => {
  it('lists every piece x view of the frozen geometry', () => {
    expect(topsSlotChoices().map((s) => s.key)).toEqual([
      'P1_overhead',
      'P1_frontal',
      'P1_perp45',
      'P2_overhead',
      'P2_frontal',
      'P2_perp45',
    ]);
  });
  it('parses the expected names and refuses others', () => {
    expect(parseTopsPhotoName('P2_perp45_3.dng')).toEqual({
      slot: 'P2_perp45',
      capture: 3,
    });
    expect(parseTopsPhotoName('P1_overhead_1.DNG')?.slot).toBe('P1_overhead');
    for (const bad of [
      'P3_overhead_1.dng',
      'P1_side_1.dng',
      'P1_overhead_4.dng',
      'P1_overhead_0.dng',
      'P1_overhead_1.jpg',
      'IMG_0001.dng',
    ])
      expect(parseTopsPhotoName(bad)).toBeNull();
  });
  it('makes the task of the example convention with the right step count', () => {
    for (const s of topsSlotChoices()) {
      const t = localTopsTask(s.key, 2);
      expect(t.exportKey).toBe(`tops_${s.key}_2`);
      expect(t.plate).toBe('TOPS');
      expect(t.view).toBe(s.view === 'overhead' ? 'T' : 'F');
      const slot = devPlate(t).slots.find((x) => x.key === t.slot)!;
      const n = devPlate(t).targets(slot)!.length;
      expect(n).toBe(topsSteps(TOPS_GEOMETRY, s.piece, s.view).length);
      expect(n % (2 * 4 * topsElements(TOPS_GEOMETRY, s.piece).length)).toBe(0);
    }
    expect(() => localTopsTask('P9_overhead', 1)).toThrow();
    expect(() => localTopsTask('P1_overhead', 4)).toThrow();
  });
});

describe('click coordinates on a decoded DNG are the scorer grid', () => {
  it('the marker decoder and the scorer decoder give one grid and one pixel array', async () => {
    const file = new File([dngBytes], 'P1_overhead_1.dng');
    const marker = (await readDngFile(file, MAX_PX)).image; // what loadDngShot shows
    const scorer = decodeDngPhoto(dngBytes).image; // what topsScore.ts reads
    expect(marker.width).toBe(scorer.width);
    expect(marker.height).toBe(scorer.height);
    expect(Array.from(marker.data as Uint8ClampedArray)).toEqual(
      Array.from(scorer.data as Uint8ClampedArray),
    );
  });
  it('a click at a decoded pixel is written and read back at the same pixel', async () => {
    const file = new File([dngBytes], 'P1_overhead_1.dng');
    const img = (await readDngFile(file, MAX_PX)).image;
    const slot = 'P1_overhead';
    const plate = devPlate({ plate: 'TOPS' });
    const s = plate.slots.find((x) => x.key === slot)!;
    const targets = plate.targets(s)!;
    // click i lands on pixel (1 + i % (W-2), 1 + floor(i / (W-2)) % (H-2)): integer positions inside the image
    const px = targets.map((_, i) => ({
      x: 1 + (i % (img.width - 2)),
      y: 1 + (Math.floor(i / (img.width - 2)) % (img.height - 2)),
    }));
    const f = buildClicksFile({
      appVersion: '0.0.0',
      plate: plate.name,
      scheme: plate.scheme,
      slot: s,
      image: {
        name: file.name,
        sha256: await sha256Hex(await file.arrayBuffer()),
        width: img.width,
        height: img.height,
      },
      targets,
      points: px.map((p) => ({
        raw: p,
        pt: p,
        status: 'manual' as const,
      })),
      checkWorlds: [],
      checks: [],
    } as never);
    expect(f.image.width).toBe(decodeDngPhoto(dngBytes).image.width);
    const r = facesFromClicks(TOPS_GEOMETRY, slot, f.points);
    expect(r.problems).toEqual([]);
    const first = Object.values(r.clicks)[0];
    // the first face's first click is click 0 and its repeat is the same corner of round 2
    expect(first.first[0]).toEqual(px[0]);
    const n = targets.length / 2;
    const k = Object.keys(r.clicks)[0];
    expect(k).toBeTruthy();
    expect(Object.values(r.clicks).every((c) => c.repeat.length === 4)).toBe(
      true,
    );
    expect(first.repeat[0]).toEqual(px[n]);
  });
});

describe('manifest builder', () => {
  const photo = (file: string, sha256 = 'aa') => ({ file, sha256 });
  const clk = (file: string, slot: string, imageName: string, sha = 'aa') => ({
    file,
    slot,
    imageName,
    imageSha256: sha,
  });
  it('pairs each photo with its clicks and takes view and capture from the names', () => {
    const r = buildTopsManifest(
      [photo('P1_overhead_1.dng'), photo('P2_frontal_2.dng', 'bb')],
      [
        clk(
          'tops_P2_frontal_2.clicks.json',
          'P2_frontal',
          'P2_frontal_2.dng',
          'bb',
        ),
        clk(
          'tops_P1_overhead_1.clicks.json',
          'P1_overhead',
          'P1_overhead_1.dng',
        ),
      ],
    );
    expect(r.problems).toEqual([]);
    expect(r.manifest).toEqual({
      schema: TOPS_MANIFEST_SCHEMA,
      captures: [
        {
          photo: 'P1_overhead_1.dng',
          clicks: 'tops_P1_overhead_1.clicks.json',
          view: 'overhead',
          capture: 1,
        },
        {
          photo: 'P2_frontal_2.dng',
          clicks: 'tops_P2_frontal_2.clicks.json',
          view: 'frontal',
          capture: 2,
        },
      ],
    });
  });
  it('lists photos without clicks, orphan clicks, a hash mismatch and a bad name', () => {
    const r = buildTopsManifest(
      [photo('P1_overhead_1.dng'), photo('P1_frontal_1.dng'), photo('x.dng')],
      [
        clk('a.clicks.json', 'P1_overhead', 'P1_overhead_1.dng', 'other'),
        clk('b.clicks.json', 'P2_perp45', 'P2_perp45_1.dng'),
      ],
    );
    expect(r.manifest.captures).toEqual([]);
    expect(r.problems.join('\n')).toMatch(
      /a.clicks.json: made on another file/,
    );
    expect(r.problems.join('\n')).toMatch(
      /P1_frontal_1.dng: no exported clicks/,
    );
    expect(r.problems.join('\n')).toMatch(/x.dng: not named/);
    expect(r.problems.join('\n')).toMatch(/b.clicks.json: no photo/);
  });
});

describe('manifest builder, 8 corners (AMENDMENT4)', () => {
  const photo = { file: 'P1_overhead_1.dng', sha256: 'aa' };
  const clk = (file: string, extra: object = {}) => ({
    file,
    slot: 'P1_overhead',
    imageName: photo.file,
    imageSha256: photo.sha256,
    ...extra,
  });
  const eight = (ok: boolean) =>
    clk('e.clicks.json', { scheme: 'resection8', overlayConfirmed: ok });
  it('takes a confirmed 8-corner file, and the full marking when there is one', () => {
    expect(
      buildTopsManifest([photo], [eight(true)]).manifest.captures[0].clicks,
    ).toBe('e.clicks.json');
    for (const ok of [true, false]) {
      const r = buildTopsManifest([photo], [eight(ok), clk('f.clicks.json')]);
      expect(r.problems).toEqual([]);
      expect(r.manifest.captures[0].clicks).toBe('f.clicks.json');
    }
  });
  it('asks for the full marking when the 8 corners were not accepted', () => {
    const r = buildTopsManifest([photo], [eight(false)]);
    expect(r.manifest.captures).toEqual([]);
    expect(r.problems[0]).toMatch(/mark this photo in full/);
  });
  it('makes an 8-corner task with its own export name', () => {
    const t = localTopsTask('P2_perp45', 3, true);
    expect(t.exportKey).toBe('tops_P2_perp45_3_8corners');
    const plate = devPlate(t);
    expect(plate.scheme).toBe('resection8');
    expect(
      plate.targets(plate.slots.find((s) => s.key === t.slot)!),
    ).toHaveLength(8);
  });
});
